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

## Environment override

To point the frontend at a different server (e.g. a tunneled remote):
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
