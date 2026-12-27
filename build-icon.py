"""Build macOS icon sizes from the same SVG as the local web app."""
from pathlib import Path
from subprocess import run
from sys import argv
from tempfile import TemporaryDirectory

root = Path(__file__).resolve().parent
output = Path(argv[1]) if len(argv) > 1 else root / 'AppIcon.icns'
with TemporaryDirectory() as tmp:
    mark = (root / 'public/u1-mark.svg').read_text().split('>', 1)[1].split('</svg>')[0]
    tile = Path(tmp) / 'icon.svg'
    tile.write_text(f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="1024" height="1024">
    <defs><linearGradient id="bg" x2="0" y2="1"><stop stop-color="#272139"/><stop offset="1" stop-color="#090810"/></linearGradient></defs>
    <rect x="35" y="35" width="442" height="442" rx="101" fill="url(#bg)" stroke="#635682" stroke-width="3"/>
    <g transform="translate(94 94) scale(5)">{mark}</g></svg>""")
    icons = Path(tmp) / 'U1.iconset'
    icons.mkdir()
    for size in (16, 32, 128, 256, 512):
        for scale in (1, 2):
            suffix = '@2x' if scale == 2 else ''
            target = icons / f'icon_{size}x{size}{suffix}.png'
            pixels = str(size * scale)
            run(['sips', '-s', 'format', 'png', '-z', pixels, pixels,
                 tile, '--out', target], check=True, capture_output=True)
    run(['iconutil', '-c', 'icns', icons, '-o', output], check=True)
