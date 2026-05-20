# Quick Reply Generator — ChatNow

WID3002 Natural Language Processing, Semester 2 2025/2026, University of Malaya.
**Group 10** — Tan Hao Wen, Lim Zi Yang, Tan Shi Han, Tan Jia Le
**Lecturer:** Dr. Mohamed N. M. Lubani

A messaging PWA that surfaces context-aware quick reply suggestions powered by a fine-tuned **Qwen3-4B** model. Inference runs locally on the developer's Apple Silicon Mac via `mlx-lm` behind a small FastAPI server.

---

## What Has Been Built

### Frontend — ChatNow PWA
- **Next.js 14 App Router** with TypeScript and Tailwind CSS
- **Supabase** (PostgreSQL + Realtime) for message persistence and live updates
- **4 preset users** with fixed UUIDs (Shi Han, Hao Wen, Zi Yang, Jia Le) — pick a name to log in
- Real-time messaging w/ WhatsApp-style tick receipts and online presence
- PWA manifest (`public/manifest.json`)

### AI — local server
- **`backend/server.py`** — FastAPI that loads Qwen3-4B + LoRA via `mlx-lm` and exposes an OpenAI-compatible `/v1/chat/completions` (stream + non-stream). Qwen3 `<think>...</think>` thinking mode is on.
- **Vercel AI SDK** in the frontend uses `@ai-sdk/openai-compatible` pointed at the local server.
- Two model IDs are exposed: `qwen3-4b-base` and `qwen3-4b-quickreply` (base + LoRA adapter).
- Agent (`lib/agent/index.ts`) produces 3 distinct replies per request: mirrors the user's writing style, picks 3 different conversational moves, dedupes, and matches the replier's language.
- A Regenerate button lets the user re-sample on demand.
- **Settings → Models** shows server reachability and which model is loaded.
- **Settings → Calendar** seeds and edits a fake calendar the agent reads.

### Training (Python, offline)
- **`backend/finetune/`** — MLX LoRA pipeline over DailyDialog, PersonaChat, Bitext customer support, mesolitica Malaysian-SFT (Malay).
- LoRA: rank 4, alpha 8, 16 layers, 800 iters, cosine LR 1e-5→1e-6, grad checkpointing, max seq 512.
- Adapter scale is patched to **10.0 (50%)** after training to dial back adapter influence.

---

## Key Files
| Path | Purpose |
|---|---|
| `app/login/page.tsx` | User picker / login screen |
| `app/chat/[userId]/page.tsx` | Chat view |
| `app/settings/models/page.tsx` | Server status + model badges |
| `app/settings/calendar/page.tsx` | Fake calendar CRUD |
| `backend/server.py` | FastAPI + mlx-lm server |
| `backend/serve.sh` | Server launch script |
| `lib/llm/{registry,engine,aisdk-provider}.ts` | HTTP client + AI SDK provider |
| `lib/agent/index.ts` | Reply-suggestion agent |
| `lib/calendar/store.ts` | localStorage event store |
| `backend/finetune/*.py` | MLX LoRA training + eval |

---

## Setup

### Prerequisites
- Node.js 18+
- Apple Silicon Mac, Python 3.11 (for the server + training)
- [Supabase](https://supabase.com) project (free tier OK)

### 1. Backend (mlx server)
```bash
python3.11 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
./backend/serve.sh                       # http://127.0.0.1:8000
```
First request downloads the Qwen3-4B base from Hugging Face (cached). The fine-tuned variant loads from `backend/model/adapters/`.

### 2. Frontend
```bash
npm install
cp .env.local.example .env.local         # fill SUPABASE_URL + ANON_KEY
npm run dev                              # http://localhost:3000
```
Optional: set `NEXT_PUBLIC_LLM_SERVER` if the server is not on `http://localhost:8000`.

### 3. Train your own LoRA (optional)
```bash
source backend/.venv/bin/activate
python backend/finetune/prepare_data.py  # downloads ~3GB across 4 datasets
python backend/finetune/train.py         # MLX LoRA, ~30-60 min on M-series
# (optional) patch scale to 50%
python -c "import json,pathlib; p=pathlib.Path('backend/model/adapters/adapter_config.json'); c=json.loads(p.read_text()); c.setdefault('lora_parameters',{})['scale']=10.0; p.write_text(json.dumps(c,indent=2))"
python backend/finetune/evaluate.py --data backend/data/holdout_realistic.jsonl --max-eval 100 --n-replies 3
```

### 4. Supabase schema
Run the SQL from `docs/supabase-schema.sql` in the Supabase SQL editor.

---

## Architecture
- Inference runs on the developer's machine via `mlx-lm`. The frontend talks HTTP to `127.0.0.1:8000`. No third-party LLM API.
- Real chat traffic still uses Supabase Realtime so the two parties can sync.
- The agent always orchestrates with the base model. The fine-tuned LoRA produces the final reply text only — it is trained for reply style, not tool calling.

See `RUN.md` for the two-terminal run order. Older design docs under `docs/superpowers/` capture the abandoned in-browser WebLLM / MediaPipe paths (kept as history).
