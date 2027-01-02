#!/usr/bin/env bash
set -euo pipefail
request=.github/rolling-platform-assets.json
repo="$GITHUB_REPOSITORY"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
field() { jq -er "$1" "$request"; }
mac_run="$(field '.mac.run')"; mac_sha="$(field '.mac.commit')"
win_run="$(field '.windows.run')"; win_sha="$(field '.windows.commit')"
android_run="$(field '.android.run')"; android_sha="$(field '.android.commit')"
for id in "$mac_run" "$win_run" "$android_run"; do [[ "$id" =~ ^[0-9]+$ ]] || exit 1; done
for sha in "$mac_sha" "$win_sha" "$android_sha"; do
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || exit 1
  git merge-base --is-ancestor "$sha" "$GITHUB_SHA"
done
# The tested Windows source must match Mac release runtime; Android phone source
# must match the Mac desktop phone protocol. Source-only release markers excluded.
git diff --quiet "$win_sha" "$mac_sha" -- src server shared electron public scripts package.json package-lock.json ':(exclude)scripts/check-ui-layout.mjs'
git diff --quiet "$android_sha" "$mac_sha" -- mobile/android server/phone.ts shared/phone.ts src/components/PhoneSettings.tsx
verify_run() {
  local run="$1" sha="$2" name="$3"
  gh run view "$run" --repo "$repo" --json event,headBranch,headSha,status,conclusion,workflowName |
    jq -e --arg sha "$sha" --arg name "$name" '.event=="push" and .headBranch=="main" and .headSha==$sha and .workflowName==$name and .status=="completed" and .conclusion=="success"' >/dev/null
}
# Never attach platform files if the identified rolling Mac publish failed.
gh run watch "$mac_run" --repo "$repo" --interval 15 --exit-status
verify_run "$mac_run" "$mac_sha" "Package Standalone Mac App"
verify_run "$win_run" "$win_sha" "Windows native package and smoke"
verify_run "$android_run" "$android_sha" "Android native companion"
gh release view latest --repo "$repo" --json body,isDraft,assets > "$tmp/release.json"
jq -e --arg sha "$mac_sha" '.isDraft==false and (.body|contains("Built from commit `"+$sha+"`.")) and ([.assets[].name]|index("U1-Ai-macos-x64.dmg")!=null) and ([.assets[].name]|index("U1-Ai-macos-arm64.dmg")!=null)' "$tmp/release.json" >/dev/null
mkdir "$tmp/windows" "$tmp/android"
gh run download "$win_run" --repo "$repo" --name U1-AI-windows-x64-ci --dir "$tmp/windows"
gh run download "$android_run" --repo "$repo" --name U1-AI-Android-companion-ci --dir "$tmp/android"
verify_file() {
  local file="$1" manifest="$2" expected actual
  [[ -f "$file" && ! -L "$file" && -f "$manifest" && ! -L "$manifest" ]] || exit 1
  expected="$(awk 'NR==1 {print tolower($1)}' "$manifest")"
  [[ "$expected" =~ ^[0-9a-f]{64}$ ]] || exit 1
  actual="$(sha256sum "$file" | awk '{print $1}')"
  [[ "$expected" == "$actual" ]] || exit 1
  # Normalize checksum file to a safe portable basename.
  printf '%s  %s\n' "$actual" "$(basename "$file")" > "$manifest"
}
win="$tmp/windows/U1-AI-windows-x64.zip"
apk="$tmp/android/U1-AI-Android-companion-debug.apk"
verify_file "$win" "$win.sha256"
verify_file "$apk" "$apk.sha256"
# Use only the two allowlisted packages and their checksums. Never expose raw CI logs.
gh release upload latest --repo "$repo" --clobber "$win" "$win.sha256" "$apk" "$apk.sha256"
jq -r '.body' "$tmp/release.json" > "$tmp/notes.md"
# Idempotent notes refresh if the workflow is retried.
sed -i '/^<!-- rolling-platform-assets -->$/,$d' "$tmp/notes.md"
cat >> "$tmp/notes.md" <<EOF

<!-- rolling-platform-assets -->
### Additional verified development downloads
- Windows x64: `U1-AI-windows-x64.zip` (unsigned portable app; native startup smoke passed; source `$win_sha`).
- Android: `U1-AI-Android-companion-debug.apk` (debug-signed native companion, needs matching desktop and same Wi-Fi; physical pairing not verified; source `$android_sha`).
- Both include SHA-256 checksum files. iPhone simulator work is not an installable IPA.
EOF
gh release edit latest --repo "$repo" --notes-file "$tmp/notes.md"
echo "Windows and Android files attached to the existing rolling release."
