#!/usr/bin/env python3
"""Synthetic Terrarium DEM pack (a 5,900 m cone around Kilimanjaro) for tests."""
import math, struct, sys, zlib, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pmtiles_write import write

SIZE = 512  # the same as the real packs; mixed sizes break the seams between tiles
PEAK = (-3.0758, 37.3533)


def png(rgb_rows):
    raw = b"".join(b"\x00" + bytes(r) for r in rgb_rows)
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")


def elev(lat, lon):
    d = math.hypot(lat - PEAK[0], (lon - PEAK[1]) * math.cos(math.radians(lat)))
    return max(0.0, 4995 * math.exp(-(d / 0.35) ** 2) + 900 * math.exp(-(d / 2.5) ** 2))


def tile(z, x, y):
    n = 2 ** z
    rows = []
    for py in range(SIZE):
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + (py + 0.5) / SIZE) / n))))
        row = bytearray()
        for px in range(SIZE):
            lon = (x + (px + 0.5) / SIZE) / n * 360 - 180
            v = round(elev(lat, lon)) + 32768
            r = int(v // 256)
            g = int(v % 256)
            b = int((v - math.floor(v)) * 256)
            row += bytes([r, g, b])
        rows.append(row)
    return png(rows)


def main(out):
    bounds = [36.2, -4.2, 38.6, -2.0]
    tiles = {}
    for z in range(0, 9):
        n = 2 ** z
        x0 = int((bounds[0] + 180) / 360 * n)
        x1 = int((bounds[2] + 180) / 360 * n)
        y_of = lambda lat: int((1 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2 * n)
        for x in range(x0, x1 + 1):
            for y in range(y_of(bounds[3]), y_of(bounds[1]) + 1):
                tiles[(z, x, y)] = tile(z, x, y)
    write(out, tiles, 2, 0, 8, bounds, {"name": "test-kilimanjaro", "encoding": "terrarium"})
    print(f"{out}: {len(tiles)} tiles, {os.path.getsize(out) // 1024} KB")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "test-kilimanjaro.pmtiles")
