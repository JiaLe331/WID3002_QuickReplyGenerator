# Quick Reply Generator — ChatNow

WID3002 Natural Language Processing, Semester 2 2025/2026, University of Malaya.
**Group 10** — Tan Hao Wen, Lim Zi Yang, Tan Shi Han, Tan Jia Le
**Lecturer:** Dr. Mohamed N. M. Lubani

A messaging PWA that surfaces context-aware quick reply suggestions powered by a fine-tuned **Qwen3-4B** model. Inference runs locally on the developer's Apple Silicon Mac via `mlx-lm` behind a small FastAPI server.

**Live demo:** https://subumbellate-pamila-sterilisable.ngrok-free.dev/ (only up while the host machine runs the servers + ngrok tunnel — see [RUN.md](RUN.md))

---

## What Has Been Built

### Frontend — ChatNow PWA
- **Next.js 14 App Router** with TypeScript and Tailwind CSS
- **Supabase** (PostgreSQL + Realtime) for message persistence and live updates
- **4 preset users** with fixed UUIDs (Shi Han, Hao Wen, Zi Yang, Jia Le) — pick a name to log in
- Real-time messaging w/ WhatsApp-style tick receipts and online presence
- Seed conversations span **English, Malay, and Chinese** (Jia Le ↔ Shi Han) to exercise the agent's language mirroring
- **Responsive / mobile-first** layout throughout — usable like a mobile app on a phone
- Sidebar footer with quick nav (Models · Calendar · Eval) and a **Sign out** button
- PWA manifest (`public/manifest.json`)

### AI — local server
- **`backend/server.py`** — FastAPI that loads Qwen3-4B + LoRA via `mlx-lm` and exposes an OpenAI-compatible `/v1/chat/completions` (stream + non-stream). Qwen3 `<think>...</think>` thinking mode is on.
- **Vercel AI SDK** in the frontend uses `@ai-sdk/openai-compatible` pointed at the local server.
- Two model IDs are exposed: `qwen3-4b-base` and `qwen3-4b-quickreply` (base + LoRA adapter).
- Agent (`lib/agent/index.ts`) produces 3 distinct replies per request: mirrors the user's writing style, picks 3 different conversational moves, dedupes, and matches the replier's language.
- A Regenerate button lets the user re-sample on demand.
- **Settings → Models** shows server reachability and which model is loaded.
- **Settings → Calendar** — a shared month-grid calendar (Supabase-backed, visible to all users) the agent reads when drafting replies.
- The browser reaches the model server through a same-origin proxy: Next.js rewrites `/llm/*` to the FastAPI server, so there's **no CORS** and the app is **ngrok-ready behind a single tunnel** (see RUN.md).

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
| `app/settings/calendar/page.tsx` | Shared month-grid calendar CRUD |
| `app/settings/eval/page.tsx` | Model evaluation dashboard + A/B comparison |
| `components/Sidebar.tsx` | Conversation list + footer nav / sign out |
| `next.config.mjs` | `/llm/*` → FastAPI proxy (no CORS, ngrok-ready) |
| `backend/server.py` | FastAPI + mlx-lm server |
| `backend/serve.sh` | Server launch script |
| `lib/llm/{registry,engine,aisdk-provider}.ts` | HTTP client + AI SDK provider |
| `lib/agent/index.ts` | Reply-suggestion agent |
| `lib/calendar/store.ts` | Supabase shared event store |
| `docs/calendar-events.sql` | Calendar table + seed events |
| `docs/chinese-conversation.sql` | Chinese seed conversation (Jia Le ↔ Shi Han) |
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
The browser reaches the model server via the `/llm` proxy (configured in
`next.config.mjs`), so no extra config is needed when the FastAPI server is on
`127.0.0.1:8000`. If it runs elsewhere, set `LLM_SERVER` (server-side proxy
target) or `NEXT_PUBLIC_LLM_SERVER` (browser hits it directly).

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

For the shared calendar (events visible to all users + sample data), also run
`docs/calendar-events.sql`. To load the Chinese seed conversation between
Jia Le and Shi Han, run `docs/chinese-conversation.sql`.

### 5. Share publicly with ngrok (demo / presentation)
Only one tunnel is needed — point it at the Next.js port; the `/llm` proxy
handles the model server. After `ngrok config add-authtoken <token>` once:
```bash
ngrok http 3000 --domain=subumbellate-pamila-sterilisable.ngrok-free.dev --log=stdout
```
Then open https://subumbellate-pamila-sterilisable.ngrok-free.dev/ . See RUN.md
for the full run order.

---

## Architecture
- Inference runs on the developer's machine via `mlx-lm`. No third-party LLM API.
- The browser never calls `:8000` directly — it hits `/llm/*` on the Next.js origin, which proxies to the FastAPI server (`browser → Next.js → 127.0.0.1:8000`). One origin means no CORS and a single ngrok tunnel suffices.
- Real chat traffic still uses Supabase Realtime so the two parties can sync.
- The agent always orchestrates with the base model. The fine-tuned LoRA produces the final reply text only — it is trained for reply style, not tool calling.

See `RUN.md` for the two-terminal run order. Older design docs under `docs/superpowers/` capture the abandoned in-browser WebLLM / MediaPipe paths (kept as history).
