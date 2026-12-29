# Persistent notification centre and sound controls

## Implemented
- Bell keeps seven days of up to 200 routing records in renderer-local storage. Only event identifiers, target identifiers, outcome, time, read, dismissed, and snooze state are written; no titles, prompts, result bodies or errors are copied into notification history.
- Recent scheduled results are recovered from the existing local inbox, even if the renderer was closed. Active approvals come directly from the server's inbox. Clear completed cannot dismiss a pending approval. Snooze lasts one hour and resurfaces unread. Completed record tombstones prevent dismissed server results from reappearing during retention.
- Chat and task alerts open their target. A scheduled failure opens the review screen rather than an older successful result; a newer run never masquerades as an old result.
- Master volume, independent interaction/completion/approval/failure/voice controls, quiet hours and urgent approval allowance are exposed in Appearance settings. Voice work suppresses non-voice cues and stops queued routine audio. Master mute stops existing tones.
- Inbox storage corruption or blocked storage no longer breaks its initial load.

## Acceptance boundaries
Five new alert history tests and eleven notification/sound policy tests passed, as part of a 24-test targeted run on Intel macOS with Node 26.15.1. The alert ledger is not a cross-device audit log. Ordinary assistant outcomes are persisted when received by this renderer; historical ordinary chat replies while offline are not backfilled. Pending approvals are not displayed from stale local data until server inbox state arrives. Storage can be unavailable, and completed records can expire or be evicted at the bounded cap. Real native sound, screen-reader interaction, multiple windows, and notification routing through the installed bundle still need manual acceptance. Existing installed app remains unchanged.

## Prior candidate full CI
PR #18 Ubuntu job 162273184569: install, typecheck and production build passed; 326/327 tests passed. The sole failure was a stale assertion expecting “went back” instead of the hardened updater's verified-rollback result. The regression test now checks the exact successful restoration outcome, failed status, original Git revision, clean source and prior project build bytes. On this Mac's restricted executor, updater tests cannot exercise sandbox-exec (Operation not permitted); CI must verify the corrected test. macOS runner was cancelled after the Ubuntu failure.
