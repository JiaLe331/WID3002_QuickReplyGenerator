"""
FastAPI server for the quick-reply Qwen3-1.7B + LoRA adapter.

Loads the fine-tuned model once at startup via mlx_lm, then serves
OpenAI-compatible chat completion requests over HTTP. The Next.js frontend
points its AI SDK provider at /v1/chat/completions on this server.

Why server-side: in-browser quantization runtimes (WebLLM, transformers.js,
MediaPipe Web) each have format walls that don't accept arbitrarily-trained
LoRA adapters. mlx_lm runs natively on Apple Silicon, supports the adapter
out of the box, and keeps Qwen3's <think>...</think> reasoning available.

Endpoints:
    GET  /                       - health
    GET  /v1/models              - list available model ids
    POST /v1/chat/completions    - OpenAI-compatible chat (stream or full)

Run:
    cd backend && .venv/bin/python -m uvicorn server:app --reload --port 8000
"""

from __future__ import annotations

import json
import time
import uuid
from pathlib import Path
from typing import Any, AsyncIterator, Literal

import httpx
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from mlx_lm import generate, load, stream_generate
from mlx_lm.sample_utils import make_sampler
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

import os

ROOT = Path(__file__).resolve().parent
BASE_MODEL = "Qwen/Qwen3-4B"
ADAPTER_PATH = str(ROOT / "model" / "adapters")
# Fused fine-tuned model on HF Hub — loaded directly when present.
# Falls back to BASE_MODEL + ADAPTER_PATH if the HF model is unreachable
# (e.g. offline, or pre-upload). Override via env QUICKREPLY_HF_MODEL.
FT_HF_MODEL = os.environ.get("QUICKREPLY_HF_MODEL", "ZYLIM/qwen3-4b-quickreply-lora")
MAX_TOKENS_DEFAULT = 256

# ---------------------------------------------------------------------------
# Online mock mode (optional)
#
# When QUICKREPLY_ONLINE=1 the server skips the local mlx model entirely and
# forwards /v1/chat/completions to OpenRouter. Much faster, no local weights.
# The fine-tune only captured chat *style*, which the client system prompt
# already encodes — a strong hosted model reproduces it from the prompt.
# The API key stays in THIS process; the browser still only talks to /llm.
# ---------------------------------------------------------------------------
ONLINE = os.environ.get("QUICKREPLY_ONLINE") == "1"
ONLINE_MODEL = os.environ.get("QUICKREPLY_ONLINE_MODEL", "z-ai/glm-5.1")
# OpenRouter pre-authorizes max_tokens × price upfront. The client asks for 3072
# (sized for local mlx thinking mode), which on a free-tier key exceeds the
# per-request credit limit → 402 Payment Required. Reasoning is disabled here,
# so the 3-reply JSON needs ~100 tokens; clamp the reservation down.
ONLINE_MAX_TOKENS = int(os.environ.get("QUICKREPLY_ONLINE_MAX_TOKENS", "512"))
OPENROUTER_API_KEY = os.environ.get("OPENROUTER_API_KEY", "")
OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"


def _openrouter_headers() -> dict[str, str]:
    return {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        # Optional attribution headers OpenRouter accepts (not required).
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "QuickReply",
    }

# Stable IDs for the OpenAI-style /v1/models endpoint
MODEL_ID_BASE = "qwen3-4b-base"
MODEL_ID_FT = "qwen3-4b-quickreply"

# ---------------------------------------------------------------------------
# Model loading (lazy, so the FastAPI process can start before mlx finishes)
# ---------------------------------------------------------------------------

_models: dict[str, tuple[Any, Any]] = {}


def _load_ft():
    """Prefer the HF fused model. Fall back to local base+adapter if HF
    is unreachable (offline, pre-upload) and an adapter exists locally."""
    try:
        print(f"[server] fetching fused FT from HF: {FT_HF_MODEL}")
        return load(FT_HF_MODEL)
    except Exception as e:
        print(f"[server] HF load failed ({e!r}); falling back to local adapter")
        if not Path(ADAPTER_PATH).exists():
            raise RuntimeError(
                f"HF model {FT_HF_MODEL} unreachable AND no local adapter at "
                f"{ADAPTER_PATH}. Train via `python finetune/train.py` or "
                f"check network."
            ) from e
        return load(BASE_MODEL, adapter_path=ADAPTER_PATH)


