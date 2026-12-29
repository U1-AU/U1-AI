# Reproducible cross-platform verification (AUD-17)

## Single reproducible command

From a clean checkout on macOS or Linux (Node 22+):

```sh
npm ci
npm run verify
```

`npm run verify` executes:
1. `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.server.json --noEmit`)
2. `npm run build` (`vite build && tsc -p tsconfig.server.json`)
3. `npm test` (all `tests/*.test.ts` with isolated temporary `AETHER_DATA_DIR` / `HOME`)
4. `npm audit --audit-level=high` (supply-chain advisory gate)

## Verified cross-platform CI evidence

- **Tests workflow (`.github/workflows/tests.yml`, run `52466516991` on `main` @ `d9d1754`):**
  - `test (ubuntu-latest)`: **PASSED** (install, typecheck, build, full test suite)
  - `test (macos-15)`: **PASSED** (install, typecheck, build, full test suite + `node scripts/check-mac-control.mjs`)
- **Standalone macOS packaging workflow (`.github/workflows/mac-package.yml`, run `52466521266` on `main` @ `d9d1754`):**
  - Verifies pinned Electron `v45.8.2` SHA-256 digests (`arm64` and `x64`), builds production bundles, signs with `codesign --force --deep --sign -` + `codesign --verify --deep --strict`, and packages both `.dmg` and `.zip` + `SHA256SUMS-*.txt`.
  - `package-macos (arm64)`: **PASSED**, `package-macos (x64)`: **PASSED**, `publish-release`: **PASSED** — published `U1 AI Standalone Mac App (latest)` on GitHub Releases.
- **Local Linux x64 verification (Node v22.23.5):** `npm run typecheck` PASS, `npm run build` PASS, `npm test` 384/384 PASS prior to AUD-16..18, `npm audit` 0 vulnerabilities.

## Honest remaining native boundaries

- Ad-hoc code signing is not Apple Developer ID notarization; Gatekeeper still requires standard first-open approval on a user's Mac until notarization credentials are configured.
- Real interactive Electron GUI launch, microphone/camera permission dialogs, and hardware battery/thermal profiling on physical Apple Silicon / Intel Macs remain manual acceptance checks outside headless CI runners.
