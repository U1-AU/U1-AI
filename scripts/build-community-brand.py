"""Verify that community headers are the exact approved QLED artwork.
The approved kit is raster-only. Do not regenerate a different logo or animation.
"""
from pathlib import Path
from hashlib import sha256

root=Path(__file__).resolve().parents[1]/'docs'/'branding'
approved={'u1-ai-banner.gif': '8b735642bb7a3665bfb988f2b9af50d325c1fefd30bd4e3726982e340197803c', 'u1-ai-banner.png': '3d670ba9c896f672f4b2b509340a6edb7c1739d017ab93896b3645475d047180', 'u1-au-avatar.gif': '65c783eaee56363b44d69855f069592e8c664217d59087e404cda91e762bbd38', 'u1-au-avatar.png': 'd45bbb98625490d42d93d65995eb09ff068c6b0e4cb7a254394bbb1f1be470d6', 'u1-au-avatar.webp': '21e1d36371a34b7057621f85b4b20d97a1a389d0ef90a3c10716cefaa3c0e7eb', 'u1-au-discord-banner.gif': '09728e5d8bbb3df28e8d1f5eddfb58471bba3f03763bed3673b37b3f8ab6d283', 'u1-au-discord-banner.png': 'b47ba006c7a108c257c6152e28155586e7168dc26149ace0853165ef7b866ab2'}
for name,digest in approved.items():
    if sha256((root/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit(f'Approved brand asset differs: {name}')
print('Approved community branding verified.')
