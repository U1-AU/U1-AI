#!/usr/bin/env bash
set -euo pipefail

# Double-clickable installer for U1 AI on a Mac.
# Downloads the newest app from GitHub Releases, verifies it, installs it into /Applications,
# lets it open without the Open Anyway step, and puts a launcher on the Desktop.
# To build from source instead, run scripts/install-on-mac-desktop.sh.

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
INSTALLER="$SCRIPT_DIR/scripts/install-release-app.sh"

echo "========================================="
echo "  U1 AI — Mac App Installer"
echo "========================================="
echo ""

if [[ -f "$INSTALLER" ]]; then
  exec bash "$INSTALLER"
else
  echo "Fetching the installer from GitHub (U1-AU/U1-AI main)..."
  TMP_SCRIPT="$(mktemp)"
  trap 'rm -f "$TMP_SCRIPT"' EXIT
  curl -fsSL "https://raw.githubusercontent.com/U1-AU/U1-AI/main/scripts/install-release-app.sh" -o "$TMP_SCRIPT"
  bash "$TMP_SCRIPT"
fi
