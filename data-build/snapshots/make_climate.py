#!/usr/bin/env python3
"""Averages CHELSA V2.1 climatologies (1981-2010, CC BY 4.0) onto a 0.25 degree land grid.

Run by .github/workflows/snapshot.yml, not by the normal build: the source is several GB.
Output climate.bin.gz: 'ATCL' u16 version, u16 rows, u16 cols, f32 step, f32 north, u32 n, then per land cell
u32 index, 12 x i8 day high (half degrees C), 12 x i8 night low, 12 x u8 rain (round(6*sqrt(mm))).
"""
import gzip, json, os, struct, subprocess, sys
import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.features import rasterize
from rasterio.transform import from_origin

BASES = [
    "https://os.zhdk.cloud.switch.ch/chelsav2/GLOBAL/climatologies/1981-2010/{v}/CHELSA_{v}_{m:02d}_1981-2010_V.2.1.tif",
    "https://os.unil.cloud.switch.ch/chelsa02/chelsa/global/climatologies/{v}/1981-2010/CHELSA_{v}_{m:02d}_1981-2010_V.2.1.tif",
    "https://os.zhdk.cloud.switch.ch/envicloud/chelsa/chelsa_V2/GLOBAL/climatologies/1981-2010/{v}/CHELSA_{v}_{m:02d}_1981-2010_V.2.1.tif",
]
STEP, NORTH, ROWS, COLS = 0.25, 84.0, 576, 1440  # 84N to 60S


def fetch(v, m):
    for b in BASES:
        u = b.format(v=v, m=m)
        if subprocess.run(["curl", "-sfL", "--retry", "3", "-o", "/tmp/c.tif", u]).returncode == 0:
            return u
    sys.exit(f"no source for {v} {m}")


def grid(v, m):
    u = fetch(v, m)
    with rasterio.open("/tmp/c.tif") as src:
        win = rasterio.windows.from_bounds(-180, NORTH - ROWS * STEP, 180, NORTH, src.transform)
        a = src.read(1, window=win, out_shape=(ROWS, COLS), resampling=Resampling.average, boundless=False, masked=True).astype("f8")
        scale, off = src.scales[0], src.offsets[0]
    a = a.filled(np.nan)
    if scale != 1 or off != 0:
        a = a * scale + off
    if v != "pr":
        if np.nanmedian(a) > 1000: a = a / 10 - 273.15
        elif np.nanmedian(a) > 150: a = a - 273.15
    elif scale == 1:
        a = a * 0.1
    print(v, m, u.split("/")[2], round(float(np.nanmin(a)), 1), round(float(np.nanmax(a)), 1), flush=True)
    return a


def main(admin0, out):
    shapes = [f["geometry"] for f in json.load(open(admin0))["features"] if f["geometry"]]
    land = rasterize(shapes, out_shape=(ROWS, COLS), transform=from_origin(-180, NORTH, STEP, STEP), all_touched=True, dtype="u1") > 0
    hi = np.stack([grid("tasmax", m) for m in range(1, 13)])
    lo = np.stack([grid("tasmin", m) for m in range(1, 13)])
    pr = np.stack([grid("pr", m) for m in range(1, 13)])
    ok = land & np.isfinite(hi).all(0) & np.isfinite(lo).all(0) & np.isfinite(pr).all(0)

    def at(lat, lon): return int((NORTH - lat) / STEP), int((lon + 180) / STEP)
    checks = [("Delhi May high", hi, 28.61, 77.21, 5, 37, 43), ("London Jan high", hi, 51.51, -0.13, 1, 5, 10), ("Mumbai Jul rain", pr, 19.2, 73.0, 7, 500, 1200), ("Cairo Jul rain", pr, 30.0, 31.2, 7, 0, 5), ("Sydney Jul low", lo, -33.8, 150.9, 7, 3, 11)]
    bad = 0
    for name, g, la, lo_, m, a, b in checks:
        r, c = at(la, lo_); v = g[m - 1, r, c]; print(name, round(float(v), 1)); bad += not (a <= v <= b)
    if bad: sys.exit("climate values look wrong")
    idx = np.flatnonzero(ok.ravel())
    q = lambda g: np.clip(np.round(g.reshape(12, -1)[:, idx] * 2), -127, 127).astype("i1").T
    p = np.clip(np.round(6 * np.sqrt(np.maximum(pr.reshape(12, -1)[:, idx], 0))), 0, 255).astype("u1").T
    body = idx.astype("<u4").tobytes() + q(hi).tobytes() + q(lo).tobytes() + p.tobytes()
    with gzip.GzipFile(out, "wb", 9, mtime=0) as f:
        f.write(b"ATCL" + struct.pack("<HHHffI", 1, ROWS, COLS, STEP, NORTH, len(idx)) + body)
    print(len(idx), "cells", os.path.getsize(out), "bytes")


main(sys.argv[1], sys.argv[2])
