# Desktop finish pass – 2 January 2027

Goal: a dependable, direct-install Mac app for personal use and friends, without an App Store submission. Preserve the existing Prism interface, working chat and local profiles; first repair functionality, then polish interaction and presentation. Do not equate a documented requirement, simulated bridge or green unit test with a fully verified real-device feature.

## Workflow references and current evidence

Official public references: [ChatGPT capabilities](https://help.openai.com/en/articles/9260256-chatgpt-capabilities-overview), [ChatGPT projects](https://help.openai.com/en/articles/10169521-projects-in-chatgpt), [Codex agent harness](https://developers.openai.com/blog/codex-as-a-platform), [Codex remote engineering](https://developers.openai.com/blog/mastering-codex-remote-for-engineering), [Claude Code extensions](https://code.claude.com/docs/en/features-overview), [Claude Code permissions](https://code.claude.com/docs/en/how-claude-code-works), [Claude artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them), [Claude projects](https://support.claude.com/en/articles/9519177-how-can-i-create-and-manage-projects). These describe product-level behaviors, not proprietary implementation or a guarantee of identical feature parity.

| Workflow | U1 code / evidence | Remaining real-world acceptance |
| --- | --- | --- |
| One chat, auto-routing, suggested next actions | `src/App.tsx`, `src/lib/smartRouter.ts`, `server/autoSwitch.ts`, `src/components/Composer.tsx`; scoped model approvals, routing, suggestion tests | Exercise local model installation, actual chat, coding and vision on the Mac, including unavailable models and manual choice. |
| Scoped approval and safe execution | `server/agent.ts`, `server/workspace.ts`, `server/routes/chat.ts`; approval policy, file-edit-session, emergency halt tests | Confirm exact tool approvals, no unintended model switch, cancellation, and rollback in a disposable project. |
| Project context, history and memory | `server/store.ts`, `server/routes/conversations.ts`, `server/chatCipher.ts`, `server/backup.ts`; chat, encryption, backup, workspace tests | Test fresh and upgraded sample profiles, project isolation, restore, and multi-window behavior. |
| Code workspace, live tools and artifact previews | Code screen, canvas, terminal, races, evidence passport; targeted test suites | Verify actual external tool execution, preview, file diff and tested deliverable on the Mac. |
| Skills, plugins, connectors and agents | `server/plugins.ts`, `server/connectors.ts`, catalog and scoped permissions tests; reviewable instructions and clear categories | Check each user-installed connector with its own credentials and consent; never claim all integrations are connected by default. |
| Voice, images, companion and device controls | Speech, image, phone and hardware test suites | Physical microphone, camera, TLS pairing, local image provider and GPU/thermal controls need device and permission checks. |
| Updates and delivery | Existing macOS packages for Intel/Apple Silicon; installer policy, updater and build smoke evidence | Fresh package for the approved commit, first launch and upgrade on the owner's Mac, then share a verified direct installer as intended. No App Store submission. |

## This implementation

- A proposed model change waits in the composer. Approve once, allow the exact model within the chat or project, keep the current model, or cancel to recover the draft. Project approval persists locally and can be cleared from the picker. The backend no longer silently replaces a chosen model; code-mode selection remains independent of model approval.
- Shared display labels preserve exact engine IDs for routing and retain model variants. Provider marks have a stable fallback, no wrong-logo flash, and a short reduced-motion-aware entrance.
- Skills and helpers show purpose, origin, state and reviewable plain-text instructions. Native/built-in groups have meaningful icons; no invented provider affiliation.
- Restricted network enumeration no longer breaks hardware diagnostics or phone pairing. Missing LAN information is explicitly unavailable rather than a false indication that no networking exists. Existing host and origin checks stay in place.

The current pass does not add a VPN, publish a new paid binary, install third-party models without choice, or assert that every cloud service or platform feature is equivalent to the reference products.
