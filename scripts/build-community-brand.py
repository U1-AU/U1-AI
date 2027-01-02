"""Verify that community headers are the exact approved Aerospace artwork.
The approved kit is raster-only. Do not regenerate a different logo or animation.
"""
from pathlib import Path
from hashlib import sha256

root=Path(__file__).resolve().parents[1]/'docs'/'branding'
approved={'u1-ai-banner.gif': '7bd09a11cb6317fbfc1a03f6184b3d87b9cd312e96937f31edf8614a9c860e1f', 'u1-ai-banner.png': 'dffac4dc0d4bb919201bdf0c2b438c774c94e6009c19ef2cd76ebcbff38a9b35', 'u1-au-avatar.gif': '6692d49dfaa789505649d569ed966dfe8dbff43aaef2b06967725f5668f07f8b', 'u1-au-avatar.png': '89438891f7666f1e843eb955a093efd87124de156b2478a3783ef87a5797dd4e', 'u1-au-avatar.webp': 'f16499ec4232cb46fbc5f4670d1f6d94333f9c0a09d1b3c083d2e30c66c0003f', 'u1-au-discord-banner.gif': '48cfc7c6033b14eeb303abba888c911779300e89dab8cef21f74218c05216461', 'u1-au-discord-banner.png': '799b844ff271579c0e681babbe6bf92d8c6b34fb99cbd8af50e44751c299dda2'}
for name,digest in approved.items():
    if sha256((root/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit(f'Approved brand asset differs: {name}')
print('Approved community branding verified.')
