# U1 AI — Phase 0, 1, 2 & 3 Changelog & Verified Evidence Log

## 2026-12-31 — Mega Swarm Wave 16: Dead Code Out, Real Encryption Tested, More P0 Tests

- **Removed code the app never loaded:** `server/encryptedStorage.ts` (1,194 lines) and `server/startupGuard.ts` (245 lines), with their tests. More than 100 ledger entries listed them as their implementation, including "Encryption" and "Key management", although saved chats are actually encrypted by `server/chatCipher.ts`. Those entries now point at the real code.
- **Encryption tests on the real path (U1-0113, U1-0114, U1-0133, U1-0639):** `tests/p0Wave14.test.ts` now checks `createChatCipher`: sealed rows hide the text, and tampering, another key, a swapped row or a missing Keychain key all fail.
- **Ledger audit:** now also reports any listed module that the app never loads (`server/ledgerAudit.ts`).
- **More P0 acceptance tests (`tests/p0Wave16.test.ts`):** command sandbox (U1-0123, U1-0124, U1-0125), incident containment that halts running work (U1-0140), security centre state (U1-0142), media privacy and biometric consent (U1-0136, U1-0137).

## 2026-12-31 — Mega Swarm Wave 15: Secret Filter for Cloud Models and a One-Step Mac Installer

- **Secret filter on (U1-0121, U1-0135):** every request to a model that runs online now passes through `server/cloudGuard.ts`, which replaces API keys, tokens, private keys, card numbers, webhook URLs and passwords in connection strings with `[REDACTED:...]` in messages and tool arguments. Models on this computer still see the text as written. Tests: `tests/cloudGuard.test.ts`.
- **Mac installer without a developer account:** `Install U1 AI.command` now runs `scripts/install-release-app.sh`, which downloads the newest release build for this Mac, checks it against the release SHA-256, installs it into `/Applications`, clears the download quarantine so macOS opens it without the Open Anyway step, and puts a U1 Ai launcher on the Desktop. Building from source stays available in `scripts/install-on-mac-desktop.sh`. Tests: `tests/installer.test.ts`.

## 2026-12-31 — Mega Swarm Wave 14: P0 Acceptance Tests, Secret Files and a Mac Launch Check

- **P0 acceptance tests (`tests/p0Wave14.test.ts`):** independent tests now name U1-0113, U1-0114, U1-0115, U1-0116, U1-0117, U1-0122, U1-0127, U1-0129, U1-0130, U1-0133, U1-0138 and U1-0639. The ledger audit now counts 21 of 57 P0 requirements with a test of their own (Wave 13: 9).
- **File security (U1-0127):** `.npmrc`, `.netrc`, `.pgpass`, `.git-credentials`, `.htpasswd`, `.envrc`, `kubeconfig`, Terraform state and variable files, and every file inside `.ssh`, `.aws`, `.gnupg`, `.kube` or `.docker` folders are now treated as secrets (hidden from the agent, flagged before a commit). Paths with a null character are refused.
- **Prompt injection (U1-0122):** `markOutside` now neutralises spaced (`< /outside-text>`), HTML-entity, full-width and invisible-character spellings of its closing tag.
- **Dependencies (U1-0129):** `npm audit fix` moved `minimatch` to 11.0.31; `npm audit` reports 0 vulnerabilities.
- **Mac app launch check:** `scripts/prepare-mac-payload.sh`, `scripts/assemble-mac-app.sh` and `scripts/smoke-mac-app.sh` build the same `U1 Ai.app` as the release and open it on a Mac. The Tests workflow now does this on every pull request, and the release workflow refuses to publish an Intel build that does not start and serve its window.
- **README:** direct download links per Mac type, and the one-time "Open Anyway" step macOS asks for until releases are signed and notarized.

## 2026-12-30 — Mega Swarm Wave 13: Evidence Audit & P0 Safety Fixes

Wave 12 marked all 646 requirements implemented. Wave 13 checked that claim against the code and tests instead of the ledger, and fixed the P0 gaps it found.

