#!/usr/bin/env bash
# Builds an unsigned "U1 Ai.app" for one architecture from Electron and a prepared app payload.
# Usage: scripts/assemble-mac-app.sh <arm64|x64> <payload-dir> <icon.icns> <out-dir> <version>
# Prints the path of the app. Used by the release workflow and by the Mac launch test in CI.
set -euo pipefail

ARCH="$1"; PAYLOAD="$2"; ICON="$3"; OUT="$4"; VERSION="$5"
ELECTRON_VER="v45.8.2"
case "$ARCH" in
  arm64) ELECTRON_SHA="4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e" ;;
  x64) ELECTRON_SHA="5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f" ;;
  *) echo "Unknown architecture: $ARCH" >&2; exit 1 ;;
esac

mkdir -p "$OUT"
ZIP_PATH="$OUT/electron-${ELECTRON_VER}-darwin-${ARCH}.zip"
curl -fsSL --retry 3 "https://github.com/electron/electron/releases/download/${ELECTRON_VER}/electron-${ELECTRON_VER}-darwin-${ARCH}.zip" -o "$ZIP_PATH"
ACTUAL_SHA="$(shasum -a 256 "$ZIP_PATH" | cut -d ' ' -f 1)"
if [[ "$ACTUAL_SHA" != "$ELECTRON_SHA" ]]; then
  echo "Electron SHA-256 mismatch for ${ARCH}: expected $ELECTRON_SHA, got $ACTUAL_SHA" >&2
  exit 1
fi

STAGE="$OUT/stage-${ARCH}"
APP_PATH="$STAGE/U1 Ai.app"
rm -rf "$STAGE"
mkdir -p "$STAGE"
unzip -q "$ZIP_PATH" -d "$STAGE"
rm -f "$ZIP_PATH"
mv "$STAGE/Electron.app" "$APP_PATH"
cp "$ICON" "$APP_PATH/Contents/Resources/AppIcon.icns"
rm -f "$APP_PATH/Contents/Resources/electron.icns" "$APP_PATH/Contents/Resources/default_app.asar"
cp -R "$PAYLOAD" "$APP_PATH/Contents/Resources/app"

PLIST="$APP_PATH/Contents/Info.plist"
set_plist() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PLIST"; }
set_plist CFBundleDisplayName "'U1 Ai'"
set_plist CFBundleName "'U1 Ai'"
set_plist CFBundleIdentifier local.aether.studio
set_plist CFBundleIconFile AppIcon
set_plist CFBundleShortVersionString "$VERSION"
set_plist CFBundleVersion "$VERSION"
set_plist NSMicrophoneUsageDescription "'U1 Ai uses the microphone for local voice chat dictation.'"

echo "$APP_PATH"
