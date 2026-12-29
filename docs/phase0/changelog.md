# U1 AI — Phase 0 & Phase 1 Changelog & Verified Evidence Log

## 2026-12-29 — Phase 1 Slice 1: Security Hardening & Green Linux CI

- **Branch:** `phase1/security-and-linux-ci` (from `main` @ `44653d7`)
- **Supply Chain (`SEC-03` / `U1-0129`):** Added `image-size: ^2.4.0` override in `package.json` and updated `package-lock.json` — `npm audit` now reports **0 vulnerabilities** (`tests/saveAs.test.ts` 5/5 PASS).
- **Updater PATH (`SEC-08` / `U1-0168`):** Passed `U1_NODE_BIN` from `server/upkeep.ts` and validated it as an absolute directory containing executable `npm` in `apply-update.sh` (`tests/upkeep.test.ts` 5/5 PASS on Linux/nvm).
- **SSRF & CSP (`SEC-05`, `SEC-07` / `U1-0105`, `U1-0132`):** Added `assertSafeMcpUrl()` DNS-rebinding protection in `server/security.ts` wired into `server/connectors.ts`, and tightened `Content-Security-Policy` with `frame-ancestors 'none'` and `form-action 'self'` while preserving Canvas `srcDoc` compatibility.
- **Fail-Closed Plugin Hooks (`U1-0107`):** `PATCH /api/plugins/:id` now rejects `hooksOn: true` with HTTP `400` when `!sandboxAvailable()`; verified on both macOS-sandboxed and non-sandboxed branches in `tests/plugins.test.ts`.
- **Ledger Updated:** `docs/phase0/traceability-ledger.json` & `.tsv` updated (`34` implemented, `49` partial, `563` missing).

## 2026-12-29 — Phase 0 Baseline & Environment Setup

### Commits & Pull Requests
- **Baseline `main` HEAD:** [`6e0fd61`](https://github.com/U1-AU/U1-AI/commit/6e0fd61) — Merge pull request [#3](https://github.com/U1-AU/U1-AI/pull/3) (`U1 AI 4.0: foundation stability and security repairs`).
- **Environment Setup PR:** [#12](https://github.com/U1-AU/U1-AI/pull/12) (`chore/agent-environment-setup`, commit `c0be5a6`) — Added repo-scoped `.agents/environment.json` for idempotent Linux `zsh` + `npm ci` installation and auto-started `npm run dev:all` live dev server.
- **Phase 0 Audit & Ledger Branch:** `phase0/audit-baseline-ledger` — Added:
  - `docs/phase0/baseline-audit.md` (repository, PR, CI, LOC, dependency, and capability matrix audit)
  - `docs/phase0/architecture-and-threat-model.md` (system data flow, ADRs, 9 concrete security findings)
  - `docs/phase0/roadmap-and-release-gates.md` (Phase 0–4 roadmap, release gates, migration/rollback, benchmark methodology)
  - `docs/phase0/traceability-ledger.json` & `docs/phase0/traceability-ledger.tsv` (machine-readable ledger covering all 646 requirement IDs `U1-0001`–`U1-0646`)
  - `tests/ledger.test.ts` (automated integrity verification ensuring all 646 IDs remain unique, contiguous, and schema-valid)

### Pre-Existing Open Draft PRs Observed on GitHub
- [#1](https://github.com/U1-AU/U1-AI/pull/1) (`codex/evidence-driven-agent`) & [#2](https://github.com/U1-AU/U1-AI/pull/2) (`codex/production-foundations`) — Evidence Passport v1, Cortex, Fusion router, Mission Control.
- [#4](https://github.com/U1-AU/U1-AI/pull/4) (`codex/core-beta-data-safety`) — Core beta chat protection & task recovery.
- [#5](https://github.com/U1-AU/U1-AI/pull/5) → [#11](https://github.com/U1-AU/U1-AI/pull/11) (`codex/master-baseline-20261229` → `codex/unified-identity-20261229`) — Stacked draft PRs covering baseline ledger (`docs/engineering/`), credential preservation, encrypted backup defaults, sanitised release logging, desktop capture consent, authenticated readiness startup, and unified identity.

### Verified Checks (Linux x64, Node v22.23.5)
- `npm ci`: PASS (365 packages)
- `npm run typecheck`: PASS
- `npm run build`: PASS
- `npm test`: 188/191 PASS (3 Linux/nvm-specific baseline failures documented in `docs/phase0/baseline-audit.md`)
- `npm audit`: 1 high-severity transitive advisory (`image-size@1.2.1` via `pptxgenjs@4.0.0`)
- Live dev preview (`npm run dev:all` @ `http://127.0.0.1:5173`): PASS (HTTP 200, UI rendered cleanly, zero console errors)
- PLANET U1 local Discord script (`/Users/u1/Documents/Antigravity/discord-server/log-update.mjs`): Not present on Linux cloud VM (recorded non-blocking per `AGENTS.md` / `U1-0645`; GitHub Action `Sync Updates to Discord` active on remote).
