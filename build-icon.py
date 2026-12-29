"""Build the modern PNG-backed macOS ICNS icon from the generated ribbon raster."""
from pathlib import Path
from struct import pack
from subprocess import run
from sys import argv
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parent
output = Path(argv[1]) if len(argv) > 1 else root / 'AppIcon.icns'
with TemporaryDirectory() as tmp:
    tile = Path(tmp) / 'icon.png'
    run(['python3', str(root / 'build-brand-assets.py'), '--app', str(tile)], check=True)
    chunks = []
    # Modern ICNS sizes, including Retina representations. All entries contain PNG.
    for kind, pixels in [('icp4',16),('icp5',32),('icp6',64),('ic07',128),('ic08',256),('ic09',512),('ic10',1024),('ic11',32),('ic12',64),('ic13',256),('ic14',512)]:
        target = Path(tmp) / (kind + '.png')
        run(['sips', '-s', 'format', 'png', '-z', str(pixels), str(pixels), tile, '--out', target], check=True, capture_output=True)
        data = target.read_bytes()
        if not data.startswith(b'\x89PNG\r\n\x1a\n'):
            raise ValueError('Icon representation is not a PNG: '+kind)
        chunks.append(kind.encode('ascii') + pack('>I', len(data)+8) + data)
    body = b''.join(chunks)
    output.write_bytes(b'icns'+pack('>I',len(body)+8)+body)
