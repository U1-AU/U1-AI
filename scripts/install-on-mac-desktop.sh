#!/usr/bin/env bash
set -euo pipefail

# Installs U1 AI on macOS as a standalone application (NO code folder on Desktop).
# Source is kept hidden inside ~/Library/Application Support/U1-AI/source so GitHub
# auto-updates work while ~/Desktop shows only the "U1 Ai.app" application icon.

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: U1 AI desktop installation requires macOS." >&2
  exit 1
fi

export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

for cmd in git node npm python3; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: Required tool '$cmd' is not installed on this Mac." >&2
    echo "Install Node.js 22+ and Xcode Command Line Tools, then re-run." >&2
    exit 1
  fi
done

REPO_URL="https://github.com/U1-AU/U1-AI.git"
HIDDEN_BASE="$HOME/Library/Application Support/U1-AI"
SOURCE_DIR="$HIDDEN_BASE/source"
APP_DEST="/Applications/U1 Ai.app"
DESKTOP_LINK="$HOME/Desktop/U1 Ai.app"

mkdir -p "$HIDDEN_BASE"

if [[ -d "$SOURCE_DIR/.git" ]]; then
  echo "Updating hidden U1 AI source in $SOURCE_DIR..."
  git -C "$SOURCE_DIR" fetch --quiet origin main
  git -C "$SOURCE_DIR" checkout --quiet main
  git -C "$SOURCE_DIR" pull --ff-only origin main
else
  echo "Downloading U1 AI source into hidden directory $SOURCE_DIR..."
  rm -rf "$SOURCE_DIR"
  git clone --branch main --single-branch "$REPO_URL" "$SOURCE_DIR"
fi

echo "Installing dependencies..."
(cd "$SOURCE_DIR" && npm ci --no-audit --no-fund)

echo "Building and installing standalone U1 Ai.app into /Applications..."
(cd "$SOURCE_DIR" && ./install-app.sh --dest "$APP_DEST")

if [[ -L "$DESKTOP_LINK" ]]; then
  rm -f "$DESKTOP_LINK"
fi
if [[ ! -e "$DESKTOP_LINK" ]]; then
  ln -s "$APP_DEST" "$DESKTOP_LINK"
  echo "Added U1 Ai.app shortcut on your Desktop (pointing to /Applications/U1 Ai.app)."
else
  echo "Note: $DESKTOP_LINK already exists and was left untouched."
fi

echo ""
echo "U1 AI is installed as a standalone Mac application!"
echo "  App:     $APP_DEST"
echo "  Desktop: $DESKTOP_LINK"
echo "Launching U1 Ai.app..."
open "$APP_DEST"
