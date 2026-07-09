#!/usr/bin/env bash
# Start the Wattlas FastAPI backend on http://localhost:8000
# Run from anywhere:  ./run-backend.sh
set -euo pipefail
cd "$(dirname "$0")"
exec .venv/bin/uvicorn api.main:app --port 8000
