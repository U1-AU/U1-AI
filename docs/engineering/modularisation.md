# Modularisation and safe cleanup (AUD-16)

## Scope and usage audit

- **`src/App.tsx`:** Extracted pure, independently testable helpers into `src/lib/appHelpers.ts` (`viewOf`, `isModelOnline`, `rankSecondOpinionModels`, `cleanTextForSpeech`, `estimateContextTokens`, `formatConversationMarkdown`, `exportFilenameForTitle`, `buildDurableAlerts`, `parseDroppedFiles`), polling/build-stamp/timer effects into `src/lib/useTelemetryPolling.ts`, global keyboard shortcuts into `src/lib/useAppShortcuts.ts`, and the modal/overlay stack into `src/components/AppModals.tsx`.
- **`src/live.css` (4,183 → 1,592 lines):** Split byte-identically at verified top-level (`brace depth = 0`) section boundaries into ordered feature modules imported directly after `src/live.css` in `src/main.tsx`:
  1. `src/live.css` (core living surface, glass, progress, conversation, model picker/tags, voice, widget, system, reduced-motion guard)
  2. `src/styles/panels.css` (Analytics, Library, Canvas, Connectors, Pictures)
  3. `src/styles/workspace.css` (Compare/folders/palette, message actions, logo, Home/Orbit, pulls, composer extras, imports)
  4. `src/styles/activities.css` (Study cards/practice, phones, senses, confirm dialogs, dictation)
  Preserving exact cascade order guarantees zero selector specificity shift and zero visual regression while keeping `prefers-reduced-motion: reduce` intact in `src/live.css`.
- **`docs/discord-sync.md`:** Documented canonical workflow boundaries, synthetic artifact separation, optional local macOS helper behavior, and instant webhook rollback without altering `.github/workflows/discord-sync.yml` or breaking `tests/discord-policy.test.ts`.

## Verification and rollback

- Automated regressions in `tests/modularisation.test.ts` cover all extracted `appHelpers` functions, CSS brace balance across all 4 split stylesheets, exact `src/main.tsx` cascade import ordering, and `docs/discord-sync.md` canonical workflow integrity.
- Existing `tests/brand.test.ts` and `tests/discord-policy.test.ts` remain green without modification.
- Rollback: revert the AUD-16 commit cleanly; no storage schema, API contract, or user data format changes were introduced.
