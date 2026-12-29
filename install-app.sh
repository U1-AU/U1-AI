#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")" && pwd -P)"
DEST="/Applications/U1 Ai.app"
STAGE=0
EXPLICIT_DEST=0
ELECTRON_ZIP=""

usage() {
  cat <<'USAGE'
Usage: ./install-app.sh [--dest '/absolute/path/U1 Ai.app'] [--stage] [--electron-zip /path/to/electron.zip]
  --dest          Install to a specific existing parent directory (default /Applications).
  --stage         Build a new, standalone app without replacing an existing app,
                  accessing user data, changing a watcher, or registering with macOS.
                  Requires --dest and does not launch the app.
  --electron-zip  Use a locally supplied Electron runtime instead of downloading it.
                  The same pinned SHA-256 verification applies.
For replacement installations, stop U1 AI and its work first.
USAGE
}
fail() { echo "Error: $*" >&2; exit 1; }
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dest) [[ $# -ge 2 ]] || fail "--dest requires a path"; DEST="$2"; EXPLICIT_DEST=1; shift 2 ;;
    --stage) STAGE=1; shift ;;
    --electron-zip) [[ $# -ge 2 ]] || fail "--electron-zip requires a file"; ELECTRON_ZIP="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) fail "Unknown argument: $1" ;;
  esac
done
[[ "$STAGE" -eq 0 || "$EXPLICIT_DEST" -eq 1 ]] || fail "--stage requires --dest"

# A destination must be a normal, absolute bundle path. Refuse symlinks in its
# parent chain and refusal is repeated before swapping in the signed bundle.
validate_destination() {
  python3 - "$DEST" <<'PYDEST'
from pathlib import Path
import sys
p = Path(sys.argv[1])
if not p.is_absolute() or '..' in p.parts or p.name != 'U1 Ai.app':
    sys.exit('Destination must be an absolute U1 Ai.app bundle path without ..')
if any(x.is_symlink() for x in [p, *p.parents]):
    sys.exit('Destination and its parent directories must not be symlinks')
if not p.parent.is_dir():
    sys.exit('Destination parent must already exist')
if p.exists() and not p.is_dir():
    sys.exit('Destination is not an app directory')
PYDEST
}
validate_destination
if [[ "$STAGE" -eq 1 && -e "$DEST" ]]; then fail "Stage destination already exists"; fi
validate_existing_bundle() {
  if [[ -e "$DEST" ]]; then
    [[ ! -L "$DEST/Contents" && ! -L "$DEST/Contents/Info.plist" ]] || fail "Existing app metadata is a symlink"
    [[ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$DEST/Contents/Info.plist" 2>/dev/null || true)" == local.aether.studio ]] || fail "Existing destination is not a U1 AI bundle; refusing to replace it"
  fi
}
validate_existing_bundle
[[ "$(uname -s)" == Darwin ]] || fail "U1 AI desktop packaging requires macOS"
[[ -w "$(dirname "$DEST")" ]] || fail "Destination parent is not writable"

DATA_DIR="$HOME/Library/Application Support/Aether/data"
WATCH="$HOME/Library/LaunchAgents/local.aether.autoupdate.plist"
if [[ "$STAGE" -eq 0 && -L "$WATCH" ]]; then fail "Legacy watcher is a symlink; review it manually"; fi
if [[ "$STAGE" -eq 0 && -f "$WATCH" ]]; then
  echo "This Mac still runs the old auto-update watcher. It copies files into U1 AI without testing them,"
  echo "so it would overwrite the new version. Updates in Settings replaced it."
  read -r -p "Remove the watcher? A copy goes into the backup. [y/N] " REPLY || REPLY=""
  if [[ ! "$REPLY" =~ ^[Yy] ]]; then fail "Nothing was installed or changed. Run the installer in Terminal and answer y to continue."; fi
fi

# Respect a caller-provided Node runtime (for example a workspace-local Node).
export PATH="$PATH:$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin"
command -v node >/dev/null || fail "Node is not on PATH"
command -v npm >/dev/null || fail "npm is not on PATH"
cd "$PROJECT_DIR"
SOURCE_COMMIT="$(git rev-parse --verify HEAD 2>/dev/null || true)"
SOURCE_DIRTY=0
if [[ -z "$SOURCE_COMMIT" || -n "$(GIT_OPTIONAL_LOCKS=0 git status --porcelain 2>/dev/null || echo unknown)" ]]; then SOURCE_DIRTY=1; fi

LOCK="$(dirname "$DEST")/.u1-ai-install.lock"
mkdir "$LOCK" 2>/dev/null || fail "Another installer is using this destination (or a stale lock exists: $LOCK)"
TMP_DIR=""
SWAP_DIR=""
CACHE_PART=""
cleanup() {
  [[ -z "$CACHE_PART" ]] || rm -f "$CACHE_PART"
  [[ -z "$TMP_DIR" ]] || rm -rf "$TMP_DIR"
  # Never delete the only prior app if a rollback failed.
  if [[ -n "$SWAP_DIR" && ! -e "$SWAP_DIR/previous.app" ]]; then rm -rf "$SWAP_DIR"; fi
  rmdir "$LOCK" 2>/dev/null || true
}
trap cleanup EXIT
TMP_DIR="$(mktemp -d)"
APP_PATH="$TMP_DIR/Electron.app"
APP_FILES="$APP_PATH/Contents/Resources/app"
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
# Staging never writes into the user's persistent Electron download cache.
CACHE_DIR="$HOME/Library/Caches/AetherBuild"
if [[ "$STAGE" -eq 1 ]]; then CACHE_DIR="$TMP_DIR"; fi
CACHE_ZIP="$CACHE_DIR/electron-${ELECTRON_VER}-darwin-${ARCH}.zip"
if [[ -n "$ELECTRON_ZIP" ]]; then CACHE_ZIP="$ELECTRON_ZIP"; fi

echo "1/6 Building latest U1 Ai frontend & backend..."
npm run build

echo "Generating fresh U1 Ai AppIcon.icns..."
# Not into the project: a changed file there would stop the next update.
python3 "$PROJECT_DIR/build-icon.py" "$TMP_DIR/AppIcon.icns"

verify_runtime() {
  [[ -f "$1" && ! -L "$1" ]] || fail "Electron runtime is not a regular file"
  [[ "$(shasum -a 256 "$1" | cut -d ' ' -f 1)" == "$ELECTRON_SHA" ]] || fail "Electron runtime checksum mismatch: $1 (no installation performed)"
}
if [[ -n "$ELECTRON_ZIP" ]]; then
  echo "2/6 Verifying supplied Electron $ELECTRON_VER runtime..."
  verify_runtime "$CACHE_ZIP"
elif [[ -e "$CACHE_ZIP" || -L "$CACHE_ZIP" ]]; then
  echo "2/6 Verifying cached Electron $ELECTRON_VER runtime..."
  verify_runtime "$CACHE_ZIP"
else
  echo "2/6 Downloading Electron $ELECTRON_VER (darwin-$ARCH)..."
  mkdir -p "$CACHE_DIR"
  CACHE_PART="$(mktemp "$CACHE_DIR/electron-part.XXXXXX")"
  curl -fSL --retry 3 "https://github.com/electron/electron/releases/download/${ELECTRON_VER}/electron-${ELECTRON_VER}-darwin-${ARCH}.zip" -o "$CACHE_PART"
  verify_runtime "$CACHE_PART"
  mv -n "$CACHE_PART" "$CACHE_ZIP"
  verify_runtime "$CACHE_ZIP"
fi

echo "3/6 Staging standalone U1 AI..."
unzip -q "$CACHE_ZIP" -d "$TMP_DIR"
test "$(cat "$TMP_DIR/version")" = "${ELECTRON_VER#v}"
echo "4/6 Bundling production files..."

# Apply custom icon & remove default Electron app archive
cp "$TMP_DIR/AppIcon.icns" "$APP_PATH/Contents/Resources/AppIcon.icns"
rm -f "$APP_PATH/Contents/Resources/electron.icns" "$APP_PATH/Contents/Resources/default_app.asar"
printf '%s\n' "$PROJECT_DIR" > "$APP_PATH/Contents/Resources/source-path.txt"
printf '%s\n' "$(dirname "$(command -v node)")" > "$APP_PATH/Contents/Resources/node-bin-path.txt"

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

# Record source provenance without ever claiming a dirty build exactly matches HEAD.
if [[ "$SOURCE_COMMIT" != "$(git rev-parse --verify HEAD 2>/dev/null || true)" ]]; then fail "Source HEAD changed during packaging"; fi
if [[ -n "$(GIT_OPTIONAL_LOCKS=0 git status --porcelain 2>/dev/null || echo unknown)" ]]; then SOURCE_DIRTY=1; fi
# Pass paths as arguments, not interpolated JavaScript (spaces and apostrophes are valid paths).
node - "$PROJECT_DIR" "$APP_FILES" "$SOURCE_COMMIT" "$SOURCE_DIRTY" <<'NODE'
const fs = require('fs');
const path = require('path');
const [source, appFiles, sourceCommit, sourceDirty] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
pkg.name = 'u1-ai';
pkg.productName = 'U1 Ai';
pkg.main = 'electron/main.cjs';
fs.writeFileSync(path.join(appFiles, 'package.json'), JSON.stringify(pkg, null, 2));
const stamp = { buildId: String(Date.now()), updatedAt: new Date().toISOString(), kind: 'electron-install', sourceCommit: sourceCommit || null, sourceDirty: sourceDirty !== '0' };
fs.writeFileSync(path.join(appFiles, 'build-stamp.json'), JSON.stringify(stamp, null, 2));
NODE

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
# renamex_np(RENAME_EXCL) atomically refuses an existing target, even if it
# appeared after our validation. Unlike mv, it cannot nest the app inside it.
place_bundle() {
  python3 - "$1" "$2" <<'PYPLACE'
import ctypes, os, sys
rename_exclusive = ctypes.CDLL(None, use_errno=True).renamex_np
rename_exclusive.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
rename_exclusive.restype = ctypes.c_int
if rename_exclusive(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), 0x00000004):
    err = ctypes.get_errno()
    raise OSError(err, os.strerror(err), sys.argv[2])
PYPLACE
}

echo "6/6 Placing U1 AI..."
validate_destination
validate_existing_bundle
SWAP_DIR="$(mktemp -d "$(dirname "$DEST")/.u1-ai-swap.XXXXXX")"
# Copy and verify on the destination volume *before* moving an existing app.
# The final rename is then a same-filesystem operation rather than a partial copy.
ditto "$APP_PATH" "$SWAP_DIR/U1 Ai.app"
codesign --verify --deep --strict "$SWAP_DIR/U1 Ai.app"

if [[ "$STAGE" -eq 1 ]]; then
  [[ ! -e "$DEST" && ! -L "$DEST" ]] || fail "Stage destination already exists"
  place_bundle "$SWAP_DIR/U1 Ai.app" "$DEST"
  echo "Staged $DEST (no user profile or watcher was accessed)"
  du -sh "$DEST"
  exit 0
fi

# A running app or backend may have active work or open database files. Never
# force-terminate it from an installer. The caller must first close U1 normally.
if [[ -d "$DEST" ]]; then
  PATTERN="$(python3 - "$DEST" <<'PYREGEX'
import re, sys
print('^' + re.escape(sys.argv[1] + '/Contents/MacOS/Electron').replace('\\ ', ' ') + '($| )')
PYREGEX
)"
  if pgrep -f "$PATTERN" > /dev/null; then fail "U1 AI or its backend is still running. Quit U1 AI normally and retry without losing work."; else
    CODE=$?
    [[ "$CODE" -eq 1 ]] || fail "Could not reliably check whether U1 AI is running"
  fi
