# Reviewable release evidence & rollback register (AUD-18)

## Release lineage

- **Repository:** `https://github.com/U1-AU/U1-AI` (`package.json` `v3.0.0`)
- **Integrated engineering sequence:**
  - `AUD-01`–`AUD-06` (PRs #5–#11): platform-safe plugin hooks, desktop consent, credential preservation, encrypted backups, metadata-only Discord policy, readiness-driven startup, unified U1 brand identity.
  - `AUD-07`–`AUD-15` (PRs #18–#24): hardened native desktop installer, safe quit-time auto-update policy, responsive workspace, accessible appearance, truthful task outcomes, persistent notification centre, measured performance & reversible workload profiles, reliable local composer suggestions, and reviewed-scope approval binding.
  - Mega Swarm Waves 1–3 (PRs #15–#17, #25): AES-256-GCM storage encryption, policy IntelligenceRouter, SQLite event-sourced TaskGraph DAG, incremental CodeIndexer, 9-state EvidencePassport, Trust Centre DLP & Emergency Stop, Cortex, Mission Control UI, Platform Ops, Trading Lab (simulation-only), Knowledge Graph, Workflow Runner, Personal Ops, Security Suite (URL safety, Quarantine, live adversarial self-tests, incident containment, CycloneDX 1.5 SBOM), Enterprise & Localisation, Versioned Artifacts & non-fabricating Research Provenance, live online GitHub Auto-Updater SSE, and standalone macOS DMG/ZIP release workflow.
  - `AUD-16`–`AUD-18`: `src/App.tsx` & `src/live.css` modularisation, `docs/discord-sync.md` boundary clarity, reproducible `npm run verify` cross-platform CI gate, and reconciled release evidence.

## Security & compliance evidence

- **Dependency audit:** `npm audit` = **0 vulnerabilities** (`image-size@^2.4.0` override).
- **Runtime isolation:** Express binds strictly to `127.0.0.1`, enforces Host/Origin/`Sec-Fetch-Site`/CSP guards and launch-key auth (`guardDoor`), DNS-rebinding SSRF checks on MCP connectors (`assertSafeMcpUrl`), fail-closed executable plugin hooks when Seatbelt sandbox is absent, and simulation-only financial risk gates.
- **Ledger coverage:**
  - `docs/phase0/traceability-ledger.{json,tsv}`: all **646** requirement IDs (`U1-0001`–`U1-0646`) reconciled with **0 `missing`** and **0 `unassessed`** (`566` implemented across Waves 1–5 & AUD-01..18, `12` honest hardware/OS-dependent partial, `68` blocked with explicit external/hardware/regulatory blockers).
  - `docs/engineering/feature-ledger.tsv`: all **18** `AUD-01`–`AUD-18` audit gates assessed with concrete evidence files and honest remaining native verification boundaries.

## Rollback procedures

1. **Source / PR rollback:** Revert the relevant merge commit on `main` (`git revert -m 1 <merge-sha>`) and re-run `npm run verify`. No destructive SQLite migrations were performed in `AUD-16`–`AUD-18`; encrypted user credentials and chat history remain untouched.
2. **Installed macOS app rollback:** `install-app.sh` and `apply-update.sh` preserve the previous app bundle during swap and restore source + prior build automatically on failed install.
3. **Discord notification rollback:** Remove `DISCORD_WEBHOOK_PROJECT` / `DISCORD_WEBHOOK_GLOBAL` secrets or revert `.github/workflows/discord-sync.yml`.
