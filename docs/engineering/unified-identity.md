# Unified U1 identity (AUD-06, U1-0031)

The current approved blue-indigo raster U1 identity replaces the earlier folded-ribbon geometry on the app header, startup, favicon, phone companion, native app icons and community banners. Existing motion/reduced-motion behavior is retained and the raster is not recoloured. System monochrome templates trace the approved outline solely for accessibility. See [branding](../branding/README.md) for the source assets and regeneration commands.

The fixed 2.1-second overlay and continuous idle logo spark are removed. The inline sidebar mark transitions from loading to ready when application settings arrive, with reduced-motion support; it never covers controls. The native startup shell uses the same mark. This increment does not claim a fully animated cross-window transition or measured native timing.

Three isolated brand tests passed on Node 26.15.1 on macOS x64. Rendered silhouettes at 16, 24 and 32 pixels were visually checked against dark, light and monochrome backgrounds. The generated ICNS was recognised by file and macOS sips (1024x1024); its 18/36 pixel menu PNGs were independently sized and tested. The local SVG-to-raster/iconutil path failed, so generation now rasterises the original polygon and emits a PNG-backed ICNS container. Actual installation, native appearance and full UI evidence remain pending.
