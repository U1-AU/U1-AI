#!/usr/bin/env bash
set -Eeuo pipefail
trap 'echo "Attachment failed at script line $LINENO" >&2' ERR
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
  local kind="$1" run="$2" sha="$3" name="$4" workflow
  workflow="$(field ".$kind.workflow")"
  [[ "$workflow" =~ ^[0-9]+$ ]] || exit 1
  echo "Checking $kind run $run (workflow $workflow)."
  gh api "repos/$repo/actions/runs/$run" > "$tmp/$kind-run.json"
  jq '{id,name,workflow_id,event,head_branch,head_sha,status,conclusion}' "$tmp/$kind-run.json"
  jq -e --argjson run "$run" --argjson workflow "$workflow" --arg sha "$sha" --arg name "$name" \
    '.id==$run and .workflow_id==$workflow and .event=="push" and .head_branch=="main" and .head_sha==$sha and .name==$name and .status=="completed" and .conclusion=="success"' "$tmp/$kind-run.json" >/dev/null
}
verify_artifact() {
  local kind="$1" run="$2" sha="$3" name="$4" artifact digest
  artifact="$(field ".$kind.artifact")"; digest="$(field ".$kind.digest")"
  [[ "$artifact" =~ ^[0-9]+$ && "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
  echo "Checking $kind artifact $artifact."
  gh api "repos/$repo/actions/artifacts/$artifact" > "$tmp/$kind-artifact.json"
  jq '{id,name,expired,digest,workflow_run}' "$tmp/$kind-artifact.json"
  jq -e --argjson artifact "$artifact" --argjson run "$run" --arg sha "$sha" --arg name "$name" --arg digest "$digest" \
    '.id==$artifact and .name==$name and .expired==false and .digest==$digest and .workflow_run.id==$run and .workflow_run.head_sha==$sha' "$tmp/$kind-artifact.json" >/dev/null
}
# All identified source runs must be completed successes.
verify_run mac "$mac_run" "$mac_sha" "Package Standalone Mac App"
verify_run windows "$win_run" "$win_sha" "Windows native package and smoke"
verify_run android "$android_run" "$android_sha" "Android native companion"
verify_artifact windows "$win_run" "$win_sha" "U1-AI-windows-x64-ci"
verify_artifact android "$android_run" "$android_sha" "U1-AI-Android-companion-ci"
echo "Checking the existing rolling Mac release and source note."
gh api "repos/$repo/releases/tags/latest" > "$tmp/release.json"
jq '{tag_name,draft,assets:[.assets[].name]}' "$tmp/release.json"
jq -e --arg sha "$mac_sha" '.tag_name=="latest" and .draft==false and (.body|contains("Built from commit `"+$sha+"`.")) and ([.assets[].name]|index("U1-Ai-macos-x64.dmg")!=null) and ([.assets[].name]|index("U1-Ai-macos-arm64.dmg")!=null)' "$tmp/release.json" >/dev/null
mkdir "$tmp/windows" "$tmp/android"
echo "Downloading the named, verified run artifacts."
gh run download "$win_run" --repo "$repo" --name U1-AI-windows-x64-ci --dir "$tmp/windows"
gh run download "$android_run" --repo "$repo" --name U1-AI-Android-companion-ci --dir "$tmp/android"
find "$tmp/windows" "$tmp/android" -maxdepth 2 -type f -printf '%P\n'
verify_file() {
  local file="$1" manifest="$2" expected actual
  echo "Verifying checksum for $(basename "$file")."
  [[ -f "$file" && ! -L "$file" && -f "$manifest" && ! -L "$manifest" ]] || { echo "Expected flat artifact files unavailable" >&2; exit 1; }
  expected="$(awk 'NR==1 {print tolower($1)}' "$manifest" | sed 's/^\xef\xbb\xbf//')"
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
- Windows x64: \`U1-AI-windows-x64.zip\` (unsigned portable app; native startup smoke passed; source \`$win_sha\`).
- Android: \`U1-AI-Android-companion-debug.apk\` (debug-signed native companion, needs matching desktop and same Wi-Fi; physical pairing not verified; source \`$android_sha\`).
- Both include SHA-256 checksum files. iPhone simulator work is not an installable IPA.
EOF
gh release edit latest --repo "$repo" --notes-file "$tmp/notes.md"
echo "Windows and Android files attached to the existing rolling release."
