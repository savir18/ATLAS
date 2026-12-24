#!/usr/bin/env python3
"""Print asset sizes, write manifest.json, and fail if over budget."""
import argparse, hashlib, json, os, sys

BUDGET_MB = {"basemap.pmtiles": 800, "terrain.pmtiles": 150, "reference.sqlite": 140, "districts.pmtiles": 60, "data": 40, "glyphs": 25, "sprites": 2, "photos": 300, "licenses": 1}
TOTAL_MB = 1200

def size(p):
    if os.path.isdir(p):
        return sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(p) for f in fs)
    return os.path.getsize(p) if os.path.exists(p) else 0

def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    return h.hexdigest()

ap = argparse.ArgumentParser()
ap.add_argument("--assets", default="../assets")
a = ap.parse_args()
rows, total, fail = [], 0, False
for name, budget in BUDGET_MB.items():
    p = os.path.join(a.assets, name)
    s = size(p)
    total += s
    over = s > budget * 1e6
    fail |= over
    rows.append({"asset": name, "bytes": s, "budget_mb": budget, "sha256": sha(p) if os.path.isfile(p) else None, "over": over})
print(f"{'asset':<20}{'size MB':>10}{'budget MB':>11}")
for r in rows:
    print(f"{r['asset']:<20}{r['bytes']/1e6:>10.1f}{r['budget_mb']:>11}{'  OVER' if r['over'] else ''}")
print(f"{'TOTAL':<20}{total/1e6:>10.1f}{TOTAL_MB:>11}")
fail |= total > TOTAL_MB * 1e6
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "manifest.json"), "w") as f:
    json.dump({"assets": rows, "total_bytes": total}, f, indent=2)
sys.exit(1 if fail else 0)
