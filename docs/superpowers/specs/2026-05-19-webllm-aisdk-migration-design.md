# Design — WebLLM + Vercel AI SDK Client-Side Migration

**Date:** 2026-05-19
**Owner:** Lim Zi Yang (Group 10)
**Status:** Approved by user (autonomous execution authorized 2026-05-19)
**Supersedes:** FastAPI/MLX server inference in `backend/api/main.py`

---

## 1. Goal

Move all model inference out of the FastAPI/MLX server and into the browser using WebLLM. Orchestrate the model through the Vercel AI SDK with tool calling so we can demo a real agent loop, a simulated calendar, and ephemeral slash commands — all without sending user data to any server. Python remains only for training.

The pitch line: **fine-tuned LLM running locally in your browser, zero data leakage, agent tool-calling included.**

## 2. Architecture

```
┌────────────────────── Browser (Next.js PWA) ───────────────────────────┐
│ React UI                                                                │
│  ├─ Chat input                                                          │
│  │   ├─ "/cmd …"  → Slash router → Agent (ephemeral, local-only)       │
│  │   └─ normal    → Supabase insert (synced to other party)            │
│  ├─ Suggestion bar (3 reply pills, agent output)                        │
│  ├─ /settings/models  (download / remove per model)                     │
│  └─ /settings/calendar (CRUD fake events)                               │
│                                                                         │
│ AI SDK Agent (streamText + tools, stopWhen: stepCountIs(5))             │
│  └─ Tools: detect_language, summarize_history, pick_tone,               │
│            lookup_calendar, create_event, generate_replies              │
│                                                                         │
│ Provider: createOpenAICompatible({ baseURL: "webllm://local" })         │
│           → custom fetch impl forwards to MLCEngine.chat.completions    │
│                                                                         │
│ Engine: WebLLM MLCEngine in a Web Worker (WebGPU)                       │
│  ├─ Base:      Qwen3-1.7B-q4f16_1-MLC (WebLLM prebuilt registry)        │
│  └─ Finetuned: Qwen3-1.7B-quickreply  (served from /public/models)      │
│                                                                         │
│ Storage:                                                                │
│  ├─ IndexedDB + Cache API — model shards (WebLLM-managed)               │
│  ├─ localStorage — fake calendar events, active model id                │
│  ├─ component state — ephemeral slash output (never persisted)          │
│  └─ Supabase remote — real synced messages only                         │
└─────────────────────────────────────────────────────────────────────────┘

┌──────────────── Dev machine (Python, offline only) ────────────────────┐
│ backend/finetune/                                                       │
│  ├─ prepare_data.py   (download mesolitica + others, format chats)      │
│  ├─ train.py          (MLX LoRA on Qwen3-1.7B-Instruct)                 │
│  ├─ export.py         (fuse LoRA → HF safetensors)                      │
│  └─ convert_mlc.py    [NEW] HF → MLC q4f16_1 + compile WASM             │
│                       → public/models/qwen3-1.7b-quickreply-MLC/        │
└─────────────────────────────────────────────────────────────────────────┘

DELETED: backend/api/main.py, fastapi+uvicorn+pydantic+mlx-lm at runtime
KEPT:    backend/finetune/* (training), backend/data/*
```

## 3. Components

### 3.1 WebLLM engine wrapper (`lib/llm/engine.ts`)

- Singleton `MLCEngine` running in a dedicated Web Worker (`lib/llm/worker.ts`).
- Public API:
  - `loadModel(id: ModelId, onProgress: (p: InitProgressReport) => void): Promise<void>`
  - `unloadModel(id: ModelId): Promise<void>`
  - `deleteModel(id: ModelId): Promise<void>`  — calls `webllm.deleteModelAllInfoInCache` + `MLCEngine.unload`.
  - `getStatus(id: ModelId): "not-downloaded" | "downloading" | "ready"` — by querying IndexedDB sizes and the engine's loaded-model registry.
  - `openAIChat(messages, opts)` — passthrough to `engine.chat.completions.create`.

`ModelId` is the enum `"base" | "finetuned"`. Mapping to MLC IDs lives in `lib/llm/registry.ts`:

```ts
export const MODELS: Record<ModelId, ModelConfig> = {
  base: {
    mlcId: "Qwen3-1.7B-q4f16_1-MLC",
    label: "Qwen3-1.7B (base)",
    sizeMB: 1024,
    // uses WebLLM's prebuilt registry — no model_url override
  },
  finetuned: {
    mlcId: "Qwen3-1.7B-quickreply-q4f16_1-MLC",
    label: "Qwen3-1.7B (fine-tuned)",
    sizeMB: 1024,
    modelUrl: "/models/qwen3-1.7b-quickreply-MLC/",
    modelLib: "/models/qwen3-1.7b-quickreply-MLC/qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm",
  },
};
```