fi

BACKUP=""
if [[ -e "$DEST" || -f "$WATCH" ]]; then
  mkdir -p "$HOME/Library/Application Support/Aether/Backups"
  BACKUP="$(mktemp -d "$HOME/Library/Application Support/Aether/Backups/$(date +%Y%m%d-%H%M%S)-XXXXXX")"
  chmod 700 "$BACKUP"
  echo "Backup: $BACKUP"
  if [[ -d "$DEST" ]]; then
    # Preserve the previous bundle and data. Never create, overwrite or remove
    # live profile files; this is a private, local recovery copy only.
    [[ ! -L "$DATA_DIR" ]] || fail "Data directory is a symlink; back it up manually"
    # Verify the profile copy before replacing the app.
    if [[ -d "$DATA_DIR" ]]; then ditto "$DATA_DIR" "$BACKUP/data"; diff -qr "$DATA_DIR" "$BACKUP/data" >/dev/null || fail "Profile backup did not match; nothing was replaced"; fi
    ditto "$DEST" "$BACKUP/U1 Ai.previous"
  fi
fi

# Retire only the exact legacy watcher the user consented to remove, keeping
# its backup. Refuse to proceed if launchctl cannot unload an active watcher.
if [[ -f "$WATCH" ]]; then
  DOMAIN="gui/$(id -u)"
  cp -p "$WATCH" "$BACKUP/local.aether.autoupdate.plist"
  if launchctl print "$DOMAIN/local.aether.autoupdate" >/dev/null 2>&1; then
    launchctl bootout "$DOMAIN/local.aether.autoupdate" || fail "Legacy watcher could not be stopped"
  fi
  rm "$WATCH"
  echo "Retired the old watcher; a copy remains in the private backup."
fi

validate_destination
validate_existing_bundle
if [[ -d "$DEST" ]]; then mv "$DEST" "$SWAP_DIR/previous.app"; fi
if [[ -e "$DEST" || -L "$DEST" ]] || ! place_bundle "$SWAP_DIR/U1 Ai.app" "$DEST"; then
  if [[ -d "$SWAP_DIR/previous.app" && ! -e "$DEST" && ! -L "$DEST" ]]; then
    place_bundle "$SWAP_DIR/previous.app" "$DEST" || echo "Restore the previous app from $SWAP_DIR/previous.app" >&2
  fi
  fail "Installation did not finish; the previous app is retained"
fi
if ! codesign --verify --deep --strict "$DEST"; then
  mv "$DEST" "$SWAP_DIR/failed.app"
  if [[ -d "$SWAP_DIR/previous.app" ]]; then place_bundle "$SWAP_DIR/previous.app" "$DEST"; fi
  fail "Installed bundle did not pass verification; previous app retained"
fi
# The prior bundle is already backed up outside the destination.
if [[ -d "$SWAP_DIR/previous.app" ]]; then rm -rf "$SWAP_DIR/previous.app"; fi
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$DEST" 2>/dev/null || true
echo "Installed $DEST"
du -sh "$DEST"