- **Ledger audit (U1-0646, U1-0193):** `server/ledgerAudit.ts` and `scripts/ledger-audit.ts` write `docs/phase0/ledger-audit.{md,json}`, which sorts every requirement by the evidence behind it: a test that names it, only a broad shared test, documentation only, a simulated device, or an outside approval. `tests/ledgerAudit.test.ts` fails when the report is stale or the ledger lists a missing file or a stale blocker. Result: 20 requirements have a test that names them, 540 rest on shared tests, 42 on documentation or configuration only, 20 on simulated devices and 24 on readiness logic that needs an outside account or review. The Codex feature ledger still rates 629 of the "implemented" requirements as unassessed.
- **Emergency stop now stops work (U1-0141, P0):** it used to record the stop and notify no one. `server/emergencyHalt.ts` now aborts every running and queued answer, terminal and agent job and process group when the stop is engaged, and answers 423 to requests that would start new work until it is released. Stop requests always go through. Tests: `tests/emergencyHalt.test.ts`.
- **Secret filter (U1-0121, U1-0135, P0):** the outbound DLP missed Stripe `sk_live_`/`rk_` keys, Google, Hugging Face, Groq, xAI and Slack keys, labelled AWS secret keys, Discord and Slack webhook URLs and database URLs with passwords. All are now detected and redacted. Tests: `tests/p0Acceptance.test.ts`.
- **Network guard (U1-0126, U1-0131, U1-0132, P0):** IPv6 forms that carry a private IPv4 address (IPv4-compatible `::a.b.c.d`, 6to4 `2002::/16`, Teredo `2001::/32`) and the discard range `100::/64` are now private, and hostnames with a trailing dot are checked without it. Tests: `tests/p0Acceptance.test.ts`.
- **Ledger correction (U1-0083):** removed the stale SEC-03 blocker; `image-size` is already overridden to 2.4.0.
- **Not changed, still open:** the outbound DLP check runs in the Trust Centre preflight but is not applied to messages sent to cloud models; `npm audit` reports one moderate `minimatch` advisory (CI gates on high).

## 2026-12-29 — AUD-16..18 + Mega Swarm Waves 4 & 5 Complete (566 Implemented / 12 Honest Partial / 68 Blocked / 0 Missing)

