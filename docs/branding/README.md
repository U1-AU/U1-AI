# U1-AU · visual identity

The approved blue-indigo U1 monogram is shared by the U1 AI app and business identity. Use the exact square artwork without a subtitle on avatar, app and launch icons. The wider business headers use U1-AU Business & IT.

| Element | Value |
|---|---|
| Obsidian | `#030616` |
| Cobalt | `#1A48DA` |
| Electric blue | `#328EFF` |
| Indigo | `#4E4BDC` |
| Cool silver | `#E7EDFF` |

## Assets

- `u1-ai-banner.gif` — approved 800 × 400 animated GitHub header; `u1-ai-banner.png` — approved static 1280 × 640 fallback.
- `u1-au-avatar.png` — approved static 512 × 512 avatar; `u1-au-avatar.gif` — 384 × 384 looping artwork.
- `u1-au-discord-banner.png` / `.gif` — approved static 960 × 540 and animated 640 × 360 server header.
- [App icon sizes](../../public/brand/) — approved static raster artwork (16 px is a downsample). The generated SVG wrappers contain the same raster for compatibility; this is not a native vector master.
- The Mac menu template and PWA monochrome icon use a traced one-colour accessibility contour of the same mark. The colourful source remains unchanged everywhere else.

The approved GIF is 48 frames, 80 ms per frame, 3.84 s loop. Prefer the static PNG where reduced-motion or account capabilities require it. The app uses the static artwork, respecting existing motion controls; GIFs do not autoplay in every app header. Never stretch, flip, recolour, or add subtitles to the icon.

Regenerate wrappers and native assets with `node --import tsx build-logo.ts && python3 build-brand-assets.py --menu electron && python3 build-icon.py`. The source artwork is checked in; no external generator is required. The community asset verifier `python3 scripts/build-community-brand.py` checks approved bytes instead of recreating the retired ribbon identity.

**GitHub profile name:** U1-AU Business & IT

**GitHub bio:** Australian IT & AI studio | Local-first AI, software engineering and automation. Built for what's next.

**Discord server description:** U1-AU Business & IT | Australian software, local-first AI and automation studio. Project releases, build evidence, research and private collaboration.

**Project description:** U1 AI — local-first assistant, coding workspace, models, specialist agents and automation. Free by default; online connections are opt-in.

Apply these assets only to the owner's intended profile/verified business Discord. Account and server capability limits may prevent animated icons or banners; do not buy a subscription or change server privacy to enable them. Keep private project channels and webhook destinations unchanged.
