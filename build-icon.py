"""Build macOS ICNS from the approved checked-in square PNG variants; no external resizer."""
from pathlib import Path
from struct import pack, unpack
from sys import argv

root = Path(__file__).resolve().parent
output = Path(argv[1]) if len(argv) > 1 else root / 'AppIcon.icns'
chunks = []
for kind, pixels in [('icp4',16),('icp5',32),('icp6',64),('ic07',128),('ic08',256),('ic09',512),('ic10',1024),('ic11',32),('ic12',64),('ic13',256),('ic14',512)]:
    data = (root / 'public' / 'brand' / f'u1-icon-{pixels}.png').read_bytes()
    if not data.startswith(b'\x89PNG\r\n\x1a\n') or unpack('>II',data[16:24])!=(pixels,pixels):
        raise ValueError('Invalid approved icon representation: '+kind)
    chunks.append(kind.encode('ascii')+pack('>I',len(data)+8)+data)
body=b''.join(chunks)
output.write_bytes(b'icns'+pack('>I',len(body)+8)+body)
