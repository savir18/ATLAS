#!/usr/bin/env python3
"""Prepares the map data for the browser build: a shallower base map and a lighter, compressed reference database."""
import argparse, gzip, json, os, shutil, sqlite3, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "terrain"))
import pmtiles_write  # noqa: E402
from pmtiles_read import Reader, id_to_zxy  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--assets", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--maxzoom", type=int, default=6)
a = ap.parse_args()
os.makedirs(a.out, exist_ok=True)

for d in ["data", "glyphs", "sprites", "flags", "licenses", "photos"]:
    if os.path.isdir(os.path.join(a.assets, d)):
        shutil.copytree(os.path.join(a.assets, d), os.path.join(a.out, d), dirs_exist_ok=True)

if not os.path.exists(os.path.join(a.out, "photos", "photos.json")):
    os.makedirs(os.path.join(a.out, "photos"), exist_ok=True)
    open(os.path.join(a.out, "photos", "photos.json"), "w").write("[]")

archives = []
for name, maxz in [("basemap", a.maxzoom), ("terrain", 5), ("districts", 7)]:
    src = os.path.join(a.assets, f"{name}.pmtiles")
    if not os.path.exists(src):
        continue
    dst = os.path.join(a.out, f"{name}.pmtiles")
    r = Reader(src)
    if r.max_zoom <= maxz:
        shutil.copyfile(src, dst)
    else:
        below = (4 ** (maxz + 1) - 1) // 3
        tiles = {id_to_zxy(t): b for t, b in r.entries(below)}
        pmtiles_write.write(dst, tiles, r.tile_type, r.min_zoom, maxz, r.bounds, json.loads(r.metadata()), r.tile_compression)
    archives.append(name)
    print(name, os.path.getsize(dst) // 10**6, "MB")
json.dump(archives, open(os.path.join(a.out, "index.json"), "w"))

# Lookup polygons keep about 100 m of detail to make the first visit quicker.
def coarse(geojson, per_degree):
    def ring(c):
        out = []
        for x, y in c:
            p = [round(round(x * per_degree) / per_degree, 3), round(round(y * per_degree) / per_degree, 3)]
            if not out or p != out[-1]:
                out.append(p)
        return out if len(out) >= 4 else None
    g = json.loads(geojson)
    polys = [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]
    kept = []
    for poly in polys:
        rs = [ring(r) for r in poly]
        if rs[0]:
            kept.append([r for r in rs if r])
    return json.dumps({"type": "MultiPolygon", "coordinates": kept}, separators=(",", ":")) if kept else geojson

tmp = os.path.join(a.out, "reference.sqlite")
shutil.copyfile(os.path.join(a.assets, "reference.sqlite"), tmp)
db = sqlite3.connect(tmp)
db.create_function("coarse", 2, coarse, deterministic=True)
db.execute("PRAGMA journal_mode = OFF")
db.execute("UPDATE admin_geom SET geojson = coarse(geojson, 1000)")
db.commit()
db.execute("VACUUM")
db.close()
with open(tmp, "rb") as f, gzip.GzipFile(tmp + ".gz", "wb", 9, mtime=0) as g:
    shutil.copyfileobj(f, g, 1 << 20)
print("reference", os.path.getsize(tmp) // 10**6, "MB,", os.path.getsize(tmp + ".gz") // 10**6, "MB compressed")
os.remove(tmp)
total = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(a.out) for f in fs)
print("web data", total // 10**6, "MB")
if total > 900 * 10**6:
    sys.exit("too large for GitHub Pages")
