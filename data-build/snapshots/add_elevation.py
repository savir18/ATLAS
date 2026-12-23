#!/usr/bin/env python3
"""Adds the average height of each climate cell, from the coarse world terrain, and writes format 2.
Usage: add_elevation.py climate.bin.gz terrain.pmtiles out.bin.gz   (needs numpy and Pillow)"""
import gzip, io, math, os, struct, sys
import numpy as np
from PIL import Image
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "terrain"))
from pmtiles_read import Reader, id_to_zxy

src, terrain, out = sys.argv[1:]
b = gzip.open(src).read()
ver, rows, cols, step, north, n = struct.unpack_from("<HHHffI", b, 4)
assert b[:4] == b"ATCL" and ver == 1
body = b[22:]
idx = np.frombuffer(body, "<u4", n)
r = Reader(terrain)
z = r.max_zoom
total, count = np.zeros(rows * cols), np.zeros(rows * cols)
for tid, data in r.entries((4 ** (z + 1) - 1) // 3):
    tz, x, y = id_to_zxy(tid)
    if tz != z:
        continue
    a = np.asarray(Image.open(io.BytesIO(data)).convert("RGB")).astype("f8")
    e = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    s = e.shape[0]
    lon = ((x + (np.arange(s) + .5) / s) / 2 ** z) * 360 - 180
    lat = np.degrees(np.arctan(np.sinh(np.pi * (1 - 2 * (y + (np.arange(s) + .5) / s) / 2 ** z))))
    c = np.floor((lon + 180) / step).astype(int)
    q = np.floor((north - lat) / step).astype(int)
    ok = (q >= 0) & (q < rows)
    cell = (q[ok][:, None] * cols + c[None, :]).ravel()
    np.add.at(total, cell, e[ok].ravel()); np.add.at(count, cell, 1)
elev = np.where(count > 0, total / np.maximum(count, 1), -32768)
have = elev[idx]
print("cells without height:", int((have == -32768).sum()), "of", n)
with gzip.GzipFile(out, "wb", 9, mtime=0) as f:
    f.write(b"ATCL" + struct.pack("<HHHffI", 2, rows, cols, step, north, n) + body[:n * 4] + np.clip(np.round(have), -32768, 9000).astype("<i2").tobytes() + body[n * 4:])
print(os.path.getsize(out), "bytes")
