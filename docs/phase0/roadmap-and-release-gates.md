# U1 AI — Roadmap, Release Gates, Rollback & Benchmark Methodology

**Baseline:** `U1-AU/U1-AI` `main` @ `6e0fd61` (2026-12-29)

---

## 1. Phased Execution Roadmap

### Phase 0 — Establish Reality (Current Phase)
- **Scope:** `U1-0001`–`U1-0005`, `U1-0193`, `U1-0637`, `U1-0644`, `U1-0645`, `U1-0646`.
- **Deliverables:** Baseline audit & capability matrix (`baseline-audit.md`), architecture & threat model (`architecture-and-threat-model.md`), machine-readable 646-ID traceability ledger (`traceability-ledger.json` & `.tsv`) with automated schema validation test, roadmap & release gates, changelog.
- **Exit Gate:** Exact HEAD/PR/CI/audit inventory recorded; all 646 IDs tracked with zero omissions; automated ledger integrity test passing.

### Phase 1 — Reliability, Security & Foundation (Days 1–30 Target)
- **Priority Gates:** `U1-0638` (startup/port/health/preview), `U1-0639` (encrypted local storage + keychain + migration/recovery), `U1-0640` (security audit fixes: `image-size` CVE, CSP, DNS-rebinding SSRF, Linux sandbox, Electron consent), `U1-0643` (preserve & verify all existing features).
- **Consolidation:** Review and reconcile open draft PR stacks (#1–#2, #4, #5–#11) against `main` so security and Evidence Passport improvements land cleanly without duplicate implementations.
- **Acceptance Criteria:** `npm audit` = 0 high/critical; encrypted `chats.sqlite` & `state.json` migration round-trip & rollback tests pass; `npm test` 100% green on both macOS and Linux CI.

### Phase 2 — Intelligence, Proof Arena & Developer Workspace (Days 31–60 Target)
- **Scope:** U1 Intelligence Router (`U1-0008`–`U1-0028`), U1 Collective durable task DAG (`U1-0607`–`U1-0620`), Evidence Passport & Proof Arena (`U1-0011`, `U1-0184`–`U1-0189`), incremental code index (`U1-0050`–`U1-0062`), grounded research provenance (`U1-0014`–`U1-0015`, `U1-0216`).
- **Acceptance Criteria:** Reproducible baseline/candidate race isolation; interrupted task recovery without duplicate side effects; incremental code index respects `.gitignore` and secret exclusions.

### Phase 3 — Unified Experience, Mission Control & Mobile Companion (Days 61–90 Target)
- **Scope:** Original U1 visual system & live-animated core (`U1-0641`, `U1-0642`, `U1-0029`–`U1-0041`), Mission Control portfolio view, durable scheduler, signed skills/plugins/MCP health, secure paired phone companion PWA (`U1-0171`–`U1-0173`).
- **Acceptance Criteria:** Light/dark themes, WCAG AA contrast, keyboard-only navigation, `prefers-reduced-motion` support, mobile responsive layouts verified via real rendered browser screenshots.

### Phase 4 — Expansion, Specialist Services & Commercial Readiness (90+ Days)
- **Scope:** Cross-platform desktop/mobile packaging, live voice/avatar/creative studio expansions, simulation-first financial risk controls (`U1-0094`–`U1-0101`), regional human-safety & legal compliance registries (`U1-0143`–`U1-0160`), enterprise RBAC/billing (`U1-0180`–`U1-0181`, `U1-0231`–`U1-0245`).
- **Acceptance Criteria:** Independent external security/privacy review prior to enterprise claims; simulation-only default for any financial workflow; verified regional crisis resources before human-safety rollout.

---

## 2. Mandatory Release Gates

Every release candidate must satisfy all gates before merging or tagging:
1. **Build & Types:** `npm ci`, `npm run typecheck`, `npm run build` exit `0`.
2. **Automated Tests:** `npm test` exits `0` on both `ubuntu-latest` and `macos-15` CI runners; zero tests weakened or skipped to force green CI.
3. **Security & Supply Chain:** `npm audit --omit=dev` has 0 critical/high unresolved vulnerabilities; no hardcoded secrets; security posture checks (`loopback`, `host`, `network`, `files`, `commands`) verified.
4. **Data Safety & Rollback:** Schema or encryption changes include a pre-migration backup snapshot, forward migration test, and verified rollback test.
5. **Real Preview Verification:** Live UI rendered and inspected (desktop + narrow viewport, dark/light themes, zero console errors, honest unavailable-provider states).
6. **Ledger & Evidence:** `docs/phase0/traceability-ledger.json` updated for every touched requirement ID with exact file paths, test commands, and status.

---

## 3. Data Migration & Rollback Procedure

Before any storage format, SQLite schema, or encryption migration (`U1-0639`):
1. **Flush & Freeze:** Call `store.flush(true)` and pause background writers/tasks.
2. **Pre-Migration Snapshot:** Copy `chats.sqlite` (via `VACUUM INTO`), `state.json`, and `secrets` into `data/backups/pre-migration-<timestamp>/` with `0o600` permissions and record SHA-256 checksums.
3. **Atomic Write & Verify:** Write migrated/encrypted artifacts to temporary files, decrypt/read back and verify record counts + checksums before atomic rename.
4. **Rollback Trigger:** If verification fails or the user selects rollback:
   - Stop server cleanly (`SIGTERM`).
   - Restore the verified `pre-migration-<timestamp>/` files into `data/` atomically.
   - Restart previous build (`git checkout <previous-commit> && npm ci && npm run build`).
   - Confirm conversation count and settings integrity via `/api/health` and chat listing.

---

## 4. Benchmark Methodology (Reproducible & Fair)

- **Hardware Disclosure:** Record CPU model, cores, RAM, OS, Node version, and local GPU/Ollama version separately for Apple Silicon, Intel Mac, and Linux x64.
- **Fixed Task Suite:** Deterministic fixture repositories covering bug fixes, feature slices, refactors, security patches, offline local-only tasks, and crash/restart recovery.
- **Metrics Reported:** Median + p90/distribution (never single cherry-picked runs) across:
  - Independently accepted task pass rate (fail-to-pass & pass-to-pass).
  - Regression count and security/policy violation count (must be `0`).
  - Time-to-first-output, total elapsed wall time, token usage, and actual USD cost per accepted task.
  - App cold-start time, RSS memory footprint, and UI responsiveness.
- **Baseline Constraints:** Identical prompt contract, timeout, token/cost budget, and disposable isolated working directory for every model/agent compared. Any unrun benchmark is recorded as `BLOCKED`, never inferred.
