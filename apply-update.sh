#!/usr/bin/env bash
# Installs a change that U1 has already tested, and goes back if that fails.
# U1 runs this after you press Install. It keeps running while the app closes and opens again.
# Usage: apply-update.sh <project folder> <tested commit> <result file> <app|project>
set -uo pipefail

SOURCE="$1"
COMMIT="$2"
RESULT="$3"
KIND="$4"
APP="/Applications/U1 Ai.app"
WATCH="$HOME/Library/LaunchAgents/local.aether.autoupdate.plist"
NODE_BIN=""
if [[ -n "${U1_NODE_BIN:-}" && "$U1_NODE_BIN" == /* && -x "$U1_NODE_BIN/npm" ]]; then
  NODE_BIN="$U1_NODE_BIN:"
fi
export PATH="${NODE_BIN}$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

cd "$SOURCE" || exit 1
BEFORE="$(git rev-parse HEAD)" || exit 1

finish() {
  # The watcher rebuilds when files change, so it stays off until everything is in place.
  if [[ "$KIND" == app && -f "$WATCH" ]]; then
    launchctl bootstrap "gui/$(id -u)" "$WATCH" 2>/dev/null || true
  fi
  printf '%s\n' "$1" > "$RESULT.part" && mv "$RESULT.part" "$RESULT"
  if [[ "$KIND" == app ]]; then open "$APP"; fi
  exit 0
}

if [[ "$KIND" == app && -f "$WATCH" ]]; then
  launchctl bootout "gui/$(id -u)/local.aether.autoupdate" 2>/dev/null || true
fi

# Another program that looks at the project can hold Git's lock for a moment.
patiently() {
  local tries=0
  until "$@"; do
    tries=$((tries + 1))
    if ((tries >= 20)); then return 1; fi
    sleep 0.5
  done
}

echo "Adding the change to the project..."
if ! git merge-base --is-ancestor HEAD "$COMMIT"; then
  finish "The project changed since this was tested, so nothing was installed."
fi
if ! patiently git -c core.hooksPath=/dev/null merge --ff-only "$COMMIT"; then
  finish "Git could not add the change, so nothing was installed. The record has the details."
fi

install_all() {
  echo "Installing packages..."
  npm ci || return 1
  if [[ "$KIND" == app ]]; then
    bash ./install-app.sh
  else
    echo "Building..."
    npm run build
  fi
}

if install_all; then finish ok; fi

echo "Going back to the version before..."
# --keep refuses to touch a file that someone edited in the meantime.
patiently git reset --keep "$BEFORE" && npm ci && { [[ "$KIND" == app ]] || npm run build; }
finish "It could not be installed, so U1 went back to the version before. The record has the details."
