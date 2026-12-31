#!/usr/bin/env bash
# Opens a built "U1 Ai.app" the way a person would, with a throwaway data folder, and checks
# that its window's server comes up and serves the app. Fails, and prints the app's log, if not.
# Usage: scripts/smoke-mac-app.sh "<path to U1 Ai.app>" [port]
set -euo pipefail

APP_PATH="$1"
PORT="${2:-4391}"
DATA="$(mktemp -d)"
BIN="$APP_PATH/Contents/MacOS/Electron"
[[ -x "$BIN" ]] || { echo "No app executable at $BIN" >&2; exit 1; }

AETHER_DATA_DIR="$DATA" PORT="$PORT" "$BIN" >"$DATA/stdout.log" 2>&1 &
PID=$!
cleanup() {
  kill "$PID" 2>/dev/null || true
  sleep 2
  pkill -f "$APP_PATH/Contents/" 2>/dev/null || true
}
trap cleanup EXIT

fail() {
  echo "U1 Ai did not start: $1" >&2
  echo "--- app.log ---" >&2; cat "$DATA/app.log" 2>/dev/null >&2 || true
  echo "--- stdout ---" >&2; cat "$DATA/stdout.log" >&2 || true
  exit 1
}

for _ in $(seq 1 90); do
  kill -0 "$PID" 2>/dev/null || fail "the app quit by itself"
  if curl -fs -m 2 "http://127.0.0.1:${PORT}/api/health" | grep -q '"ok":true'; then
    curl -fs -m 5 "http://127.0.0.1:${PORT}/" | grep -qi '<div id="root"' || fail "the server answered but did not serve the app page"
    echo "U1 Ai started and served its window on port ${PORT}."
    exit 0
  fi
  sleep 1
done
fail "no answer from the server after 90 seconds"
