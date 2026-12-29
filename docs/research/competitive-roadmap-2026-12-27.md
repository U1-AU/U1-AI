# U1 AI — Evidence-driven product and engineering roadmap

Research date: 27 December 2026 (Australia/Melbourne). Baseline: U1-AU/U1-AI, main, 3a530eec4bbd79fef5a1676c3e59eca5517b4199 (v3.0.0). This is a targeted public-market scan, not an exhaustive census of stores, private repositories or products. Product documentation and listings establish advertised features, not comparative quality or adoption. No claim of world-first novelty or superiority has been validated.

## Executive recommendation

Position U1 as a local-first, model-independent engineering and personal productivity control plane. Let users choose their intelligence provider, establish a task contract, compare and verify outcomes, and retain control of their data. Competing on model capabilities alone is unrealistic; compete on the measurable quality, transparency and portability of the complete workflow.

The current repository is already substantial: 322 tracked files, 86 under server, 131 under src, 16 shared, 38 tests and 9 desktop files. The app is React 19 + Vite + Node/Express, local storage including SQLite, local/cloud model adapters, a macOS Electron wrapper and phone web surface. Do not rebuild from scratch. Preserve working code and migrate in vertical slices.

## Competitor landscape

| Product / source | Important capability | U1 action |
|---|---|---|
| [Codex](https://developers.openai.com/blog/run-long-horizon-tasks-with-codex) | Long-running work, skills, worktrees, verification, durable project memory | Persistent task contracts, resumable work, code-review evidence |
| [Codex Remote](https://developers.openai.com/blog/mastering-codex-remote-for-engineering) | Mobile steering, remote hosts, review, security | Secure remote task approval and host registry |
| [Claude Code](https://code.claude.com/docs/en/how-claude-code-works) | Repo context, tool loop, contextual continuity | Index and compact with provenance, import project instructions |
| [Claude workflows](https://code.claude.com/docs/en/workflows) and [hooks](https://code.claude.com/docs/en/hooks) | Resumable orchestration, lifecycle controls | Typed DAG, bounded worker pools, mandatory approval hooks |
| [GitHub Copilot](https://docs.github.com/en/copilot/how-tos/copilot-on-github/use-copilot-agents/overview) | Repo task to PR, live steering, review | Issue-to-draft-PR pipeline; status and review receipts |
| [Cursor](https://cursor.com/blog/secure-codebase-indexing) | Incremental semantic indexing | Incremental local code graph with exclusion and deletion |
| [Aider](https://github.com/Aider-AI/aider/blob/main/aider/website/docs/repomap.md) | Dependency-aware repository map optimized for context | Symbol/dependency retrieval with limited context |
| [OpenHands](https://docs.openhands.dev/overview/introduction) | Portable agent runtime, automation, local/hosted execution | Pluggable execution backend, container and VM isolation |
| [OpenCode](https://github.com/anomalyco/opencode) | Open-source agent; [iOS companion](https://apps.apple.com/au/app/opencode-ai-coding-agent/id6788226734) | Provider adapters and secure self-hosted mobile steering |
| [Continue](https://marketplace.visualstudio.com/items?itemname=continue.continue) | Source-controlled AI checks in CI and editor integrations | Versioned acceptance policies and IDE extension |
| [Replit iOS](https://apps.apple.com/au/app/replit-ai-for-work/id1614022293), [Android](https://play.google.com/store/apps/details?id=com.replit.app), [checkpoints](https://docs.replit.com/learn/projects-and-artifacts/version-control) | Prompt-to-running application, publish, comprehensive checkpoints | Preview, secretless deployment, database-aware restore |
| [Claude iOS](https://apps.apple.com/au/app/claude-by-anthropic/id6473753684), [Android](https://play.google.com/store/apps/details?id=com.anthropic.claude) | General assistant, attachments and connected work | Unified conversation; context sharing permissions |
| [OpenCode Mobile Android](https://play.google.com/store/apps/details?id=cc.agentlabs.opencode), [AnyClaw](https://play.google.com/store/apps/details?id=gptos.intelligence.assistant) | Remote self-hosted and multi-engine mobile workflows | Multi-model and remote access are already contested; differentiate on evidence and privacy |

Coverage: Apple App Store, Google Play, GitHub open-source repositories, Visual Studio Marketplace and vendor documentation. Amazon Appstore, alternative Android stores, Mac/Windows/Linux package ecosystems and unpublished apps were not exhaustively researched. Listings may vary by region and time. Validate licences before importing upstream code; use independently implemented functionality and distinct UI.

## Repository assessment

| Area | Status at baseline | Evidence and recommended change |
|---|---|---|
| Desktop / frontend | Present | src/App.tsx (1,730 lines), components and multiple style sheets; electron/main.cjs. Split screen state into route-scoped stores and reusable accessible components. Separate lifecycle, transport and view logic. |
| Provider adapters | Present | server/providers.ts (1,049 lines), cloud.ts, moreCloud.ts; src/lib/smartRouter.ts. Replace heuristic-only routing with versioned capability registry, measured reliability, cost, latency, context, memory and explicit user policy; never silently cross privacy boundaries. |
| Coding agent | Present | server/agent.ts (1,392 lines), workspace.ts (667), toolCalls.ts, changes.ts, checkpoints.ts. Introduce typed step contracts, explicit tool capabilities, durable execution ledger, idempotent actions. |
| Long-running work | Partial | server/turns.ts maintains running turns across window reconnects; races.ts marks interrupted races failed on reload; jobs.ts and studio.ts schedule work. Persist task state and safe resumability across process restart. |
| Model competition | Present, evidence gap | server/races.ts, src/components/code/RacePanel.tsx. Previously ran checks only after candidate edits. Add original-commit baseline, verification-file change flag, timeout classification, reviewable evidence. |
| Context and retrieval | Partial | server/context.ts, contextSize.ts, guides.ts, embeddings.ts, search.ts, memory.ts. Build an incremental repository index with symbols/references, path exclusions, cache invalidation, context budget and source links. |
| Research | Partial | server/research.ts adds iterative web queries and some citation checks. Add claim-to-source ledger, contradiction view, dated sources, independent verification and reproducibility. |
| Git | Present | server/git.ts, changes.ts, publish.ts, src/components/code/SendToGitHub.tsx. Add GitHub issues/CI/review/deployment status and merge policy; preserve dirty work. |
| Privacy / permissions | Partial | server/security.ts, sandbox.ts, connections.ts, secrets.ts. Loopback, origin protections, macOS sandbox and local key protection exist. README acknowledges unencrypted local database; other platforms may run commands without isolation. Fail closed for unattended untrusted code when isolation is unavailable. |
| Integrations | Partial | server/connectors.ts, connector-login.ts, plugins.ts, hooks.ts, skills.ts; shared connector registry. Distinguish available catalogue entries from authenticated, working integrations; granular scopes, token revocation, manifests, allowlists and health checks. |
| Mobile | Partial | server/phone.ts, src/phone/Phone.tsx and electron/door.cjs. Pairing and phone UI exist; do not assume native public apps or production remote security. Add authenticated encrypted remote host pairing, revocation and approval inbox. |
| Artifacts / creative | Present foundations | server/images.ts, voice.ts, docs.ts, src/lib/artifacts.ts, CanvasPanel.tsx. Add versioned artifact workspace, isolated previews, safe import/export. |
| QA | Present | 38 tracked test files and .github/workflows/tests.yml for Linux/macOS, typecheck/build/test. Add integration fixtures for each provider, UI E2E, dependency/security and signed release checks; require green CI. |
| Public packaging | Partial | install-app.sh, apply-update.sh, electron/ files. Make reproducible signed packages, SBOM, checksums, verified update rollback, clear licence and supported system matrix. |

The old local snapshot and newer working repo historically diverged. Main was confirmed remotely at the reviewed commit; do not merge older branches without explicit comparison. This assessment is a targeted static audit, not a full security penetration test or exhaustive review of each line.

## Differentiation bets (hypotheses, not world-first claims)

1. **U1 Evidence Passport:** machine-generated task receipt with exact starting revision, model/engine, changed files, test command, baseline/candidate outputs, timeouts, verification-file changes, permissions and cost. No 'verified' label from model text alone. Implemented first slice: race evidence view; future signed export and independent verification.
2. **Proof Arena:** identical task contracts evaluated in isolated environments, with hidden acceptance checks held outside the candidate workspace; compare correctness, defects, elapsed time and cost, no fake ranking. Human approval to choose a patch. Never present a failing baseline as a validated regression fix without context.
3. **Permission-aware context lens:** before cloud or connector transmission, show what categories of information leave the local machine, redact approved secrets, enforce per-project local-only policy and record evidence. No silent fallback.
4. **Adaptive engine exchange:** swap between local models, authorised cloud APIs or installed agent engines without losing task contracts, but transfer only explicitly permitted context. Test on fixed tasks with the same constraints, retry caps and budgets.
5. **Project portfolio command centre:** owner-defined goals, work queue, cost, releases, CI, security alerts and approval inbox across multiple repos. Link every milestone to a real artifact or commit.
6. **Reversible research-to-build pipeline:** sourced requirements, acceptance criteria, architecture, code, tests and review connected as a provenance graph. Track disagreements and unknowns; no automatic production deployment without policy.
7. **Privacy-native personal assistant:** opt-in per-project memory, inspect/edit/delete/export, temporary sessions and connector audit trails. Sensitive domains require careful restrictions and professional guidance.
8. **Hardware-aware local AI:** memory/thermal/power-aware routing and local benchmarks, intelligent smaller-model fallback with explicit limits. Test Intel and Apple Silicon separately.

## Architecture and delivery

Preserve React and TypeScript; refactor toward typed domain modules (conversation, project, provider, task, policy, evidence, artifacts, integrations). Use SQLite migrations and append-only task events with privacy retention/export. Implement a durable DAG state machine with queue, leases, heartbeats, cancellation, retries, approval, resume, checkpoints and bounded fan-out. Never persist credentials in task logs. Agent containers/VMs use least privilege, read-only mount where practical, restricted egress, ephemeral secrets, limited resource budgets, no shared writeable dependencies and no unrestricted host access. Run untrusted verification in a separate sandbox and record isolation level; the current race worktree is not itself a security boundary.

Use an original U1 visual system: project rail, task workspace, evidence inspector, command palette and mobile approval inbox. Keep real task progress, changed files, blockers, actual spending and test results prominent; reserve motion for meaningful state changes. Avoid copying proprietary layouts. Include keyboard, screen reader, contrast, reduced-motion and responsive checks.

## Roadmap and exit gates

| Period | Scope | Gate |
|---|---|---|
| 0–30 days | Reliability, security, evidence, repo indexing design, stable migrations, signed release plan | Green macOS/Linux CI; no mutable shared dependencies in unattended tests; test baseline and candidate receipt; recover after interruption without duplicate action; 10 representative tasks. |
| 31–60 days | Durable task graph, independent acceptance tests, budget enforcement, incremental local indexing, GitHub draft PR pipeline | 30 fixed tasks; time/cost/quality comparison; secrets remain excluded; no unapproved outbound or write actions. |
| 61–90 days | Mobile approvals, multi-host/engine routing, portfolio view and artifact export; pilot with consent | 10 pilot users successfully complete workflow; remote pairing/revocation tests; restore/export verification; full accessibility and release checklist. |
| Later | Plugin SDK, IDE integration, teams/self-host, signed registry, optional deployment integrations | Signed manifests, permissions, tenant isolation, external security review, documented support and pricing. |

Measure first-pass acceptance, independently adjudicated task completion, regression count, median total cost/time per accepted task, recovery after interruption, approval errors and onboarding success. Compare against fixed tasks using equivalent model and budget where possible; report uncertainty and failed runs. Success targets are proposed, not achieved. Track privacy and reliability separately from speed. Publish benchmark scripts and representative results, not cherry-picked screenshots.

## First implemented slice

The race panel now distinguishes pre-change and post-change execution results. A conservative path heuristic identifies changes to tests, manifests and selected verification controls; success with such changes requires human review. This is not tamper-proof: a test may be weakened through application code or an unrecognised file, and ordinary shell checks may fail for unrelated environmental reasons. Baseline checks add runtime and may repeat once per candidate. Tests are still based on the user's chosen command, not independent hidden acceptance checks. Uncommitted source changes remain excluded from races. Results with omitted files must not be copied as if complete. Existing records without a baseline remain readable.

Do not claim universal novelty. The combination of independent, local-first, model-agnostic evidence, privacy controls and cross-project workflow is a product hypothesis that must be benchmarked against competitors.
