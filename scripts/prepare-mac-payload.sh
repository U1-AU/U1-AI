#!/usr/bin/env bash
# Copies the built app (after npm run build) into a payload folder for the Mac app, without dev packages.
# Usage: scripts/prepare-mac-payload.sh <payload-dir>
set -euo pipefail
SHARED_DIR="$1"
SOURCE_COMMIT="$(git rev-parse --verify HEAD)"
rm -rf "$SHARED_DIR"
mkdir -p "$SHARED_DIR"
cp -R electron u1.mjs dist dist-server package.json package-lock.json node_modules "$SHARED_DIR/"
(cd "$SHARED_DIR" && npm prune --omit=dev --ignore-scripts --no-audit --no-fund --offline)
node - "$SHARED_DIR" "$SOURCE_COMMIT" <<'NODE'
const fs = require('node:fs');
const path = require('node:path');
const [appFiles, sourceCommit] = process.argv.slice(2);
const pkg = JSON.parse(fs.readFileSync(path.join(appFiles, 'package.json'), 'utf8'));
pkg.name = 'u1-ai';
pkg.productName = 'U1 Ai';
pkg.main = 'electron/main.cjs';
fs.writeFileSync(path.join(appFiles, 'package.json'), JSON.stringify(pkg, null, 2));
fs.writeFileSync(
  path.join(appFiles, 'build-stamp.json'),
  JSON.stringify({ buildId: String(Date.now()), updatedAt: new Date().toISOString(), kind: 'electron-release', sourceCommit, sourceDirty: false }, null, 2),
);
NODE