- **AUD-16..18 (PR #26, `main` @ `d4be10e`):** Modularised `src/App.tsx` (`src/lib/appHelpers.ts`, `src/lib/useTelemetryPolling.ts`, `src/lib/useAppShortcuts.ts`, `src/components/AppModals.tsx`) and byte-identically split `src/live.css` (4,183 → 1,592 lines) into ordered cascade modules (`src/styles/{panels,workspace,activities}.css`), added `npm run verify` + CI `npm audit --audit-level=high`, and assessed all 18 Codex audit gates (`AUD-01`–`AUD-18`) in `docs/engineering/feature-ledger.tsv` + `docs/engineering/release-evidence.md`.
- **Wave 4 (PR #27, `main` @ `c225601`):** Added Operational Intelligence (`server/opsIntelligence.ts`), Life/Family/Local Health/SM-2 Education/Genealogy (`server/lifeSuite.ts`), and Business/Creative/Statistics/Chain-of-Custody/Legal Clause Research (`server/businessCreative.ts`), all mounted behind `guardDoor` with full unit & HTTP route tests.
- **Wave 5 (`swarm/wave-5-ecosystem-ui-reconcile`):**
  - Added Device Hygiene & Workspace Suite (`server/deviceWorkspace.ts`, `server/routes/deviceWorkspace.ts`, `tests/deviceWorkspace.test.ts`): read-only SHA-256 duplicate/storage scanner, dry-run file organizer, crash diagnostics parser, read-only SQLite schema inspector, isolated browser workspace manager, and physics-based compute energy/carbon estimator.
  - Added Ecosystem Resilience Suite (`server/ecosystemResilience.ts`, `server/routes/ecosystemResilience.ts`, `tests/ecosystemResilience.test.ts`): multi-model consensus synthesizer, high-resolution `SpanProfiler`, HMAC short-lived scoped credentials with instant revocation, distributed `WorkerPoolCoordinator` failover, media privacy/biometrics consent gate, marketplace manifest validator, simulation-only public token risk scanner, external comms human-approval gate, and DR backup round-trip verifier.
  - Extended `MissionControlPanel.tsx` with a live 5th tab (**Operations & Suites**, `src/components/MissionSuitesTab.tsx`) wired to real adversarial checks, URL safety, CycloneDX 1.5 SBOM, read-only storage hygiene, and energy estimation endpoints.
  - Reconciled all **646** requirement IDs (`U1-0001`–`U1-0646`): **566 `implemented`**, **12 `partial`** (live camera/mic/touch/native-mobile/WebRTC/macOS-local script), **68 `blocked`** (physical hardware, TEEs, trained model weights, app stores, live regulated brokerage/wallet custody), **0 `missing`**, **0 `unassessed`**.

## 2026-12-29 — Codex Stack Integration (PRs #18–#24) + Mega Swarm Wave 3 & Full 646-ID Ledger Reconciliation

- **Codex Stack Merged (`main` @ `11e4e4a`):** Integrated Codex PRs #18–#23 via PR #18 & PR #24 (hardened native macOS installer + safe quit-time auto-update policy, accessible appearance + truthful task outcomes, persistent notification centre + sound controls, measured performance + reversible workload profiles, local scoped composer suggestions, and reviewed-scope approval binding).
- **Wave 3A — Security Suite:** Added `server/securitySuite.ts`, `server/routes/securitySuite.ts`, and `tests/securitySuite.test.ts` (phishing/homograph/userinfo URL analyzer, QuarantineStore with SHA-256 + human release review, live adversarial guard self-test harness exercising `outside.ts`/`trustCenter.ts`/`risk.ts`/`security.ts`, incident containment engaging `EmergencyStopController` + SHA-256 secret-redacted forensic bundle, defensive/offensive cyber safety filter, CycloneDX 1.5 SBOM generator).
- **Wave 3B — Enterprise, Localisation & Portability:** Added `server/enterprise.ts`, `server/localization.ts`, `server/routes/enterprise.ts`, and `tests/enterprise.test.ts` (RbacEngine, strict tenant isolation, AU/US/EU/UK/APAC data sovereignty, PCI-safe EntitlementRegistry rejecting raw PAN/CVV, WebhookIdempotencyStore, secret-redacted portable intelligence export, HMAC-signed deletion receipts, 8-region `Intl` formatting & deterministic fallback translations).
- **Wave 3C — Versioned Artifacts, Research Provenance & Repo Diagrams:** Added `server/artifactStore.ts`, `server/researchProvenance.ts`, `server/routes/studioSuite.ts`, and `tests/studioSuite.test.ts` (immutable SHA-256 VersionedArtifactStore with diff/restore + HTML/SVG preview safety guard, non-fabricating APA 7/BibTeX formatters throwing `IncompleteCitationError`, Claim-Source Evidence Matrix, Markdown report export, and CodeIndexer-backed Mermaid repo diagram generator).
- **Wave 3D — Startup Preflight, Live Online GitHub Auto-Updater & Standalone Mac `.app`/`.dmg` Packager:**
  - Added `server/startupGuard.ts` + `tests/startupGuard.test.ts` (loopback port probe/fallback, sandbox capability detector, idempotent exponential-backoff `OfflineActionQueue` with low-bandwidth guard).
  - Added `server/githubAutoUpdate.ts` + `tests/githubAutoUpdate.test.ts` (`GET /api/upkeep/auto-update`, `POST /api/upkeep/auto-update/check-now`, live SSE `GET /api/upkeep/auto-update/events`), wired `autoUpdateFromGithub` toggle and browser `online` reconnect trigger into `src/components/Upkeep.tsx` & `src/components/DockPanels.tsx`.
  - Added `.github/workflows/mac-package.yml` (arm64 & x64 standalone `U1-Ai-macos-*.dmg`/`.zip` + `SHA256SUMS-*.txt` published to GitHub Release `latest`), `scripts/install-on-mac-desktop.sh` (hidden source in `~/Library/Application Support/U1-AI/source`, app-only link on Desktop), and double-clickable `Install U1 AI.command`.
- **Full 646-ID Traceability Reconciliation (`U1-0001`–`U1-0646`):** Reconciled all 646 requirements in `docs/phase0/traceability-ledger.{json,tsv}` with **0 `missing` and 0 `unassessed`** (`385` implemented, `193` partial, `68` blocked with explicit external/hardware/regulatory blockers) and tightened `tests/ledger.test.ts` to enforce zero missing/unassessed permanently.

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
- Local Discord script (`/Users/u1/Documents/Antigravity/discord-server/log-update.mjs`): Not present on Linux cloud VM (recorded non-blocking per `AGENTS.md` / `U1-0645`; GitHub Action `Sync Updates to Discord` active on remote).
