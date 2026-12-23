#!/usr/bin/env python3
"""Packs the tile stream written by build_districts.mjs into a .pmtiles archive."""
import os, struct, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "terrain"))
import pmtiles_write
src, dst = sys.argv[1:]
tiles, b, i = {}, open(src, "rb").read(), 0
while i < len(b):
    z, x, y, n = struct.unpack_from("<BIII", b, i)
    tiles[(z, x, y)] = b[i + 13:i + 13 + n]
    i += 13 + n
zs = [t[0] for t in tiles]
pmtiles_write.write(dst, tiles, 1, min(zs), max(zs), [-180, -85, 180, 85], {"vector_layers": [{"id": "districts", "fields": {"code": "String", "name": "String", "iso2": "String"}}], "attribution": "geoBoundaries"}, 2)
print(len(tiles), "tiles", os.path.getsize(dst) // 10**6, "MB")
