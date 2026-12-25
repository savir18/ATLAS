#!/usr/bin/env python3
"""Prepares the map data for the browser build: a shallower base map, a compressed reference database in
parts that load when they are needed, and what a phone needs to install the site and open it offline."""
import argparse, gzip, hashlib, json, os, re, shutil, sqlite3, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "terrain"))
import pmtiles_write  # noqa: E402
from pmtiles_read import Reader, id_to_zxy  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("--assets", required=True)
ap.add_argument("--out", required=True)
ap.add_argument("--maxzoom", type=int, default=7)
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

def pack(path):
    with open(path, "rb") as f, gzip.GzipFile(filename="", fileobj=open(path + ".gz", "wb"), mode="wb", compresslevel=9, mtime=0) as g:
        shutil.copyfileobj(f, g, 1 << 20)
    print(os.path.basename(path), os.path.getsize(path) // 10**6, "MB,", round(os.path.getsize(path + ".gz") / 10**6, 1), "MB compressed")
    os.remove(path)

# The same division as src/web/parts.ts.
PARTS = {
    "geom": r"admin_(geom|rtree)",
    "search": r"cities_tri",
    "districts": r"district_(geom|rtree)",
    "peaks": r"peaks(_fts|_rtree)?",
}
part_of = lambda name: next((p for p, rx in PARTS.items() if re.fullmatch(rx, name)), None)

full = os.path.join(a.out, "full.sqlite")
shutil.copyfile(os.path.join(a.assets, "reference.sqlite"), full)
for part in [None, *PARTS]:
    path = os.path.join(a.out, "reference.sqlite" if part is None else f"reference-{part}.sqlite")
    shutil.copyfile(full, path)
    db = sqlite3.connect(path)
    db.create_function("coarse", 2, coarse, deterministic=True)
    db.execute("PRAGMA journal_mode = OFF")
    if part == "geom":
        db.execute("UPDATE admin_geom SET geojson = coarse(geojson, 1000)")
    virtual = [n for (n,) in db.execute("SELECT name FROM sqlite_master WHERE sql LIKE 'CREATE VIRTUAL TABLE%'")]
    for v in virtual:
        if part_of(v) != part:
            db.execute(f'DROP TABLE "{v}"')
    shadow = tuple(v + "_" for v in virtual)
    for (n,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").fetchall():
        if n not in virtual and not n.startswith(shadow) and part_of(n) != part:
            db.execute(f'DROP TABLE "{n}"')
    if part is None:  # starting letters are found without their own index, a little slower
        rows = db.execute("SELECT geonameid, search_text FROM cities").fetchall()
        db.execute("DROP TABLE cities_fts")
        db.execute("CREATE VIRTUAL TABLE cities_fts USING fts5(search_text, content='', tokenize='unicode61 remove_diacritics 2')")
        db.executemany("INSERT INTO cities_fts(rowid, search_text) VALUES (?, ?)", rows)
        db.execute("INSERT INTO cities_fts(cities_fts) VALUES ('optimize')")
    db.commit()
    db.execute("VACUUM")
    db.close()
    pack(path)
os.remove(full)
pack(os.path.join(a.out, "data", "climate.bin"))

# A fingerprint in the folder's name lets browsers keep the data for good and notice when it changes.
h = hashlib.sha256()
size = 0
for d, dirs, files in os.walk(a.out):
    dirs.sort()
    for f in sorted(files):
        p = os.path.join(d, f)
        size += os.path.getsize(p)
        if os.path.relpath(p, a.out).startswith("licenses"):
            continue
        h.update(os.path.relpath(p, a.out).encode())
        with open(p, "rb") as fh:
            for block in iter(lambda: fh.read(1 << 20), b""):
                h.update(block)
print("web data", size // 10**6, "MB")
if size > 900 * 10**6:
    sys.exit("too large for GitHub Pages")
site = os.path.dirname(a.out)
data = f"atlas-{h.hexdigest()[:10]}"
for old in os.listdir(site):
    if re.fullmatch(r"atlas-[0-9a-f]{10}", old):
        shutil.rmtree(os.path.join(site, old))
os.rename(a.out, os.path.join(site, data))

# Of the fonts, the Latin parts are fetched ahead (0.8 MB), so that every choice works offline.
# Icons, manifest, offline worker and what a shared link shows.
web = os.path.join(HERE, "web")
for f in os.listdir(web):
    if f != "sw.js":
        shutil.copyfile(os.path.join(web, f), os.path.join(site, f))
index = os.path.join(site, "index.html")
html = open(index).read()
base = os.environ.get("SITE_URL", "")  # link previews need full addresses; the build passes its own
head = f"""<meta name="atlas-data" content="{data}" />
    <meta name="description" content="Your travels on a map, a 3D hologram of the world, and geography games." />
    <link rel="manifest" href="manifest.webmanifest" />
    <link rel="icon" href="icon-192.png" />
    <link rel="apple-touch-icon" href="icon-180.png" />
    <meta name="theme-color" content="#0b1116" />
    <meta name="apple-mobile-web-app-title" content="Atlas" />
    <meta property="og:title" content="Atlas" />
    <meta property="og:description" content="Your travels on a map, a 3D hologram of the world, and geography games." />
    <meta property="og:type" content="website" />
"""
if base:
    head += f"""    <meta property="og:url" content="{base}" />
    <meta property="og:image" content="{base}preview.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
"""
html = html.replace("</title>\n", "</title>\n    " + head, 1)
open(index, "w").write(html)
shell = ["./", "manifest.webmanifest", "icon-192.png"] + sorted("assets/" + f for f in os.listdir(os.path.join(site, "assets")) if not f.endswith(".woff2") or "-latin-" in f)
sw = open(os.path.join(web, "sw.js")).read().replace("__SHELL__", json.dumps(shell)).replace("__DATA__", data)
sw = sw.replace("__BUILD__", hashlib.sha256((html + "".join(shell)).encode()).hexdigest()[:10])
open(os.path.join(site, "sw.js"), "w").write(sw)
print("site data folder:", data)
