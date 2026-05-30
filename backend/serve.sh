#!/usr/bin/env bash
# Start the QuickReply server.
#
# Usage:
#   ./serve.sh              # local mlx model (default, slower, runs on-device)
#   ./serve.sh --online     # mock via OpenRouter (fast, no local weights)
#
# Online mode reads OPENROUTER_API_KEY (and optional QUICKREPLY_ONLINE_MODEL)
# from backend/.env, which is gitignored. The key never leaves this process —
# the browser still only ever talks to the Next.js /llm proxy.
set -euo pipefail
cd "$(dirname "$0")"

# Load local secrets if present (.env is gitignored).
if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi

if [[ "${1:-}" == "--online" ]]; then
  export QUICKREPLY_ONLINE=1
  : "${QUICKREPLY_ONLINE_MODEL:=z-ai/glm-5.1}"
  export QUICKREPLY_ONLINE_MODEL
  echo "[serve] online mock mode → OpenRouter (${QUICKREPLY_ONLINE_MODEL})"
  if [[ -z "${OPENROUTER_API_KEY:-}" ]]; then
    echo "[serve] WARNING: OPENROUTER_API_KEY not set — put it in backend/.env" >&2
  fi
fi

exec .venv/bin/python -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload
