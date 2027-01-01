# U1 Prism

The look of U1 AI from version 2. This note is the brief for anyone changing a screen.

## The idea

U1 is a prism. Its light has three colours, and each one means something:

| Colour | Token | Means |
| --- | --- | --- |
| Iris (violet) | `--iris` | U1 is thinking: reading, answering, the main action |
| Aqua (teal) | `--aqua` | U1 is working or done: a tool runs, a download moves, a result is ready |
| Ember (amber) | `--ember` | You: something waits for your yes, a warning |

Everything else is ink and glass, so those three colours always carry news. Never use them as decoration.
`--spectrum` (iris to aqua) is for the one primary moment on a screen at most. `--prism` is the conic ring used by `.prism-edge` for the one thing that is alive.

## Type

- `--font-display` Bricolage Grotesque: page titles, the greeting and big numbers only. Use the `.display` class.
- `--font-ui` Geist: everything else.
- `--font-num` Geist Mono: numbers that change (`.num`). Not for labels.
- Sentence case everywhere. No all-caps labels, no eyebrow labels above headings.
- Sizes: `--text-xs` 11.5, `--text-s` 12.5, `--text-m` 13.5, `--text-l` 15, `--text-xl` 19, `--text-2xl` 26.

## Surfaces and space

- The window is ink (`--ink`) with the living field (`.u1-field`) under everything.
- The sidebar stands on the field. The page is a glass island (`main`), 10px from the edges.
- Cards are `Panel` from `src/ui` (class `.ui-panel`): radius `--radius-l`, `--glass-edge` and `--card-shadow`. Do not invent other card styles.
- Lines: `--line`, stronger `--line-strong`. Text: `--text`, `--text-2`, `--text-3`.
- Radius: `--radius-s` 9, `--radius-m` 13, `--radius-l` 20, `--radius-xl` 28.

## Parts

Use these from `src/ui/index.tsx` before writing new markup: `Panel`, `Badge`, `Stat`, `Ring`, `Sparkline`, `Tabs`, `Toggle`, `Empty`, `PageHead`. Buttons are `.btn`, `.btn.primary`, `.btn.quiet`, `.btn.danger`; links are `.link`. Logos are `BrandIcon` from `src/components/BrandIcon.tsx`.

## Motion

- One orchestrated entrance per screen (a short stagger as it opens). Hover gets colour and light, not bouncing.
- Motion that answers the person (open, expand, confirm, pick a tab) uses `--spring` or framer-motion springs (stiffness about 420 to 520, damping 30 to 38).
- Anything live (answering, running, downloading) may move continuously, and only while it is live.
- Respect reduced motion: framer-motion follows `MotionConfig`; CSS animations must stop under `:root[data-reduced-motion='true']` and `@media (prefers-reduced-motion: reduce)`.

## Code

- No inline `style={{...}}` objects for looks. Put the look in the area's sheet under `src/styles/prism/`, named by what it is.
- Every area has one sheet. Light theme rules for that area go at the end of the same sheet, under `:root[data-theme='light']`.
- Keep files focused: split a component past about 600 lines into parts in a folder.
- Words in the interface: plain, short, what a person would say. Name things by what they do for the person.
