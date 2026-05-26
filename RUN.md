# Running QuickReply

Two processes — the **mlx-lm server** (loads Qwen3 + LoRA, serves chat) and the **Next.js dev server** (UI). Run them in separate terminals.

## Terminal 1 — model server

```bash
cd backend
./serve.sh
```

First request to `/v1/chat/completions` lazy-loads the requested model (~3–5 s on M-series). Both base and FT stay warm in RAM after that.

Quick sanity check:
```bash
curl -s http://127.0.0.1:8000/v1/models | jq .
curl -s -N -X POST http://127.0.0.1:8000/v1/chat/completions \
  -H 'content-type: application/json' \
  -d '{"model":"qwen3-1.7b-quickreply","messages":[{"role":"user","content":"yo lunch tmr?"}],"max_tokens":40}'
```

## Terminal 2 — frontend

```bash
npm run dev
# open http://localhost:3000
```

The settings page (`/settings/models`) shows server status and lets you switch between base and fine-tuned. The agent (lib/agent) uses whichever is active.

## How the browser reaches the model server

The browser never calls `:8000` directly. The Next.js server proxies any
request under `/llm/*` to the FastAPI server (`next.config.mjs` → `rewrites`),
so the page and the model API share one origin. No CORS, and only the Next
port has to be exposed publicly.

```
browser ──/llm/v1/...──▶ Next.js (:3000) ──proxy──▶ FastAPI (127.0.0.1:8000)
```

## Sharing publicly with ngrok (for a demo / presentation)

Only **one** tunnel is needed — point it at the Next.js port. The model server
stays bound to localhost and is reached through the proxy above.

```bash
# Terminal 1: model server (as above)
cd backend && ./serve.sh

# Terminal 2: frontend — a production build is steadier over a tunnel than dev
npm run build && npm run start          # serves on :3000

# Terminal 3: expose the Next port
ngrok http 3000
```

Open the `https://<id>.ngrok-free.app` URL ngrok prints. On the free tier you
click **"Visit Site"** once on ngrok's warning page, then everything (chat,
suggestions, calendar) works — model calls ride through `/llm` on the same
origin, so there's no CORS and no second tunnel.

If the FastAPI server runs on a different host/port, tell Next where to proxy:
```bash
LLM_SERVER=http://192.168.1.50:8000 npm run start
```

## Environment override

To make the browser bypass the proxy and hit a model server directly
(e.g. a separately tunneled remote):
```bash
NEXT_PUBLIC_LLM_SERVER=https://your-host npm run dev
```

## Retraining the LoRA

```bash
cd backend
.venv/bin/python finetune/train.py        # uses config.yaml — 800 iters, Qwen3-1.7B
.venv/bin/python finetune/evaluate.py \
  --data data/holdout_realistic.jsonl --max-eval 100 --n-replies 3
```

Adapter goes to `backend/model/adapters/`. The server picks it up on next chat request after a restart.
