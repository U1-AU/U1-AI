#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST="/Applications/U1 Ai.app"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
APP_PATH="$TMP_DIR/Electron.app"
APP_FILES="$APP_PATH/Contents/Resources/app"
DATA_DIR="$HOME/Library/Application Support/Aether/data"
ELECTRON_VER="v45.8.2"
# Ask the hardware, because uname reports x86_64 in a Terminal that runs under Rosetta.
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then
  ARCH="arm64"
  ELECTRON_SHA="4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e"
else
  ARCH="x64"
  ELECTRON_SHA="5f24b6b10fdc4c40ca1ff4927cc4f7f29a3743f63230a4970d10c282f5b8ab2f"
fi
VERSION="$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$PROJECT_DIR/package.json")"
CACHE_ZIP="$HOME/Library/Caches/AetherBuild/electron-${ELECTRON_VER}-darwin-${ARCH}.zip"

WATCH="$HOME/Library/LaunchAgents/local.aether.autoupdate.plist"
if [[ -f "$WATCH" ]]; then
  echo "This Mac still runs the old auto-update watcher. It copies files into U1 AI without testing them,"
  echo "so it would overwrite the new version. Updates in Settings replaced it."
  read -r -p "Remove the watcher? A copy goes into the backup. [y/N] " REPLY || REPLY=""
  if [[ ! "$REPLY" =~ ^[Yy] ]]; then
    echo "Nothing was installed or changed. To go on, run ./install-app.sh in Terminal and answer y."
    exit 1
  fi
fi

cd "$PROJECT_DIR"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "1/6 Building latest U1 Ai frontend & backend..."
npm run build

echo "Generating fresh U1 Ai AppIcon.icns..."
# Not into the project: a changed file there would stop the next update.
python3 "$PROJECT_DIR/build-icon.py" "$TMP_DIR/AppIcon.icns"

if [ ! -f "$CACHE_ZIP" ]; then
  echo "2/6 Downloading Electron $ELECTRON_VER (darwin-$ARCH)..."
  mkdir -p "$(dirname "$CACHE_ZIP")"
  curl -fSL --retry 3 "https://github.com/electron/electron/releases/download/${ELECTRON_VER}/electron-${ELECTRON_VER}-darwin-${ARCH}.zip" -o "$CACHE_ZIP.part"
  mv "$CACHE_ZIP.part" "$CACHE_ZIP"
else
  echo "2/6 Using cached Electron $ELECTRON_VER runtime..."
fi

if [ "$(shasum -a 256 "$CACHE_ZIP" | cut -d ' ' -f 1)" != "$ELECTRON_SHA" ]; then
  rm -f "$CACHE_ZIP"
  echo "The Electron download does not match its published checksum, so it was removed. Run this script again."
  exit 1
fi

echo "3/6 Staging standalone U1 AI..."
unzip -q "$CACHE_ZIP" -d "$TMP_DIR"
test "$(cat "$TMP_DIR/version")" = "${ELECTRON_VER#v}"
echo "4/6 Bundling production files..."

# Apply custom icon & remove default Electron app archive
cp "$TMP_DIR/AppIcon.icns" "$APP_PATH/Contents/Resources/AppIcon.icns"
rm -f "$APP_PATH/Contents/Resources/electron.icns" "$APP_PATH/Contents/Resources/default_app.asar"
printf '%s\n' "$PROJECT_DIR" > "$APP_PATH/Contents/Resources/source-path.txt"

# Bundle app code + dependencies inside Resources/app
mkdir -p "$APP_FILES"
cp -R "$PROJECT_DIR/electron" "$APP_FILES/electron"
cp "$PROJECT_DIR/u1.mjs" "$APP_FILES/u1.mjs"
cp -R "$PROJECT_DIR/dist" "$APP_FILES/dist"
cp -R "$PROJECT_DIR/dist-server" "$APP_FILES/dist-server"
# Only what the app needs while it runs. The tools that build it stay out.
cp "$PROJECT_DIR/package.json" "$PROJECT_DIR/package-lock.json" "$APP_FILES/"
cp -R "$PROJECT_DIR/node_modules" "$APP_FILES/node_modules"
(cd "$APP_FILES" && npm prune --omit=dev --ignore-scripts --no-audit --no-fund --offline)

