"""Rasterize the generated ribbon for menu-bar and macOS app icons without external SVG tools."""
import math
import re
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent
POINTS = [(float(x), float(y)) for x, y in re.findall(r'[ML](-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)', (ROOT / 'public/u1-monochrome.svg').read_text())]


def mask(size, points, sample=4):
    """Even-odd scanline coverage, with supersampling for small silhouettes."""
    edges = list(zip(points, points[1:] + points[:1]))
    coverage = bytearray(size * size)
    for y in range(size * sample):
        at = (y + .5) / sample
        crossings = sorted(x1 + (at-y1) * (x2-x1)/(y2-y1) for (x1,y1),(x2,y2) in edges if min(y1,y2) <= at < max(y1,y2))
        for left, right in zip(crossings[::2], crossings[1::2]):
            first = max(0, math.ceil(left*sample-.5))
            end = min(size*sample, math.ceil(right*sample-.5))
            for x in range(first, end):
                coverage[(y//sample)*size+x//sample] += 1
    return [round(c*255/(sample*sample)) for c in coverage]


def png(path, size, pixels):
    def chunk(name, data):
        return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name+data) & 0xffffffff)
    rows = b''.join(b'\0'+pixels[y*size*4:(y+1)*size*4] for y in range(size))
    path.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>2I5B', size,size,8,6,0,0,0)) + chunk(b'IDAT', zlib.compress(rows,9)) + chunk(b'IEND',b''))


def menu_icon(path, size):
    coverage = mask(size, [(x*size/64,y*size/64) for x,y in POINTS])
    png(path,size,bytes(v for alpha in coverage for v in (0,0,0,alpha)))


def app_icon(path, size=1024):
    scale = size/512
    coverage = mask(size, [((94+x*5)*scale,(94+y*5)*scale) for x,y in POINTS], sample=2)
    pixels = bytearray(size*size*4)
    for y in range(size):
        t = min(1,max(0,(y/scale-35)/442))
        bg = [round(a+(b-a)*t) for a,b in zip((30,32,44),(8,9,13))]
        fg = [round(a+(b-a)*t) for a,b in zip((214,198,255),(61,170,255))]
        for x in range(size):
            xx,yy = (x+.5)/scale,(y+.5)/scale
            dx,dy = max(abs(xx-256)-120,0),max(abs(yy-256)-120,0)
            inside = min(1,max(0,(101-math.hypot(dx,dy))*scale+.5))
            a = coverage[y*size+x]/255
            i = (y*size+x)*4
            pixels[i:i+4] = bytes([round(b+(f-b)*a) for b,f in zip(bg,fg)]+[round(255*inside)])
    png(path,size,pixels)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--app', type=Path)
    parser.add_argument('--menu', type=Path)
    args = parser.parse_args()
    if args.app:
        app_icon(args.app)
    if args.menu:
        menu_icon(args.menu / 'menubarTemplate.png',18)
        menu_icon(args.menu / 'menubarTemplate@2x.png',36)
