"""
FastAPI backend for Quick Reply Generator.
Loads both base and fine-tuned models directly — no separate inference servers needed.

Run:
  .venv/bin/uvicorn api.main:app --reload --port 8000

Endpoints:
  POST /suggest/base            — single inference, base model
  POST /suggest/finetuned       — single inference, fine-tuned model
  POST /suggest/base/batch      — batch inference, base model
  POST /suggest/finetuned/batch — batch inference, fine-tuned model
  GET  /health                  — liveness check
"""

import gc
import re
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from mlx_lm import generate, load
from mlx_lm.sample_utils import make_sampler
from pydantic import BaseModel, Field

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ADAPTER_PATH = str(PROJECT_ROOT / "model" / "adapters")
MODEL_NAME = "Qwen/Qwen3-2B"

FT_TEMPERATURES = [0.5, 0.65, 0.8]

_models: dict[str, Any] = {}

# ---------------------------------------------------------------------------
# Lifespan — load both models once at startup
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"Loading base model: {MODEL_NAME}")
    base_model, base_tok = load(MODEL_NAME)
    _models["base"] = (base_model, base_tok)
    print("Base model ready.")

    if Path(ADAPTER_PATH).exists():
        print(f"Loading fine-tuned model: {ADAPTER_PATH}")
        ft_model, ft_tok = load(MODEL_NAME, adapter_path=ADAPTER_PATH)
        _models["finetuned"] = (ft_model, ft_tok)
        print("Fine-tuned model ready.")
    else:
        print(f"WARNING: adapter not found at {ADAPTER_PATH} — /suggest/finetuned* will return 503.")

    yield
    _models.clear()
    gc.collect()


# ---------------------------------------------------------------------------
# App
# ---------------------------------------------------------------------------

