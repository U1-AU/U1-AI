# Core beta engineering ledger

## Baseline

Default-branch baseline is `6e0fd61`. The separate downloads, hooks and updater changes from [PR #3](https://github.com/U1-AU/U1-AI/pull/3) are included. In [the baseline CI run](https://github.com/U1-AU/U1-AI/actions/runs/52284224703), macOS passed and Ubuntu failed one test. The Linux fixture expected an executable plugin hook to run despite the sandbox policy. The published default branch had no tagged GitHub release. Draft PRs #1 and #2 contain evidence and workspace changes, including the code used to encrypt the installed Mac profile. This branch brings over the data protection slice without importing those drafts wholesale.

The installed Mac profile was verified at `aa917ea`. Its live chat content decrypted successfully and matched its rollback snapshot. Keep that installation and its Keychain entry until a compatible successor is reviewed. Repository development and tests use isolated profiles.

## Capability and acceptance

| Requirement | Status | Owned code and dependency | Acceptance evidence |
| --- | --- | --- | --- |
| U1-0003 Repository audit | Partial | GitHub Actions, React and Vite frontend, Express service, SQLite, Electron | Current branch, prior PRs, release presence and failing test identified. Audit remaining surfaces before activating them. |
| U1-0113, U1-0114, U1-0133 Chat protection | Implemented for default installed macOS profile | `server/chatCipher.ts`, `server/chats.ts`, login Keychain | Migrate legacy rows transactionally, remove plaintext from active SQLite and WAL, reopen with original key, refuse missing or invalid keys. Metadata and non-chat files remain subject to disk protection. |
| U1-0135, U1-0138, U1-0162 Restore safety | Implemented for local profiles | `server/backup.ts`, `server/restore.ts`, `install-app.sh` | Validate before publishing, keep any already pending restore, restore portable encrypted exports under a different profile, and verify the installer rollback copy before replacing the app. |
| U1-0123, U1-0130 Sandbox and hooks | Platform gated | `server/hooks.ts`, `tests/plugins.test.ts` | Confirm hooks run only when supported sandboxing is available. Non-executable skills continue to work. |
| U1-0168 Update compatibility | Partial | `server/upkeep.ts`, version in `package.json` | Block candidates with an incompatible encrypted-chat format before verification and installation. The declaration checks compatibility for trusted releases. It does not authenticate candidates. |
| Evidence Passport | Implemented for model races | `server/races.ts`, `server/passport.ts`, and the Code workspace | Compare original and candidate checks. Export hashes and measured results while omitting prompts, commands, logs, and source text. Independent acceptance tests remain an open requirement. |
| U1-0607–0610 Durable execution | Partial | SQLite scheduler and receipts in `server/studio.ts` and `server/taskReceipts.ts` | Save task claims and outcomes atomically. Recover saved replies or mark interrupted without replay. Review run history in Scheduled tasks. Distributed leases and recovery for arbitrary external side effects remain future work. |
| Model inventory | Implemented | Models UI, local engine inventory and management routes | Keep listed models visible regardless of name. Separate chat eligibility by runtime capability. Refuse deletion and destructive rename. |
| U1-0009, U1-0021, U1-0024 Automatic model setup | Partial | Setup route and download queue | Setup runs a short local-only inference check before selecting an installed Ollama model. Downloads leave the current selection in place. Exact artifact verification and automatic post-download activation remain open. |
| U1-0594, U1-0629 Benchmarks | Planned | Existing usage study and evidence drafts | Establish reproducible fixtures and report success, elapsed time and cost. Benchmark comparisons require parity of conditions. |

Unlisted entries remain unassessed in the [requirement index](requirements.md). This milestone has no region-specific service dependencies. The desktop privacy guarantees apply to the tested macOS installation and do not extend to every desktop or mobile platform.

## Design decision and threat model

The desktop application starts a local service. The service asks the login Keychain for a chat key, then seals each chat body with authenticated encryption before writing it to SQLite. The encryption binds records to their IDs. The local service decrypts for the authenticated interface. Portable exports put chat records inside the password-encrypted archive and omit the machine key. Import stages data in a private directory and publishes the restore only when preparation succeeds.

| Risk | Control and limit |
| --- | --- |
| A copied SQLite or WAL file exposes chat text | Encrypt bodies and compact the active database after migrating. IDs and timestamps remain visible. Historical snapshots can contain plaintext. |
| Missing Keychain or tampered ciphertext | The encrypted profile stops when it cannot authenticate a record. An isolated development profile can open legacy plaintext databases. |
| Restore fails halfway through preparation | An incomplete staging folder has no effect on the live profile. A pending restore is preserved until explicitly cancelled. |
| Incompatible update replaces the desktop build | Require the supported format declaration. Packages still need trusted provenance and review. Older installed updaters predate this gate. |
| Another process has full access as the signed-in user | Keychain and file permissions are protections at rest. They are not a boundary against a compromised running session. |

## Verify and recover

Run `npm ci`, `npm run typecheck`, `npm run build` and `npm test` in an isolated checkout. For a manual app upgrade, use a test profile with sample chats first. Take a password-encrypted export and retain the verified installer snapshot. Restore on a sample destination, reopen it and compare chats and settings. To roll back to a build that predates encryption, restore the matching pre-migration snapshot. Keep the newer encrypted profile and its Keychain entry for forward recovery.

## Next release gates

Restore CI on Linux and macOS, review the data safety branch, and test a release candidate in a clean sample profile before merging. Port the remaining workspace changes in separate reviewed slices. Prioritize durable task receipts before adding unattended capabilities. Validate permissions, regions and provider terms before enabling any specialist or paid workflow.
