# U1 AI — Phase 0, 1, 2 & 3 Changelog & Verified Evidence Log

## 2026-12-29 — Mega Swarm Wave 2: Mission Control UI, Notifications, Intelligence, Platform Ops & Workspace Ops

- **Branch:** `swarm/wave-2-mission-control-ui` (from `main` @ `fab04c5`)
- **Mission Control UI (`U1-0257`, `U1-0641`):** Added `src/lib/missionApi.ts` and `src/components/MissionControlPanel.tsx` wired into `Sidebar.tsx`, `ChatHeader.tsx`, `Page.tsx`, and `DockPanels.tsx` (Overview & Safety, Privacy Lens & Cortex, Evidence Lab, Simulation Risk Lab; keyboard accessible, dark/light theme tokens, zero fabricated metrics).
- **Notifications, Quiet Hours & Sound/A11y (`U1-0038`, `U1-0039`, `U1-0040`, `U1-0327`, `U1-0642`):** Added `src/lib/notificationPrefs.ts`, updated `src/lib/notify.ts` and `src/lib/sounds.ts`, verified by `tests/notifications.test.ts` (11/11 PASS).
- **Intelligence Suite (`U1-0009`, `U1-0012`, `U1-0015`, `U1-0022`, `U1-0024`, `U1-0215`, `U1-0216`, `U1-0302`–`U1-0310`, `U1-0599`–`U1-0603`):** Added `server/modelVerification.ts`, `server/contextCache.ts`, `server/structuredOutput.ts`, `server/routes/intelligence.ts`, and `tests/intelligence.test.ts` (10/10 PASS).
- **Platform Ops (`U1-0161`, `U1-0163`, `U1-0164`, `U1-0229`, `U1-0230`, `U1-0442`, `U1-0443`, `U1-0586`, `U1-0621`–`U1-0623`, `U1-0631`–`U1-0636`):** Added `server/platformOps.ts`, `server/routes/ops.ts`, and `tests/platformOps.test.ts` (10/10 PASS).
- **Workspace Ops Suite (`U1-0081`, `U1-0084`, `U1-0085`, `U1-0095`, `U1-0099`, `U1-0101`, `U1-0258`, `U1-0267`, `U1-0268`, `U1-0372`–`U1-0381`, `U1-0400`–`U1-0409`, `U1-0553`, `U1-0557`–`U1-0564`, `U1-0572`–`U1-0575`, `U1-0578`):** Added `server/tradingLab.ts`, `server/knowledgeGraph.ts`, `server/workflowEngine.ts`, `server/personalOps.ts`, `server/routes/workspaceOps.ts`, and `tests/workspaceOps.test.ts` (12/12 PASS).
- **Integration:** Mounted `intelligenceRoutes`, `opsRoutes`, and `workspaceOpsRoutes` behind `guardDoor` in `server/index.ts`.

## 2026-12-29 — Mega Swarm Wave 1: Core Engines

- **Branch:** `swarm/wave-1-core-engines` (from `main` @ `d32159a`)
- **Storage Encryption (`U1-0639`, `U1-0113`, `U1-0114`, `U1-0133`):** Added `server/encryptedStorage.ts` (AES-256-GCM envelope encryption with AAD row binding, scrypt recovery-key wrapping, atomic SHA-256 migration & rollback, non-destructive locked-key guards) and `tests/encryptedStorage.test.ts` (9/9 PASS).
- **Intelligence Router (`U1-0008`, `U1-0010`, `U1-0018`, `U1-0021`, `U1-0025`, `U1-0026`, `U1-0028`, `U1-0598`, `U1-0605`, `U1-0606`, `U1-0628`):** Added `shared/intelligenceRouter.ts`, `server/routes/router.ts`, and `tests/intelligenceRouter.test.ts` (8/8 PASS).
- **Durable Collective Task DAG (`U1-0027`, `U1-0227`, `U1-0228`, `U1-0607`–`U1-0616`, `U1-0618`–`U1-0620`, `U1-0624`–`U1-0625`):** Added `server/taskGraph.ts`, `server/routes/collective.ts`, and `tests/taskGraph.test.ts` (10/10 PASS).
- **Code Index & Evidence Passport (`U1-0050`–`U1-0053`, `U1-0056`, `U1-0185`–`U1-0189`, `U1-0604`, `U1-0627`, `U1-0629`):** Added `server/codeIndex.ts`, `server/evidencePassport.ts`, `server/routes/evidence.ts`, `tests/codeIndex.test.ts`, and `tests/evidencePassport.test.ts` (8/8 PASS).
- **Trust Centre, Privacy Lens & Cortex (`U1-0013`, `U1-0014`, `U1-0094`, `U1-0098`, `U1-0121`, `U1-0135`, `U1-0141`–`U1-0151`, `U1-0156`–`U1-0160`, `U1-0588`, `U1-0617`):** Added `server/trustCenter.ts`, `server/cortex.ts`, `server/routes/trust.ts`, `tests/trustCenter.test.ts`, and `tests/cortex.test.ts` (11/11 PASS).
- **Integration:** Mounted `routerRoutes`, `collectiveRoutes`, `evidenceRoutes`, and `trustRoutes` behind `guardDoor` in `server/index.ts`.
- **Verification:** `npm run typecheck` PASS, `npm run build` PASS, `npm test` **265/265 PASS**, `npm audit` **0 vulnerabilities**.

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