# Write packaged package.json with Electron entrypoint
node -e "
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('$PROJECT_DIR/package.json', 'utf8'));
pkg.name = 'u1-ai';
pkg.productName = 'U1 Ai';
pkg.main = 'electron/main.cjs';
fs.writeFileSync('$APP_FILES/package.json', JSON.stringify(pkg, null, 2));
const stamp = { buildId: String(Date.now()), updatedAt: new Date().toISOString(), kind: 'electron-install' };
fs.writeFileSync('$APP_FILES/build-stamp.json', JSON.stringify(stamp, null, 2));
"

# Update Info.plist branding & macOS microphone permission string
/usr/libexec/PlistBuddy -c "Set :CFBundleDisplayName 'U1 Ai'" "$APP_PATH/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :CFBundleDisplayName string 'U1 Ai'" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleName 'U1 Ai'" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier local.aether.studio" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleIconFile AppIcon" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $VERSION" "$APP_PATH/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :NSMicrophoneUsageDescription 'U1 Ai uses the microphone for local voice chat dictation.'" "$APP_PATH/Contents/Info.plist" 2>/dev/null \
  || /usr/libexec/PlistBuddy -c "Add :NSMicrophoneUsageDescription string 'U1 Ai uses the microphone for local voice chat dictation.'" "$APP_PATH/Contents/Info.plist"

echo "5/6 Ad-hoc signing $APP_PATH..."
codesign --force --deep --sign - "$APP_PATH"

codesign --verify --deep --strict "$APP_PATH"
echo "6/6 Installing U1 AI..."
mkdir -p "$DATA_DIR" "$HOME/Library/Application Support/Aether/Backups"
BACKUP="$(mktemp -d "$HOME/Library/Application Support/Aether/Backups/$(date +%Y%m%d-%H%M%S)-XXXXXX")"
echo "Backup: $BACKUP"
DOMAIN="gui/$(id -u)"
if [[ -d "$DEST" ]]; then
  pkill -TERM -f '^/Applications/U1 Ai[.]app/Contents/MacOS/Electron$' || true
  for n in {1..30}; do
    if ! pgrep -f '^/Applications/U1 Ai[.]app/Contents/MacOS/Electron$' >/dev/null; then break; fi
    sleep 0.25
  done
  if pgrep -f '^/Applications/U1 Ai[.]app/Contents/MacOS/Electron$' >/dev/null; then
    echo "U1 Ai is still running. Installation cancelled."
    exit 1
  fi
  BACKEND_PATTERN='^/Applications/U1 Ai[.]app/Contents/MacOS/Electron /Applications/U1 Ai[.]app/Contents/Resources/app/dist-server/server/index.js$'
  pkill -TERM -f "$BACKEND_PATTERN" || true
  for n in {1..30}; do
    if ! pgrep -f "$BACKEND_PATTERN" >/dev/null; then break; fi
    sleep 0.25
  done
  if pgrep -f "$BACKEND_PATTERN" >/dev/null; then
    echo "U1 AI is still writing data. Installation cancelled."
    exit 1
  fi
fi

# Verify the profile copy before replacing the app. It is also needed when installing
# over a data folder left behind by a previously removed app.
ditto "$DATA_DIR" "$BACKUP/data"
diff -qr "$DATA_DIR" "$BACKUP/data"
if [[ -d "$DEST" ]]; then
  mv "$DEST" "$BACKUP/U1 Ai.previous"
fi
if ! mv "$APP_PATH" "$DEST"; then
  if [[ -d "$BACKUP/U1 Ai.previous" ]]; then mv "$BACKUP/U1 Ai.previous" "$DEST"; fi
  exit 1
fi
if [[ -f "$WATCH" ]]; then
  launchctl bootout "$DOMAIN/local.aether.autoupdate" 2>/dev/null || true
  mv "$WATCH" "$BACKUP/local.aether.autoupdate.plist"
  echo "Removed the old auto-update watcher. A copy is in the backup."
fi
touch "$DEST"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" 2>/dev/null || true
echo "Installed $DEST"
du -sh "$DEST"