app = FastAPI(title="Quick Reply Generator API", version="3.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------


class ChatMessage(BaseModel):
    speaker: str = Field(..., description="Speaker name, e.g. 'Alex'")
    text: str = Field(..., min_length=1)


class SuggestRequest(BaseModel):
    messages: list[ChatMessage] = Field(..., min_length=1)
    reply_as: str = Field(..., description="Who should reply")
    max_tokens: int = Field(150, ge=50, le=500)
    temperature: float = Field(0.7, ge=0.0, le=2.0)


class BatchSuggestRequest(BaseModel):
    conversations: list[list[ChatMessage]] = Field(..., min_length=1)
    reply_as: list[str] = Field(..., description="reply_as per conversation, same length as conversations")
    max_tokens: int = Field(150, ge=50, le=500)
    temperature: float = Field(0.7, ge=0.0, le=2.0)


class ReplyResult(BaseModel):
    replies: list[str]
    raw: str


class BatchReplyResult(BaseModel):
    results: list[ReplyResult]


class HealthResponse(BaseModel):
    status: str
    models_loaded: list[str]


# ---------------------------------------------------------------------------
# Prompt building
# ---------------------------------------------------------------------------


def _system_prompt_base(reply_as: str, other_speaker: str) -> str:
    return (
        f"You are {reply_as} in a casual conversation with {other_speaker}. "
        f"Generate exactly 3 short, natural reply options {reply_as} could send next. "
        "Each reply must directly respond to the last message, be under 15 words, and vary in intent. "
        "Format:\n1. [reply]\n2. [reply]\n3. [reply]"
    )


def _system_prompt_ft(reply_as: str, other_speaker: str) -> str:
    return (
        f"You are {reply_as} in a casual conversation with {other_speaker}. "
        f"Write one short, natural reply {reply_as} could send next. "
        "Reply directly to the last message. Keep it under 15 words. Sound human and casual."
    )


def _build_chat_messages(messages: list[ChatMessage], reply_as: str, system_prompt: str) -> list[dict]:
    chat = [{"role": "system", "content": system_prompt}]
    for msg in messages:
        role = "assistant" if msg.speaker == reply_as else "user"
        chat.append({"role": role, "content": msg.text})
    return chat


# ---------------------------------------------------------------------------
# Core inference
# ---------------------------------------------------------------------------


def _is_repetitive(text: str, threshold: float = 0.35) -> bool:
    words = text.split()
    if len(words) < 5:
        return False
    if max(words.count(w) for w in set(words)) / len(words) > threshold:
        return True
    ngrams = [" ".join(words[i:i+4]) for i in range(len(words) - 3)]
    if ngrams and max(ngrams.count(g) for g in set(ngrams)) > 2:
        return True
    return False


def _parse_replies(text: str) -> list[str]:
    replies = []
    for line in text.strip().splitlines():
        match = re.match(r"^\d+\.\s*(.+)", line.strip())
        if match:
            replies.append(match.group(1).strip())
    return replies[:3] if replies else [text.strip()]


def _generate_one(model, tokenizer, chat_messages: list[dict], max_tokens: int, temperature: float) -> str:
    prompt = tokenizer.apply_chat_template(
        chat_messages, tokenize=False, add_generation_prompt=True, enable_thinking=False
    )
    return generate(
        model,
        tokenizer,
        prompt=prompt,
        max_tokens=max_tokens,
        sampler=make_sampler(temp=temperature, top_p=0.9, top_k=50),
    ).strip()


def _infer(model_key: str, messages: list[ChatMessage], reply_as: str, max_tokens: int, temperature: float) -> ReplyResult:
    if model_key not in _models:
        raise HTTPException(status_code=503, detail=f"'{model_key}' model is not loaded.")
    model, tokenizer = _models[model_key]
    other_speaker = messages[-1].speaker

    if model_key == "finetuned":
        system = _system_prompt_ft(reply_as, other_speaker)
        chat = _build_chat_messages(messages, reply_as, system)
        replies = []
        for t in FT_TEMPERATURES:
            reply = _generate_one(model, tokenizer, chat, 200, t)
            if _is_repetitive(reply):
                reply = _generate_one(model, tokenizer, chat, 200, 0.4)
            replies.append(reply)
        raw = "\n".join(f"{i+1}. {r}" for i, r in enumerate(replies))
        return ReplyResult(replies=replies, raw=raw)

    system = _system_prompt_base(reply_as, other_speaker)
    chat = _build_chat_messages(messages, reply_as, system)
    raw = _generate_one(model, tokenizer, chat, max_tokens, temperature)
    return ReplyResult(replies=_parse_replies(raw), raw=raw)


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------


@app.get("/health", response_model=HealthResponse)
def health():
    return HealthResponse(status="ok", models_loaded=list(_models.keys()))


@app.post("/suggest/base", response_model=ReplyResult)
def suggest_base(req: SuggestRequest):
    return _infer("base", req.messages, req.reply_as, req.max_tokens, req.temperature)


@app.post("/suggest/finetuned", response_model=ReplyResult)
def suggest_finetuned(req: SuggestRequest):
    return _infer("finetuned", req.messages, req.reply_as, req.max_tokens, req.temperature)


@app.post("/suggest/base/batch", response_model=BatchReplyResult)
def suggest_base_batch(req: BatchSuggestRequest):
    if len(req.conversations) != len(req.reply_as):
        raise HTTPException(status_code=422, detail="conversations and reply_as must be the same length.")
    return BatchReplyResult(
        results=[
            _infer("base", msgs, ra, req.max_tokens, req.temperature)
            for msgs, ra in zip(req.conversations, req.reply_as)
        ]
    )


@app.post("/suggest/finetuned/batch", response_model=BatchReplyResult)
def suggest_finetuned_batch(req: BatchSuggestRequest):
    if len(req.conversations) != len(req.reply_as):
        raise HTTPException(status_code=422, detail="conversations and reply_as must be the same length.")
    return BatchReplyResult(
        results=[
            _infer("finetuned", msgs, ra, req.max_tokens, req.temperature)
            for msgs, ra in zip(req.conversations, req.reply_as)
        ]
    )
