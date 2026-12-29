# U1 AI engineering baseline — 2026-12-29

## Scope and evidence

- Baseline: `6e0fd618c1c2bd03e4270bd89451be70714b4849`, main, clean before work.
- Source tree: `581691523f2b78c99f45e1b1af67c02db1dd518e`; all 322 tracked files verified.
- Current stack: React/Vite/TypeScript, Express/Node, Electron, local SQLite/storage, local and BYOK provider adapters.
- [Baseline workflow](https://github.com/U1-AU/U1-AI/actions/runs/52284224703): macOS passed install, typecheck, build, tests, Mac control. Ubuntu passed install, typecheck and build; tests failed (190/191), with executable hook assertions incompatible with unsupported sandbox.
- [Evidence Passport candidate PR #1](https://github.com/U1-AU/U1-AI/pull/1) is open and unmerged; review separately before duplicating its implementation.
- Local x64 macOS workspace: standalone Node v26.15.1 and npm 11.21.3 verified. Local npm registry access failed with ENOTFOUND. Local build and test suite are not verified. No UI screenshot or performance baseline yet.

## Initial implementation batch

AUD-01: add an explicit refusal when enabling executable hooks without a supported sandbox. Keep skills, plugin lifecycle and connector tests active. Integration fixture writes a marker only when the hook actually runs and verifies absence otherwise. Retain runtime sandbox check. Both platform jobs must pass before marking AUD-01 verified.

The registry in [feature-ledger.tsv](feature-ledger.tsv) preserves the 636 numbered feature IDs and the 18 AUD IDs. Unassessed, implemented_unverified, blocked and verified are distinct statuses. Only use verified after code inspection and reproducible acceptance evidence; update the file and evidence for each change. Entries currently marked unassessed are not claims of missing or working functionality.

## Sequence and release gates

1. Repair baseline CI and collect local install/build/runtime evidence.
2. Audit sandbox, credential storage and backup, Electron permissions, release data disclosure, task safety and the evidence candidate PR.
3. Implement readiness-driven startup, event classification/notifications, composer reliability and measured, accessible UI improvements.
4. Establish independent proof, durable execution and routing before enabling higher-risk capabilities.
5. Progressive capability activation and separate review for external actions, costs, deployments and regulated domains.

Each increment needs a scoped branch, precise file changes, acceptance tests and failure evidence; no merge or release solely from a successful static check. Preserve user data, existing installs and API credentials; no migrations in this batch. Rollback is reverting the batch commit (or closing its draft PR before merge). No raw private prompts, chats, user files or logs should be published.

## Baseline commands

Use Node 22.13+; CI uses Node 22. From the project root:

```sh
npm ci
npm run typecheck
npm run build
npm test
npm start
```

Run clean install and tests with isolated fixture data; production server binds to loopback. Do not disable security checks or silently use an alternate provider just to obtain a running UI.
