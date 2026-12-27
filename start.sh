#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

# Ensure Ollama daemon is running
if ! curl -fsS http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
  if [ -d "/Applications/Ollama.app" ]; then
    echo "Starting Ollama..."
    open -g -a /Applications/Ollama.app
    for i in $(seq 1 20); do
      if curl -fsS http://127.0.0.1:11434/api/version >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
  fi
fi

# Build if needed
if [ ! -f "dist/index.html" ] || [ ! -f "dist-server/server/index.js" ]; then
  echo "Building U1 AI..."
  npm run build
fi

PORT="${PORT:-4321}"
URL="http://127.0.0.1:${PORT}"

# Open browser after a short delay once server starts
(
  for i in $(seq 1 20); do
    if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
      U1_PORT="$PORT" node u1.mjs open 2>/dev/null || true
      exit 0
    fi
    sleep 0.5
  done
) &

exec env PORT="$PORT" node dist-server/server/index.js
