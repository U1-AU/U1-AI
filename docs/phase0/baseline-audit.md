# U1 AI — Phase 0 Baseline Audit & Capability Matrix

**Audit Date:** 2026-12-29 (UTC)
**Repository:** `https://github.com/U1-AU/U1-AI`
**Audited `main` HEAD:** `6e0fd61` (`Merge pull request #3 from U1-AU/u1-ai-4-foundation`)
**Working Branch:** `phase0/audit-baseline-ledger` (branched cleanly from `main` with clean working tree)
**Package Version:** `u1-ai@3.0.0` (`package.json`)
**Runtime Verified:** Node.js `v22.23.5`, npm `12.2.2`, Python `3.12.16`, Linux x64 (`4 cores`, `16 GB RAM`)

---

## 1. Repository & Git Baseline (U1-0637)

- **Default branch:** `main` at commit `6e0fd61` (no dirty files at audit start; no local tags).
- **Alternate repo check:** `u1-ai-workspace` was noted in the prompt as 404; only `U1-AU/U1-AI` is attached in this workspace (`/home/antigravity/U1-AU/U1-AI`).
- **Discord Release Logging logging (`AGENTS.md` / `GEMINI.md` / U1-0645):** The local macOS helper script `/Users/u1/Documents/Antigravity/discord-server/log-update.mjs` and `log-prompt.mjs` are not present in this Linux cloud environment. GitHub Actions workflow `.github/workflows/discord-sync.yml` ran and succeeded on branch pushes. No sensitive prompts or secrets were published.

### Open & Recent Pull Requests (Snapshot: 2026-12-29)