If the finetuned files are missing (training not run yet), `lib/llm/registry.ts` reports `available: false` and the settings card shows "Run training pipeline first."

### 3.2 AI SDK provider shim (`lib/llm/aisdk-provider.ts`)

WebLLM's `engine.chat.completions.create()` is OpenAI-shape. We wrap it as an AI SDK provider via `createOpenAICompatible`, passing a custom `fetch` that routes requests directly to the engine instead of HTTP:

```ts
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { engine } from "./engine";

const webllmFetch: typeof fetch = async (_url, init) => {
  const body = JSON.parse(init!.body as string);
  if (body.stream) {
    const stream = await engine.chat.completions.create({ ...body, stream: true });
    return new Response(toSSEReadable(stream), {
      headers: { "Content-Type": "text/event-stream" },
    });
  }
  const result = await engine.chat.completions.create({ ...body, stream: false });
  return new Response(JSON.stringify(result), {
    headers: { "Content-Type": "application/json" },
  });
};

export const webllm = createOpenAICompatible({
  name: "webllm",
  baseURL: "webllm://local",
  fetch: webllmFetch,
});
// usage: streamText({ model: webllm("base"), tools, messages })
```

### 3.3 Agent (`lib/agent/index.ts`)

Single `runAgent({ purpose, ... })` function. `purpose` switches the system prompt + active tool set + stop condition.

| Purpose | Tools enabled | stopWhen | Output |
|---|---|---|---|
| `"suggest"` | detect_language, summarize_history, pick_tone, lookup_calendar, generate_replies | stepCountIs(5) | 3 reply strings |
| `"slash:summarize"` | summarize_history | stepCountIs(2) | summary text |
| `"slash:translate"` | detect_language | stepCountIs(2) | translation text |
| `"slash:tone"` | pick_tone | stepCountIs(2) | rewritten text |
| `"slash:calendar"` | lookup_calendar, create_event | stepCountIs(3) | rendered calendar block |

All purposes use `streamText` so tokens stream into the UI live.

### 3.4 Tools (`lib/agent/tools/*.ts`)

Each tool exports `{ description, inputSchema (zod), execute }`. Pure functions where possible.

- **detect_language** — heuristic (char-set + stopword counts), no LLM call.
- **summarize_history** — nested `generateText` on last N turns.
- **pick_tone** — `generateObject({ schema: z.enum([...]) })` over recent context.
- **lookup_calendar** — reads `localStorage["chatnow.calendar"]`, filters by date range.
- **create_event** — writes to `localStorage["chatnow.calendar"]`, returns confirmation.
- **generate_replies** — `generateObject({ schema: z.object({ replies: z.array(z.string()).length(3) }) })`.

### 3.5 Slash command router (`lib/slash/index.ts`)

When chat input matches `^/(\w+)(\s+(.*))?$`, intercept before Supabase insert:

```ts
parseSlash("/translate en") → { cmd: "translate", arg: "en" }
```

Routes:
| Pattern | Agent purpose | Render |
|---|---|---|
| `/summarize` | `slash:summarize` | ephemeral bubble, italic |
| `/translate <lang>` | `slash:translate` | ephemeral bubble, "Translation:" prefix |
| `/tone <style> <text…>` | `slash:tone` | ephemeral bubble, replaces draft |
| `/calendar` | `slash:calendar` | inline calendar card |

Ephemeral bubbles live in component state only — never inserted into Supabase `messages`. They share UI with normal bubbles but have a "🔒 only visible to you" badge and lock icon. Cleared on route change.

### 3.6 Calendar (`lib/calendar/store.ts` + `app/settings/calendar/page.tsx`)

- Store: `{ id, title, start: ISOString, end: ISOString }[]` in `localStorage["chatnow.calendar"]`.
- Settings page: simple list + add form. Seeded with 3 demo events on first visit so the demo isn't empty.
- Accessed by tools `lookup_calendar` / `create_event`.

### 3.7 Settings — model manager (`app/settings/models/page.tsx`)

Two cards (base, finetuned). Each shows:
- Label, size, status, progress bar (when downloading).
- Buttons: `Download` / `Use` / `Remove`. `Remove` calls `engine.deleteModel(id)` and confirms with a modal.
- Live progress wired through `engine.loadModel(id, onProgress)` callbacks.

`Use` sets `localStorage["chatnow.activeModel"]` and reloads the engine.

### 3.8 Suggestion bar rewrite (`components/ChatNowSuggestions.tsx`)

Replace static array with hook `useAgentSuggestions(messages, replyAs)` that calls `runAgent({ purpose: "suggest" })` on the latest turn. Debounced 500ms after the last message change. Cancels on unmount.

Shows skeleton pills while streaming. If no model loaded, shows "Load a model in Settings → Models" link instead.

## 4. Data flow examples

