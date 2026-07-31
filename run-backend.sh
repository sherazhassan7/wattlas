#!/usr/bin/env bash
# Start the Wattlas FastAPI backend on http://localhost:8000
# Run from anywhere:  ./run-backend.sh
# Finds the repo venv (venv/ or .venv/); creates one and installs the
# backend requirements if neither exists.
set -euo pipefail
cd "$(dirname "$0")"

if [ -x "venv/bin/uvicorn" ]; then
  VENV="venv"
elif [ -x ".venv/bin/uvicorn" ]; then
  VENV=".venv"
else
  VENV="venv"
  [ -d "$VENV" ] || python3 -m venv "$VENV"
  echo "Installing backend requirements into $VENV ..."
  "$VENV/bin/pip" install -q -r api/requirements.txt
fi

exec "$VENV/bin/uvicorn" api.main:app --port 8000