| PR | State | Base → Head | Title | Notes |
|---|---|---|---|---|
| [#1](https://github.com/U1-AU/U1-AI/pull/1) | OPEN (Draft) | `main` ← `codex/evidence-driven-agent` | U1 AI: baseline-aware model race evidence and competitive roadmap | Historical stack base |
| [#2](https://github.com/U1-AU/U1-AI/pull/2) | OPEN (Draft) | `codex/evidence-driven-agent` ← `codex/production-foundations` | U1 AI: Evidence Passport v1, Cortex controls, Fusion router, and Mission Control | Stacked on #1 |
| [#3](https://github.com/U1-AU/U1-AI/pull/3) | **MERGED** | `main` ← `u1-ai-4-foundation` | U1 AI 4.0: foundation stability and security repairs | Included in `main` (`6e0fd61`) |
| [#4](https://github.com/U1-AU/U1-AI/pull/4) | OPEN (Draft) | `main` ← `codex/core-beta-data-safety` | Core beta: protect chats, recover tasks, and verify model work | Draft |
| [#5](https://github.com/U1-AU/U1-AI/pull/5) | OPEN (Draft) | `main` ← `codex/master-baseline-20261229` | U1 AI: master engineering baseline and platform-safe plugin hooks | Draft stack base (`docs/engineering/`) |
| [#6](https://github.com/U1-AU/U1-AI/pull/6) | OPEN (Draft) | `codex/master-baseline-20261229` ← `codex/credential-preservation-20261229` | U1 AI: preserve encrypted credentials and restore recovery | Stacked on #5 |
| [#7](https://github.com/U1-AU/U1-AI/pull/7) | OPEN (Draft) | `codex/credential-preservation-20261229` ← `codex/encrypted-backup-20261229` | Require encrypted backup exports by default | Stacked on #6 |
| [#8](https://github.com/U1-AU/U1-AI/pull/8) | OPEN (Draft) | `codex/encrypted-backup-20261229` ← `codex/sanitised-release-logging-20261229` | Restrict release notifications to metadata | Stacked on #7 |
| [#9](https://github.com/U1-AU/U1-AI/pull/9) | OPEN (Draft) | `codex/sanitised-release-logging-20261229` ← `codex/desktop-consent-20261229` | Require explicit desktop capture consent | Stacked on #8 |
| [#10](https://github.com/U1-AU/U1-AI/pull/10) | OPEN (Draft) | `codex/desktop-consent-20261229` ← `codex/readiness-startup-20261229` | Gate desktop startup on authenticated workspace readiness | Stacked on #9 |
| [#11](https://github.com/U1-AU/U1-AI/pull/11) | OPEN (Draft) | `codex/readiness-startup-20261229` ← `codex/unified-identity-20261229` | Unify U1 identity and remove startup overlay delay | Stacked on #10 |
| [#12](https://github.com/U1-AU/U1-AI/pull/12) | OPEN | `main` ← `chore/agent-environment-setup` | chore: add repo-scoped agent environment configuration | Created in this session (`.agents/environment.json`) |

> **Coordination note:** Because PR #5 uses `docs/engineering/`, this Phase 0 audit stores its artifacts under `docs/phase0/` to avoid merge conflicts while cross-referencing all active draft stacks.

---

## 2. Source Code Inventory

| Directory | Files | Total Lines | Primary Responsibilities |
|---|---:|---:|---|
| `src/` | 124+ | 31,651 | React 19 UI, Vite 6 frontend, Tailwind CSS 4, Studio/Code panels, Canvas, Phone UI, client libs |
| `server/` | 89 | 18,632 | Express 5 API, agent orchestration (`agent.ts`, 1,392 LOC), provider adapters (`providers.ts`, 1,049 LOC), SQLite/JSON store (`store.ts`, 817 LOC; `chats.ts`, 96 LOC), workspace/git/sandbox/backup/upkeep |
| `shared/` | 16 | 2,409 | Shared TypeScript types (`types.ts`, 1,118 LOC), model tags/recommendations/prices/proofs |
| `electron/` | 9 | 1,531 | macOS Electron wrapper (`main.cjs`, `hands.cjs`, `mac.jxa.js`, `door.cjs`, `menubar.cjs`, `dictation.cjs`, `page.js`) |
| `scripts/` | 1 | 50 | `check-mac-control.mjs` (macOS Accessibility/window inspection check) |
| `tests/` | 38 | 4,495 | Node native `node:test` integration and unit suites (`tsx` loader) |
| **Total** | **277+** | **58,768** | |

---

## 3. Executed Baseline Checks & Evidence (U1-0644)

| Command | Status | Observed Output / Evidence |
|---|---|---|
| `npm ci --no-audit --no-fund` | **PASS** | Installed 365 packages cleanly on Node `v22.23.5` / npm `12.2.2` (npm 12 warned `esbuild` postinstall scripts blocked by `allowScripts`; prebuilt binaries functioned normally). |
| `npm run typecheck` | **PASS** | `tsc --noEmit && tsc -p tsconfig.server.json --noEmit` exited `0` with zero errors. |
| `npm run build` | **PASS** | `vite build && tsc -p tsconfig.server.json` exited `0`; emitted `dist/` and `dist-server/`. |
| `npm test` | **FAIL (188/191 pass, 3 env-specific failures on Linux)** | 1) `tests/plugins.test.ts:222`: executable plugin hooks fail closed on Linux because `server/sandbox.ts:sandboxAvailable()` requires macOS `/usr/bin/sandbox-exec`. 2) `tests/upkeep.test.ts:68` & cascading `:91`: test overrides `process.env.HOME` to a temp dir while `apply-update.sh:13` hardcodes `PATH` without `/opt/nvm/current/bin`, causing `npm: command not found` on nvm-managed Linux hosts. |
| `npm run dev:all` + browser smoke test | **PASS** | Vite dev server bound to `http://127.0.0.1:5173` (HMR ready in 380 ms) proxying `/api` to Express on `http://127.0.0.1:4321`. Headless browser loaded `http://127.0.0.1:5173/` (HTTP 200, title `U1 AI`), rendered the `Set up U1` onboarding modal (hardware profile + honest `"Ollama is not installed"` status) over the main workspace with zero console/page errors. |
| `npm audit --json` | **1 HIGH VULNERABILITY** | `image-size@1.2.1` (transitive via `pptxgenjs@4.0.0`): High-severity DoS (infinite loops in JXL, HEIF, and ICNS parsers). 0 critical, 0 moderate, 0 low. |

---

## 4. Current-State Capability Matrix

Status legend: `implemented` (present & tested on `main`), `partial` (present with documented gaps/platform limits), `missing` (not implemented on `main`), `blocked` (requires external platform/credential/legal approval).

| Domain | Status | Existing Implementation Files | Key Gaps on `main` (`6e0fd61`) |
|---|---|---|---|
| **Chat, Streaming, Branching & Comparison** | `implemented` | `server/routes/chat.ts`, `server/routes/compare.ts`, `server/answers.ts`, `server/turns.ts`, `src/components/MessageBubble.tsx`, `src/components/CompareModal.tsx` | Needs unified U1 visual redesign (U1-0641) and structured streaming telemetry |
| **Model Providers & Routing** | `partial` | `server/providers.ts`, `server/cloud.ts`, `server/moreCloud.ts`, `server/huggingface.ts`, `src/lib/smartRouter.ts`, `shared/recommended.ts` | Supports Ollama, OpenAI, Anthropic, Gemini, OpenRouter, HF; lacks measured task-success routing, hardware inference benchmarks, and signed model artifact checks (U1-0008–0026) |
| **Local Storage & Encryption** | `partial` | `server/store.ts`, `server/chats.ts`, `server/secrets.ts`, `server/backup.ts`, `server/restore.ts` | `SecretFile` encrypts API keys via macOS Keychain + AES-256-GCM only in macOS `~/Library/Application Support`; `chats.sqlite` and `state.json` are **unencrypted** on disk (`README.md` confirms); backups allow unencrypted export when no password is supplied (U1-0639) |
| **Security & Sandboxing** | `partial` | `server/security.ts`, `server/door.ts`, `server/sandbox.ts`, `server/connections.ts`, `server/risk.ts`, `server/rules.ts` | Strong loopback binding, timing-safe door key, Host/Origin/Sec-Fetch-Site guards, SSRF checks for MCP URLs, and macOS Seatbelt sandbox; **no Linux/Windows command sandbox** (`sandboxAvailable()` is macOS-only), `image-size` high CVE, and CSP lacks explicit `script-src`/`default-src` tightening |
| **Coding Workspace, Git & Races** | `partial` | `server/workspace.ts`, `server/git.ts`, `server/checkpoints.ts`, `server/changes.ts`, `server/races.ts`, `server/terminal.ts`, `src/components/code/*` | File browsing, diffs, approval-gated commands, Git worktrees/checkpoints, and model races exist; Evidence Passport baseline isolation & independent test harness are in draft PRs #1–#2 |
| **Plugins, Skills, Hooks & MCP** | `partial` | `server/plugins.ts`, `server/skills.ts`, `server/skillFiles.ts`, `server/hooks.ts`, `server/connectors.ts`, `server/connector-login.ts` | Local skills, MCP client, plugin store & hooks exist; executable hooks fail closed on Linux; lacks cryptographic signing/integrity attestation and semantic version contracts |
| **Research, Knowledge & Memory** | `partial` | `server/research.ts`, `server/web.ts`, `server/search.ts`, `server/knowledge.ts` (route), `server/embeddings.ts`, `server/memory.ts`, `server/sources.ts` | Web search, doc ingestion, embeddings, and memory exist; lacks strict claim-to-source provenance matrix, expiry/conflict resolution UI, and isolated parser sandboxing |
| **Scheduled Tasks, Automation & Upkeep** | `partial` | `server/studio.ts`, `server/jobs.ts`, `server/triggers.ts`, `server/upkeep.ts`, `server/updates.ts`, `apply-update.sh` | Recurring tasks, inbox, and self-update testing in Git copies exist; `apply-update.sh` PATH breaks under nvm; lacks durable event-sourced task DAG & DST/missed-run policy controls |
| **Creative Studio, Voice & Images** | `partial` | `server/images.ts`, `server/voice.ts`, `src/lib/saveAs.ts`, `src/components/Pictures.tsx`, `src/components/VoiceChat.tsx` | Document export (`docx`, `pptxgenjs`, `write-excel-file`), HTML/SVG Canvas, TTS/voice chat, and image generation exist; cinema/3D/music/digital-human avatars are `missing` |
| **Desktop & Phone Companion** | `partial` | `electron/main.cjs`, `electron/hands.cjs`, `electron/menubar.cjs`, `electron/dictation.cjs`, `server/phone.ts`, `src/phone/Phone.tsx` | macOS Electron wrapper and LAN phone companion exist; Electron auto-approves `media`/`display-capture` for local origin without explicit per-session capture consent dialog (addressed in draft PR #9); Windows/Linux/iOS/Android native builds are `missing` |
| **Workforce, Trading, Enterprise & Commercial** | `missing` | None on `main` (basic bot route in `server/routes/bots.ts`) | Multi-agent workforce VMs, simulated trading/risk engine, human-safety crisis directory, multi-tenant RBAC, payments/subscriptions, and regional compliance registries are not yet implemented |