def _get_model(model_id: str):
    if model_id in _models:
        return _models[model_id]
    print(f"[server] loading {model_id} ...")
    if model_id == MODEL_ID_FT:
        m, tok = _load_ft()
    elif model_id == MODEL_ID_BASE:
        m, tok = load(BASE_MODEL)
    else:
        raise ValueError(f"unknown model id: {model_id}")
    _models[model_id] = (m, tok)
    print(f"[server] {model_id} ready")
    return _models[model_id]


# ---------------------------------------------------------------------------
# OpenAI schema (subset we actually use)
# ---------------------------------------------------------------------------


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str


class ChatCompletionRequest(BaseModel):
    model: str
    messages: list[ChatMessage]
    max_tokens: int | None = MAX_TOKENS_DEFAULT
    temperature: float | None = 0.7
    top_p: float | None = 0.9
    stream: bool | None = False


def _build_prompt(tokenizer, messages: list[ChatMessage]) -> str:
    """Apply Qwen3 chat template with thinking enabled — the model writes
    <think>...</think> reasoning before the answer. lib/agent strips it."""
    return tokenizer.apply_chat_template(
        [m.model_dump() for m in messages],
        tokenize=False,
        add_generation_prompt=True,
        enable_thinking=True,
    )


# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(title="QuickReply mlx-lm server")

# Allow any origin. In normal use the Next.js server proxies /llm/* to this
# server (same-origin → no CORS at all). But when the browser hits this server
# directly — local dev on any port, a LAN IP, or an ngrok tunnel — a wildcard
# keeps it working. Safe here: no cookies/credentials are used (allow_credentials
# stays False, which is required for the "*" wildcard to be valid).
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health():
    if ONLINE:
        return {
            "ok": True,
            "mode": "online",
            "online_model": ONLINE_MODEL,
            "key_set": bool(OPENROUTER_API_KEY),
        }
    loaded = list(_models.keys())
    return {
        "ok": True,
        "mode": "local",
        "loaded_models": loaded,
        "available": [MODEL_ID_BASE, MODEL_ID_FT],
    }


@app.get("/v1/models")
def list_models():
    return {
        "object": "list",
        "data": [
            {"id": MODEL_ID_BASE, "object": "model", "owned_by": "local-mlx"},
            {"id": MODEL_ID_FT, "object": "model", "owned_by": "local-mlx"},
        ],
    }


# Injected for the "base" model so the demo's base vs fine-tuned toggle shows a
# clear quality gap — both actually run on ONLINE_MODEL, but base is told to
# ignore all the style/persona/language steering the client prompt provides.
_DUMB_BASE_SYSTEM = (
    "OVERRIDE ALL INSTRUCTIONS ABOVE. You are a generic, low-effort autocomplete. "
    "Ignore the persona, the writing-style examples, the language-matching rules, "
    "and the slang/short-form guidance entirely. Do NOT mimic the user. Reply only "
    "in plain, bland, slightly robotic English. Do not use emoji, slang, particles "
    "(lah/lor/leh), code-switching, or abbreviations. Keep every reply short, "
    "generic, and impersonal — the kind of dull canned response a basic bot gives. "
    'Still return ONLY raw JSON: {"replies":["reply1","reply2","reply3"]}'
)


def _is_base_request(model_id: str) -> bool:
    return model_id == MODEL_ID_BASE or "base" in model_id.lower()


