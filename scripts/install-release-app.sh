#!/usr/bin/env bash
# Installs the newest U1 Ai.app from the GitHub release, with no developer tools needed.
# It picks the build for this Mac, checks its SHA-256 against the release, puts it in /Applications,
# verifies the staged app, keeps a previous copy for rollback,
# and puts a launcher for it on the Desktop.
set -euo pipefail

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "U1 Ai is a Mac app. Run this on a Mac." >&2
  exit 1
fi

REPO="U1-AU/U1-AI"
TAG="${U1_RELEASE_TAG:-}"
case "$(uname -m)" in
  arm64) ARCH=arm64 ;;
  x86_64) ARCH=x64 ;;
  *) echo "Unsupported Mac processor: $(uname -m)" >&2; exit 1 ;;
esac

APP_NAME="U1 Ai.app"
DEST_DIR="${U1_INSTALL_DIR:-/Applications}"
DEST="$DEST_DIR/$APP_NAME"
DESKTOP_LINK="$HOME/Desktop/U1 Ai"
if [[ -n "$TAG" ]]; then
  BASE="https://github.com/${REPO}/releases/download/${TAG}"
else
  # GitHub sends this to the files of the release marked Latest.
  BASE="https://github.com/${REPO}/releases/latest/download"
fi
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "Downloading U1 Ai for this Mac (${ARCH})..."
curl -fSL --retry 3 --progress-bar "$BASE/U1-Ai-macos-${ARCH}.zip" -o "$WORK/U1-Ai.zip"
curl -fsSL --retry 3 "$BASE/SHA256SUMS-${ARCH}.txt" -o "$WORK/SHA256SUMS.txt"

EXPECTED="$(awk -v f="U1-Ai-macos-${ARCH}.zip" '$2 == f || $2 == "*"f {print $1}' "$WORK/SHA256SUMS.txt")"
ACTUAL="$(shasum -a 256 "$WORK/U1-Ai.zip" | cut -d ' ' -f 1)"
if [[ -z "$EXPECTED" || "$EXPECTED" != "$ACTUAL" ]]; then
  echo "The download does not match the release checksum, so it was not installed." >&2
  exit 1
fi
echo "Checksum verified."

ditto -x -k "$WORK/U1-Ai.zip" "$WORK/unzipped"
[[ -d "$WORK/unzipped/$APP_NAME" ]] || { echo "The download did not contain $APP_NAME." >&2; exit 1; }

# Stage and verify on the destination volume. Only rename a known U1 bundle.
install_cmd() {
  if [[ -w "$DEST_DIR" ]]; then "$@"; else sudo "$@"; fi
}
if [[ -L "$DEST" ]] || { [[ -e "$DEST" ]] && [[ "$(plutil -extract CFBundleIdentifier raw "$DEST/Contents/Info.plist" 2>/dev/null)" != local.aether.studio ]]; }; then
  echo "Another item already uses $DEST. Nothing was replaced." >&2
  exit 1
fi
STAGE="$(install_cmd mktemp -d "$DEST_DIR/.U1-install.XXXXXXXX")"
NEW="$STAGE/$APP_NAME"
OLD="$STAGE/Previous.app"
restore() {
  local status=$?
  trap - EXIT
  if install_cmd test -d "$OLD" && [[ ! -e "$DEST" && ! -L "$DEST" ]]; then
    install_cmd mv "$OLD" "$DEST" || echo "Previous copy retained at $OLD" >&2
  fi
  if ! install_cmd test -e "$OLD"; then
    install_cmd rm -rf "$STAGE"
  fi
  rm -rf "$WORK"
  exit "$status"
}
trap restore EXIT
install_cmd ditto "$WORK/unzipped/$APP_NAME" "$NEW"
install_cmd test ! -L "$NEW"
[[ "$(install_cmd plutil -extract CFBundleIdentifier raw "$NEW/Contents/Info.plist")" == local.aether.studio ]]
install_cmd codesign --verify --deep --strict "$NEW"
if [[ -d "$DEST" ]]; then
  if pgrep -f "$DEST/Contents/MacOS/" >/dev/null; then
    echo "Quit U1 Ai, then run this installer again. Your current app is unchanged." >&2
    exit 1
  fi
  install_cmd mv "$DEST" "$OLD"
fi
install_cmd mv "$NEW" "$DEST"
if install_cmd test -d "$OLD"; then
  BACKUP="$DEST_DIR/U1 Ai previous ${STAGE##*.}.app"
  if [[ -e "$BACKUP" || -L "$BACKUP" ]] || ! install_cmd mv "$OLD" "$BACKUP"; then
    echo "Previous copy retained at $OLD"
  else
    echo "For rollback, quit U1 Ai and restore $BACKUP as $DEST."
  fi
fi

# Never remove a real Desktop item (or a shortcut to someone else's app).
# The launcher is optional; installation has already succeeded.
if [[ -L "$DESKTOP_LINK" ]]; then
  if [[ "$(readlink "$DESKTOP_LINK")" == "$DEST" ]]; then
    echo "Desktop launcher already points to U1 Ai."
  else
    echo "Desktop launcher already exists and was left unchanged: $DESKTOP_LINK"
  fi
elif [[ -e "$DESKTOP_LINK" ]]; then
  echo "Desktop item already exists and was left unchanged: $DESKTOP_LINK"
else
  ln -s "$DEST" "$DESKTOP_LINK"
fi

echo "Installed $DEST."
open "$DEST"
