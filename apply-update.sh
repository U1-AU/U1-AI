#!/usr/bin/env bash
# Apply an already-tested change; preserve source and bundle on failure.
# Usage: apply-update.sh <source> <tested commit> <result> <app|project> [app path] [native pid] [backend pid] [reopen|quit] [expected source SHA]
set -uo pipefail
SOURCE="$1"
COMMIT="$2"
RESULT="$3"
KIND="$4"
APP="${5:-/Applications/U1 Ai.app}"
NATIVE_PID="${6:-}"
BACKEND_PID="${7:-}"
MODE="${8:-reopen}"
EXPECTED="${9:-}"
WATCH="$HOME/Library/LaunchAgents/local.aether.autoupdate.plist"
NODE_BIN=""
if [[ -n "${U1_NODE_BIN:-}" && "$U1_NODE_BIN" == /* && -x "$U1_NODE_BIN/npm" && -x "$U1_NODE_BIN/node" ]]; then NODE_BIN="$U1_NODE_BIN:"; fi
export PATH="${NODE_BIN}$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
cd "$SOURCE" || exit 1
BEFORE="$(git rev-parse HEAD)" || exit 1
RESTART=0
finish() {
  printf '%s\n' "$1" > "$RESULT.part" && mv "$RESULT.part" "$RESULT"
  if [[ "$KIND" == app && "$MODE" == reopen && "$RESTART" == 1 ]]; then open "$APP"; fi
  exit 0
}
if [[ "$KIND" == app ]]; then
  [[ "$APP" == /*/U1\ Ai.app && ! -L "$APP" && -d "$APP" ]] || finish "Installed app location could not be verified."
  [[ "$NATIVE_PID" =~ ^[0-9]+$ && "$BACKEND_PID" =~ ^[0-9]+$ ]] || finish "No verified native shutdown. Nothing was installed."
  [[ ! -e "$WATCH" && ! -L "$WATCH" ]] || finish "Legacy updater needs manual removal. Nothing was installed."
  echo "Waiting for U1 AI to quit normally..."
  for n in {1..80}; do
    if ! kill -0 "$NATIVE_PID" 2>/dev/null && ! kill -0 "$BACKEND_PID" 2>/dev/null; then RESTART=1; break; fi
    sleep 0.25
  done
  [[ "$RESTART" == 1 ]] || finish "U1 AI did not quit. Nothing was installed."
fi
[[ -z "$EXPECTED" || "$BEFORE" == "$EXPECTED" ]] || finish "The source moved after testing. Nothing was installed."
STATUS="$(git status --porcelain)" || finish "Git could not verify the source. Nothing was installed."
[[ "$STATUS" == "" ]] || finish "The source has local changes. Nothing was installed."
patiently() {
  local tries=0
  until "$@"; do
    tries=$((tries + 1))
    if ((tries >= 20)); then return 1; fi
    sleep 0.5
  done
}
echo "Adding the tested change to the project..."
if ! git merge-base --is-ancestor HEAD "$COMMIT"; then finish "The project changed since this was tested, so nothing was installed."; fi
if ! patiently git -c core.hooksPath=/dev/null merge --ff-only "$COMMIT"; then finish "Git could not add the change, so nothing was installed."; fi
install_all() {
  echo "Installing packages..."
  npm ci --no-audit --no-fund || return 1
  if [[ "$KIND" == app ]]; then
    # Automatic candidates cannot touch this script or the installer; manual candidates are reviewed.
    bash ./install-app.sh --dest "$APP"
  else
    echo "Building..."
    npm run build
  fi
}
if [[ "$(git rev-parse HEAD)" == "$COMMIT" ]] && install_all; then finish ok; fi
echo "Going back to the version before..."
if patiently git reset --keep "$BEFORE" && npm ci --no-audit --no-fund && { [[ "$KIND" == app ]] || npm run build; }; then
  finish "Installation failed; restored the prior source and preserved the prior app."
fi
finish "Installation failed and source rollback could not be verified. The prior app backup has been retained; inspect the log before retrying."
