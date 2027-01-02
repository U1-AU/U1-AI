#!/usr/bin/env bash
# ubuntu-latest no longer supplies sdkmanager. Install only the pinned SDK
# packages required to compile/lint this native target, in runner temp.
set -euo pipefail
sdk="${1:?SDK destination required}"
mkdir -p "$sdk/platforms" "$sdk/build-tools"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location --retry 3 \
  -o "$tmp/platform.zip" https://dl.google.com/android/repository/platform-35_r02.zip
curl --proto '=https' --tlsv1.2 --fail --silent --show-error --location --retry 3 \
  -o "$tmp/build-tools.zip" https://dl.google.com/android/repository/build-tools_r35_linux.zip
# Pinned SHA-256 values of the packages verified against Google's repository2-1.xml metadata.
(cd "$tmp" && sha256sum -c <<'SUMS'
0988cacad01b38a18a47bac14a0695f246bc76c1b06c0eeb8eb0dc825ab0c8e0  platform.zip
bd3a4966912eb8b30ed0d00b0cda6b6543b949d5ffe00bea54c04c81e1561d88  build-tools.zip
SUMS
)
unzip -q "$tmp/platform.zip" -d "$tmp/platform"
unzip -q "$tmp/build-tools.zip" -d "$tmp/build-tools"
mv "$tmp/platform/android-35" "$sdk/platforms/android-35"
mv "$tmp/build-tools/android-15" "$sdk/build-tools/35.0.0"
test -f "$sdk/platforms/android-35/android.jar"
test -x "$sdk/build-tools/35.0.0/apksigner"
if [[ -n "${GITHUB_ENV:-}" ]]; then
  printf 'ANDROID_HOME=%s\nANDROID_SDK_ROOT=%s\n' "$sdk" "$sdk" >> "$GITHUB_ENV"
fi
