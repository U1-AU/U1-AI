#!/usr/bin/env bash
set -euo pipefail

# Double-clickable macOS installer for U1 AI.
# Installs U1 Ai.app into /Applications and places only the app icon on Desktop.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
INSTALLER="$SCRIPT_DIR/scripts/install-on-mac-desktop.sh"

echo "========================================="
echo "  U1 AI — Standalone Mac App Installer"
echo "========================================="
echo ""

if [[ -x "$INSTALLER" ]]; then
  exec bash "$INSTALLER"
else
  echo "Fetching installer from GitHub (U1-AU/U1-AI main)..."
  TMP_SCRIPT="$(mktemp)"
  trap 'rm -f "$TMP_SCRIPT"' EXIT
  curl -fsSL "https://raw.githubusercontent.com/U1-AU/U1-AI/main/scripts/install-on-mac-desktop.sh" -o "$TMP_SCRIPT"
  exec bash "$TMP_SCRIPT"
fi