### 4.1 Normal reply suggestion
```
new incoming message arrives via Supabase realtime
  → useAgentSuggestions hook fires
  → runAgent({ purpose: "suggest", messages, replyAs })
    → streamText loops:
       step 1: model calls detect_language("…") → "en"
       step 2: model calls pick_tone(history)   → "casual"
       step 3: model calls lookup_calendar(...) → [] (or matches)
       step 4: model calls generate_replies(ctx, "casual")
                 → { replies: ["sure!", "on my way", "later?"] }
    → returns 3 strings
  → suggestion bar renders pills
```

### 4.2 Slash command `/summarize`
```
user types "/summarize" → Enter
  → slash router intercepts, parseSlash → { cmd: "summarize" }
  → runAgent({ purpose: "slash:summarize", messages })
    → summarize_history tool → 1 sentence summary
  → ephemeral bubble appended to local chat state (NOT Supabase)
  → other user sees nothing
```

### 4.3 Model removal
```
user clicks Remove on finetuned card
  → confirm modal
  → engine.deleteModel("finetuned")
    → engine.unload()
    → webllm.deleteModelAllInfoInCache(mlcId)  // wipes IndexedDB + Cache
  → status flips to "not-downloaded"
```

## 5. Training pipeline changes (Python)

### 5.1 Dataset
- Switch from current placeholder to mesolitica/malay-dataset (chat splits) plus existing english chat data. Cleaned and chat-templated into Qwen3 chat format.
- `backend/finetune/prepare_data.py` rewritten to:
  - download via `datasets.load_dataset("mesolitica/malay-dataset", ...)`,
  - filter for conversational rows,
  - format into `{messages: [{role, content}, …]}` JSONL,
  - write `backend/data/processed/{train,val}.jsonl`.

### 5.2 Train
- `backend/finetune/train.py` — base model id flipped from `Qwen/Qwen3-2B` (nonexistent) to `Qwen/Qwen3-1.7B-Instruct`. Same MLX-LoRA recipe. `config.yaml` updated.

### 5.3 Export + convert
- `backend/finetune/export.py` already fuses LoRA → HF safetensors. Keep.
- **NEW** `backend/finetune/convert_mlc.py`:
  ```bash
  mlc_llm convert_weight  <HF_DIR>  --quantization q4f16_1 -o <OUT>
  mlc_llm gen_config     <HF_DIR>  --quantization q4f16_1 \
        --conv-template qwen2 -o <OUT>
  mlc_llm compile        <OUT>/mlc-chat-config.json \
        --device webgpu -o <OUT>/qwen3-1.7b-q4f16_1-ctx4k_cs1k-webgpu.wasm
  ```
  Output goes to `public/models/qwen3-1.7b-quickreply-MLC/`.

### 5.4 Deleted from runtime
- `backend/api/main.py` — gone.
- `backend/requirements.txt` — drop `fastapi`, `uvicorn`, `pydantic`. Keep `mlx-lm`, add `mlc-llm`, `datasets`.

## 6. Privacy guarantees

- All inference runs in the browser via WebGPU. No tokens cross the network.
- Slash command output is held in component state and never inserted into Supabase.
- Calendar lives in `localStorage` — not in Supabase, not synced.
- Only normal-typed messages (no leading slash) hit `messages` table.
- A visible "🔒 local AI" badge in the chat header confirms this for the demo.

## 7. Non-goals

- Server-side inference fallback for browsers without WebGPU (Safari < 18, mobile Chrome on older Android). Show a "browser unsupported" banner instead.
- Cross-device model sync. Each browser downloads its own copy.
- Real calendar integration (Google/Outlook). Fake events only.
- Tool-call accuracy guarantees for the fine-tuned LoRA — LoRAs often regress tool calling vs base. Mitigation: keep base model selectable so the demo always works.

## 8. Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| WebGPU absent on viewer's browser | Medium | Feature-detect; show install/upgrade banner. |
| Fine-tuned LoRA loses tool-calling ability | Medium | Default agent uses base model; finetuned model used for `generate_replies` only. |
| 1GB download too slow for live demo | Medium | Pre-download in advance; progress bar with cancel. |
| `mlc-llm` compile toolchain broken on user's machine | Low | Provide ready-made fine-tuned MLC bundle in repo `public/models/`. |
| Supabase env not set during dev | High (already true) | Existing `lib/supabase.ts` fallback handles it; mock realtime in tests. |

## 9. Acceptance

The migration is done when:
1. `npm run dev` boots the app with no FastAPI process running.
2. Settings → Models lets the user download, switch, and remove both models.
3. Sending a chat message produces 3 suggestion pills generated by the in-browser agent within ~5s on a modern laptop.
4. `/summarize`, `/translate en`, `/tone formal hi`, `/calendar` all render ephemeral output and are never written to Supabase (verified via the dashboard).
5. The training pipeline (Python) produces an MLC-format finetuned model that boots in WebLLM and answers a smoke prompt.
6. `backend/api/` and all FastAPI runtime deps are deleted.
