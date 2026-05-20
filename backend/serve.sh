#!/usr/bin/env bash
# Start the mlx-lm FastAPI server.
# Usage: ./serve.sh  (from backend/)
set -euo pipefail
cd "$(dirname "$0")"
exec .venv/bin/python -m uvicorn server:app --host 127.0.0.1 --port 8000 --reload