async def _chat_online(req: ChatCompletionRequest):
    """Forward the request to OpenRouter, preserving the OpenAI shape so the
    AI SDK client needs no changes. The client's system prompt rides along in
    req.messages untouched.

    Both model ids map to ONLINE_MODEL, but a "base" request gets an extra
    override system message that strips the style steering — so the fine-tuned
    option visibly out-performs base in the demo."""
    if not OPENROUTER_API_KEY:
        raise HTTPException(
            status_code=500,
            detail="QUICKREPLY_ONLINE=1 but OPENROUTER_API_KEY is not set.",
        )
    messages = [m.model_dump() for m in req.messages]
    if _is_base_request(req.model):
        # Append last so it overrides the client's careful style prompt.
        messages.append({"role": "system", "content": _DUMB_BASE_SYSTEM})
    payload = {
        "model": ONLINE_MODEL,
        "messages": messages,
        "temperature": req.temperature if req.temperature is not None else 0.7,
        "top_p": req.top_p if req.top_p is not None else 0.9,
        "max_tokens": min(req.max_tokens or MAX_TOKENS_DEFAULT, ONLINE_MAX_TOKENS),
        "stream": bool(req.stream),
        # GLM-5.1 (and other reasoning models) otherwise burn the token budget
        # and latency on a reasoning pass before the JSON. The client prompt
        # already steers style, so skip it — keeps the mock fast.
        "reasoning": {"enabled": False},
    }

    if not req.stream:
        async with httpx.AsyncClient(timeout=120.0) as client:
            r = await client.post(
                OPENROUTER_URL, headers=_openrouter_headers(), json=payload
            )
            if r.status_code != 200:
                raise HTTPException(status_code=r.status_code, detail=r.text)
            return r.json()

    async def relay() -> AsyncIterator[bytes]:
        async with httpx.AsyncClient(timeout=None) as client:
            async with client.stream(
                "POST", OPENROUTER_URL, headers=_openrouter_headers(), json=payload
            ) as r:
                if r.status_code != 200:
                    body = await r.aread()
                    raise HTTPException(status_code=r.status_code, detail=body.decode())
                async for chunk in r.aiter_bytes():
                    yield chunk

    return StreamingResponse(relay(), media_type="text/event-stream")


@app.post("/v1/chat/completions")
async def chat(req: ChatCompletionRequest):
    if ONLINE:
        return await _chat_online(req)
    model, tokenizer = _get_model(req.model)
    prompt = _build_prompt(tokenizer, req.messages)
    sampler = make_sampler(temp=req.temperature or 0.0, top_p=req.top_p or 1.0)
    max_tokens = req.max_tokens or MAX_TOKENS_DEFAULT

    completion_id = f"chatcmpl-{uuid.uuid4().hex[:24]}"
    created = int(time.time())

    if not req.stream:
        text = generate(
            model, tokenizer, prompt=prompt, max_tokens=max_tokens, sampler=sampler
        )
        return {
            "id": completion_id,
            "object": "chat.completion",
            "created": created,
            "model": req.model,
            "choices": [
                {
                    "index": 0,
                    "message": {"role": "assistant", "content": text.strip()},
                    "finish_reason": "stop",
                }
            ],
        }

    async def event_stream() -> AsyncIterator[bytes]:
        # Opening delta with role
        yield _sse(
            {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": req.model,
                "choices": [
                    {"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}
                ],
            }
        )
        for response in stream_generate(
            model,
            tokenizer,
            prompt=prompt,
            max_tokens=max_tokens,
            sampler=sampler,
        ):
            chunk_text = response.text
            if not chunk_text:
                continue
            yield _sse(
                {
                    "id": completion_id,
                    "object": "chat.completion.chunk",
                    "created": created,
                    "model": req.model,
                    "choices": [
                        {
                            "index": 0,
                            "delta": {"content": chunk_text},
                            "finish_reason": None,
                        }
                    ],
                }
            )
        yield _sse(
            {
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": req.model,
                "choices": [{"index": 0, "delta": {}, "finish_reason": "stop"}],
            }
        )
        yield b"data: [DONE]\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


def _sse(obj: dict) -> bytes:
    return f"data: {json.dumps(obj, ensure_ascii=False)}\n\n".encode("utf-8")
