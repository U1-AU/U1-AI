# Closed beta acceptance — U1 AI

This is a local acceptance checklist, not a public beta release or a promise of readiness. The beta request site collects applications only. It is not a software-distribution link or a diagnostic upload form.

## Fresh isolated profile

Run the exact candidate build in a new synthetic profile, on each target platform:

- Verify signed or otherwise owner-verified installer provenance and checksum before installing. Confirm the package matches the approved source/build; don't use old public rolling downloads for private beta.
- First launch with no local model and no network: hardware findings should load, the setup screen must offer a retry and a model-free escape if findings fail, and ordinary chat must not pretend it can answer without an available model.
- Local hardware benchmark and launch health appear automatically; distinguish hardware measurement from a model benchmark. If the benchmark has not run, say so.
- Optional OpenRouter authorization is a separate action in Models → OpenRouter. Authorize an account only when requested; individual model eligibility and the connection toggle are separate from existing model-change approval. Never silently enable paid access or online connections. When offline, local tools remain available and remote requests fail closed.
- At desktop and narrow window sizes, keyboard controls, approval cards, alerts, and setup buttons remain reachable. Verify reduced motion, high contrast, and the native platform title-bar and permission dialogs on real hardware.
- Exercise one rejected and one approved model/tool action with fictional input. A new action must not inherit broader authorization; local-only project context may not leave the computer.
- Test restart after interrupting chat/task with synthetic data. No duplicate action or phantom completion. Export an encrypted backup before testing an update or rollback; retain the prior verified installer and matching profile snapshot. Do not overwrite encrypted data with an older incompatible build.
- Only perform update/recovery on an isolated profile and a verified private artifact; distinguish a ready download from an installed update. Confirm the installed build and ability to reopen the same synthetic chats. Test rejection, unavailable update, corrupt package, and rollback before inviting testers.

## Private support

Open Settings → System → Automatic health monitor → Export sanitised diagnostics. The manual file contains only the existing bounded build and numeric health fields. Review before sending it to the verified private support contact provided by the beta owner. Do not upload it to the beta application site or post it publicly.

Do not share raw logs, chats, screenshots containing personal data, paths, API keys, GitHub tokens or the owner's credentials. Owner/developer GitHub diagnostic reporting is optional, advanced, explicitly consented and separate from tester feedback. Previously configured reporting remains the owner's choice; only a repository owner or authorised developer should configure their own dedicated credential and check who can see its destination.

## Evidence and outstanding checks

- `scripts/check-beta-first-run.mjs` starts a real built application with an isolated profile, network blocked and no local model. It exercises synthetic setup-failure retry and skip, the dedicated OpenRouter landing, no phantom ordinary chat, measured local benchmark, and sanitized diagnostics/manual owner disclosure.
- `tests/beta-feedback.test.ts` validates the server attachment's exact permitted fields and confirms explicit owner reporting remains independent of the export.
- Run full typecheck, build, tests and dependency audit against the exact combined candidate tree. Hosted native builds/smoke and real Mac/Windows installation, update/recovery, provider consent, and device permissions are separate gates. A Chromium browser using a Mac user agent is not native acceptance.
- Keep source access, distribution artifacts and private feedback restricted to their intended audiences. Do not publish a beta release before the owner separately approves distribution.
