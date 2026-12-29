# Accessible appearance and truthful task outcomes

## Scope
- App theme settings retain the person's preference, but system reduced motion and increased contrast always take precedence.
- Desktop and phone styles provide increased contrast, visible focus, and reduced animation. Desktop Halo and Orbit canvases stop recurring frames when hidden or off-screen; reduced motion redraws static state only.
- Terminal events are deduplicated per followed turn, including reconnects. A canonical done snapshot supersedes its preliminary error; a standalone error is delivered at the end of the stream. Stops and interruptions do not announce success. Only a genuinely finished answer triggers completion preview, voice, suggestions, and learning.
- Approval OS notifications use urgent priority, subject to notification preferences. Scheduled task alerts open their exact task/result. Notification constructor failure cannot break the AI stream.

## Evidence and boundaries
Seven isolated tests passed on Intel macOS with Node 26.15.1: four appearance/lifecycle checks and three turn-outcome checks. Contrast checks cover selected semantic tokens, not every visual state. Actual assistive technology, native notification clicks, live turn reconnect, phone layout and GPU idle profile remain acceptance tasks. Deduplication is per followed stream, not persistent notification history across app restarts.

The existing Desktop U1 Ai.app was installed from clean commit 32d0735dc485c23579bc984c747fc01afa9fe094 with a native Electron executable and macOS icon. Its ad-hoc code signature verified; native UI launch has not been confirmed in this environment. This source change does not replace that installed app.
