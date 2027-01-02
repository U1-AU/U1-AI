# U1-AU · visual identity

The approved single-wave Aerospace U1 mark is shared by U1 AI and U1-AU Business & IT. The app uses the **transparent** mark without a subtitle. Native install icons use the approved transparent square avatar; only iOS AppIcon is composited onto midnight to meet platform opacity requirements. Business banners keep their approved studio copy; product headers say U1 AI.

| Element | Value |
|---|---|
| Midnight | `#050917` |
| Sapphire | `#1046FF` |
| Electric blue | `#2486FF` |
| Silver | `#EAF1FF` |

## Assets

- `u1-ai-banner.gif` / `.png` — approved 1100 × 360 GitHub product header and static alternative.
- `u1-au-avatar.png` / `.gif` — approved transparent 512 × 512 avatar; WebP is also provided.
- `u1-au-discord-banner.png` / `.gif` — approved 960 × 540 business server header.
- [App mark and native icon sizes](../../public/brand/) — the exact transparent raster and 96-frame/33 ms animated WebP masters, derived transparent square UI canvases and one finite 128px welcome animation, plus native app icon sizes derived from the approved transparent avatar. The generated SVG wrappers contain the transparent raster for compatibility, not a native vector master.
- Mac menu and PWA monochrome system glyphs are a one-colour trace of the approved shape, with negative separation for legibility.

Prefer static PNG where reduced-motion or account capabilities require it. Only the welcome mark plays one compact local 30fps wave and falls back to the static transparent mark after about 3.2 seconds, or immediately on reduced motion, calm mode, or hidden document. Other marks stay static; do not autoplay community GIFs across app headers. Never stretch, flip, recolour or add subtitles to the mark.

Regenerate checked-in derivatives with `python3 scripts/prepare-qled-brand.py` (Pillow required only when regenerating), then `node --import tsx build-logo.ts && python3 build-brand-assets.py --menu electron && python3 build-icon.py`. Package builds use static assets without needing Pillow. Verify the exact approved community artwork with `python3 scripts/build-community-brand.py`.

**GitHub profile name:** U1-AU Business & IT

**GitHub bio:** Australian IT & AI studio | Local-first AI, software engineering and automation. Built for what's next.

**Discord server description:** U1-AU Business & IT | Australian software, local-first AI and automation studio. Project releases, build evidence, research and private collaboration.

**Project description:** U1 AI — local-first assistant, coding workspace, models, specialist agents and automation. Free by default; online connections are opt-in.

Apply these assets only to the owner's intended profile/verified business Discord. Account and server capability limits may prevent animated icons or banners; do not buy a subscription or change server privacy to enable them. Keep private project channels and webhook destinations unchanged.
