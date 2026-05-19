# Quick Reply Generator — ChatNow

WID3002 Natural Language Processing, Semester 2 2025/2026, University of Malaya.
**Group 10** — Tan Hao Wen, Lim Zi Yang, Tan Shi Han, Tan Jia Le
**Lecturer:** Dr. Mohamed N. M. Lubani

A messaging PWA that surfaces context-aware quick reply suggestions powered by a fine-tuned **Qwen3-1.7B** model running entirely in the browser via WebLLM. Zero server-side inference, zero data leakage.

---

## What Has Been Built

### Frontend — ChatNow PWA
- **Next.js 14 App Router** with TypeScript and Tailwind CSS
- **Supabase** (PostgreSQL + Realtime) for message persistence and live updates
- **4 preset users** with fixed UUIDs (Shi Han, Hao Wen, Zi Yang, Jia Le) — pick a name to log in
- Real-time messaging w/ WhatsApp-style tick receipts and online presence
- PWA manifest (`public/manifest.json`)

### In-browser AI (no server inference)
- **WebLLM MLCEngine** in a Web Worker (WebGPU). Two models swappable at runtime:
  - **Base** Qwen3-1.7B (from WebLLM prebuilt registry)
  - **Fine-tuned** Qwen3-1.7B-quickreply (your LoRA, served from `public/models/`)
- **Vercel AI SDK** runs a multi-step agent with tool calling:
  - `detect_language`, `summarize_history`, `pick_tone`,
    `lookup_calendar`, `create_event`, `generate_replies`
- **Slash commands** (`/summarize`, `/translate <lang>`, `/tone <style> <text>`, `/calendar`) — run locally, render as ephemeral 🔒 bubbles, **never sent to Supabase**.
- **Settings → Models** lets the user download, switch, and remove each model.
- **Settings → Calendar** seeds and edits a fake calendar the agent reads via tools.

### Training (Python, offline)
- **`backend/finetune/`** — MLX LoRA pipeline over 4 working datasets:
  DailyDialog, PersonaChat, Bitext customer support, mesolitica Malaysian-SFT (Malay).
- **`backend/finetune/convert_mlc.py`** [NEW] — converts the fused HF checkpoint to MLC q4f16_1 + WebGPU WASM so WebLLM can load it.

---

## Key Files
| Path | Purpose |
|---|---|
| `app/login/page.tsx` | User picker / login screen |
| `app/chat/[userId]/page.tsx` | Chat view + slash command intercept |
| `app/settings/models/page.tsx` | Download / switch / remove models |
| `app/settings/calendar/page.tsx` | Fake calendar CRUD |
| `lib/llm/{engine,worker,registry,aisdk-provider}.ts` | WebLLM + AI SDK wiring |
| `lib/agent/index.ts` | Agent dispatcher (5 purposes) |
| `lib/agent/tools/*.ts` | 6 agent tools |
| `lib/slash/{parse,router}.ts` | Slash command pipeline |
| `lib/calendar/store.ts` | localStorage event store |
| `backend/finetune/*.py` | MLX LoRA training pipeline |

---

## Setup

### Prerequisites
- Node.js 18+
- A WebGPU-capable browser (Chrome/Edge 124+, Safari 18+)
- [Supabase](https://supabase.com) project (free tier OK)
- For training: Apple Silicon Mac, Python 3.11

### 1. Install + run the app
```bash
npm install
cp .env.local.example .env.local      # fill in SUPABASE_URL + ANON_KEY
npm run dev
```
Open http://localhost:3000 → pick a user → open Settings → Models → click Download on the base model. Inference begins after the download completes.

### 2. (Optional) Train your own fine-tuned model
```bash
python3.11 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
python backend/finetune/prepare_data.py    # downloads ~3GB across 4 datasets
python backend/finetune/train.py           # MLX LoRA, ~2-4h on Apple Silicon
python backend/finetune/export.py          # fuse LoRA -> HF safetensors
# Then install nightly mlc-llm and convert to MLC format:
pip install --pre mlc-llm-nightly mlc-ai-nightly -f https://mlc.ai/wheels
python backend/finetune/convert_mlc.py     # -> public/models/qwen3-1.7b-quickreply-MLC/
```
After conversion the **fine-tuned** card on `/settings/models` becomes downloadable.

### 3. Supabase schema
Run the SQL from `docs/supabase-schema.sql` in your Supabase SQL editor. (Same as before — users, messages, RLS allow-all, realtime publication.)

---

## Architecture
- **No backend inference.** All LLM calls happen in the user's browser.
- **No data leakage.** Slash commands + agent tool calls never hit the network.
- **Real chat traffic** still uses Supabase Realtime so the two parties can sync.
- The agent always orchestrates with the **base** model. The fine-tuned LoRA is only used for the final `generate_replies` step (it is reply-style only, not trained for tool calling).

See `docs/superpowers/specs/2026-05-19-webllm-aisdk-migration-design.md` for the full design.
