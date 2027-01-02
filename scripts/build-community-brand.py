"""Verify that community headers are the exact approved blue-indigo artwork.
The approved kit is raster-only. Do not regenerate a different logo or animation.
"""
from pathlib import Path
from hashlib import sha256

root=Path(__file__).resolve().parents[1]/'docs'/'branding'
approved={'u1-ai-banner.gif': '462d244ebc6352b7dabe6fe2e68fd00140f695f82403a4219dcec7f7f8af5941', 'u1-ai-banner.png': '26a2d0ff68f74a48720ace7116b32b57f30d180af7c24640d2ce4f1839b1a8f0', 'u1-au-avatar.gif': 'c6e931ec3197ed5bcc095624d08d92c2310090bbae553e13ed21201208c4e23a', 'u1-au-avatar.png': '3836d738d8046781fce1b6c2fbba273dc124166db74601e50dfdc666b47cefd6', 'u1-au-discord-banner.gif': '047254a8e9e12bd623bae62a836beca8bef806111d3bc1934e84a63541eb8bdf', 'u1-au-discord-banner.png': '49db78cbb03bdc462f8f6d06665e8f1f79ce48efda70c180eb0e6b8bdba301ac'}
for name,digest in approved.items():
    if sha256((root/name).read_bytes()).hexdigest()!=digest:
        raise SystemExit(f'Approved brand asset differs: {name}')
print('Approved community branding verified.')
