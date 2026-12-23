#!/usr/bin/env python3
"""Add peaks and peak lists to assets/reference.sqlite.

Peaks come from GeoNames allCountries (feature codes PK, MT, VLC; CC BY 4.0),
or from Natural Earth elevation points as a small offline fallback.
Curated lists (data-build/peaks/lists/*.json) are matched to those peaks by
name and distance; generated lists (country high points, Alpine 4000ers) are
derived from the peaks table. A report of every curated entry whose elevation
differs from the second source by more than 50 m is printed for review.
"""
import argparse, glob, io, json, math, os, sqlite3, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_reference import norm  # same normalisation as the app

HERE = os.path.dirname(os.path.abspath(__file__))
CODES = {"PK", "MT", "VLC", "PKS"}


def km(lat1, lon1, lat2, lon2):
    r = math.radians
    a = math.sin(r(lat2 - lat1) / 2) ** 2 + math.cos(r(lat1)) * math.cos(r(lat2)) * math.sin(r(lon2 - lon1) / 2) ** 2
    return 2 * 6371.0088 * math.asin(min(1, math.sqrt(a)))


def trigrams(s):
    s = norm(s)
    return {s[i:i + 3] for i in range(len(s) - 2) if " " not in s[i:i + 3]}


NUMERALS = {"i", "ii", "iii", "iv", "v", "1", "2", "3", "4", "5"}


def numerals(s):
    return {w for w in norm(s).split() if w in NUMERALS}


def _sim(a, b):
    x, y = trigrams(a), trigrams(b)
    if not x or not y:
        return 1.0 if norm(a) == norm(b) else 0.0
    return len(x & y) / len(x | y)


def sim(a, b):
    """Trigram similarity, also comparing with spaces removed (Guru Shikhar = Gurushikhar)."""
    return max(_sim(a, b), _sim(norm(a).replace(" ", ""), norm(b).replace(" ", "")))


def geonames_rows(path, min_elev):
    opener = zipfile.ZipFile(path).open("allCountries.txt") if path.endswith(".zip") else open(path, "rb")
    with io.TextIOWrapper(opener, encoding="utf-8") as f:
        for line in f:
            c = line.rstrip("\n").split("\t")
            if len(c) < 19 or c[6] != "T" or c[7] not in CODES:
                continue
            ele = int(c[15]) if c[15] else None
            dem = int(c[16]) if c[16] and c[16] != "-9999" else None
            e = ele if ele is not None else dem
            # Surveyed heights from 800 m; DEM-only estimates only for big peaks, to bound size.
            if e is None or (ele is not None and e < min_elev) or (ele is None and e < 2500):
                continue
            alts = [a for a in c[3].split(",") if a and len(a) < 60][:8]
            yield ("gn:" + c[0], c[1], "|".join(alts), float(c[4]), float(c[5]), e, ele is not None, c[8] or None, c[10] or None, c[7], "GeoNames")


def ne_rows(cache):
    with open(os.path.join(cache, "ne_10m_geography_regions_elevation_points.geojson"), encoding="utf-8") as f:
        gj = json.load(f)
    for ft in gj["features"]:
        p = ft["properties"]
        if p.get("featurecla") not in ("mountain", "spot elevation") or not p.get("elevation"):
            continue
        yield ("ne:" + str(p["ne_id"]), p.get("name_en") or p["name"], p.get("name_alt") or "", p["lat_y"], p["long_x"], int(p["elevation"]), True, None, None, "PK", "Natural Earth")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default=os.path.join(os.path.dirname(HERE), "assets"))
    ap.add_argument("--cache", default=os.path.join(HERE, "cache"))
    ap.add_argument("--geonames", default=None, help="path to allCountries.zip or .txt")
    ap.add_argument("--min-elev", type=int, default=800)
    a = ap.parse_args()

    db = sqlite3.connect(os.path.join(a.assets, "reference.sqlite"))
    db.executescript("""
      DROP TABLE IF EXISTS peaks; DROP TABLE IF EXISTS peaks_rtree; DROP TABLE IF EXISTS peaks_fts;
      DROP TABLE IF EXISTS peak_lists; DROP TABLE IF EXISTS peak_list_items;
      CREATE TABLE peaks (rid INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, name TEXT NOT NULL, alt_names TEXT, lat REAL NOT NULL, lon REAL NOT NULL,
        elevation_m INTEGER, elevation_measured INTEGER NOT NULL DEFAULT 1, country_iso2 TEXT, admin1_code TEXT, feature_code TEXT, source TEXT, search_text TEXT);
      CREATE VIRTUAL TABLE peaks_rtree USING rtree(rid, minx, maxx, miny, maxy);
      CREATE VIRTUAL TABLE peaks_fts USING fts5(search_text, content='', tokenize='unicode61 remove_diacritics 2', prefix='2 3');
      CREATE TABLE peak_lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, source TEXT, generated INTEGER NOT NULL DEFAULT 0, position INTEGER);
      CREATE TABLE peak_list_items (list_id TEXT NOT NULL, peak_id TEXT NOT NULL, position INTEGER NOT NULL, note TEXT, PRIMARY KEY (list_id, peak_id));
    """)
    rows = geonames_rows(a.geonames, a.min_elev) if a.geonames and os.path.exists(a.geonames) else ne_rows(a.cache)
    n = 0
    for r in rows:
        st = " ".join(sorted({norm(r[1])} | {norm(x) for x in r[2].split("|") if x} - {""}))
        db.execute("INSERT OR IGNORE INTO peaks(id,name,alt_names,lat,lon,elevation_m,elevation_measured,country_iso2,admin1_code,feature_code,source,search_text) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                   (*r[:6], 1 if r[6] else 0, *r[7:], st))
        n += 1
    print(f"peaks: {n} loaded")

    report = []
    pos = 0
    for path in sorted(glob.glob(os.path.join(HERE, "peaks", "lists", "*.json"))):
        L = json.load(open(path, encoding="utf-8"))
        pos += 1
        db.execute("INSERT INTO peak_lists(id,name,description,source,generated,position) VALUES (?,?,?,?,0,?)", (L["id"], L["name"], L.get("description"), L.get("source"), pos))
        for i, e in enumerate(L["peaks"]):
            names = [e["name"]] + e.get("alt", [])
            d = 0.25
            cands = db.execute("SELECT id,name,alt_names,lat,lon,elevation_m FROM peaks WHERE id NOT LIKE 'list:%' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ?",
                               (e["lat"] - d, e["lat"] + d, e["lon"] - d / max(0.1, math.cos(math.radians(e["lat"]))), e["lon"] + d / max(0.1, math.cos(math.radians(e["lat"]))))).fetchall()
            best, best_s = None, 0
            want = numerals(e["name"])
            for c in cands:
                if want and numerals(c[1]) and numerals(c[1]) != want:
                    continue
                s = max(sim(x, y) for x in names for y in [c[1]] + [z for z in (c[2] or "").split("|") if z])
                dist = km(e["lat"], e["lon"], c[3], c[4])
                score = s - dist / 60
                if s >= 0.45 and dist < 25 and score > best_s:
                    best, best_s = c, score
            if best and best[5] is not None and abs(best[5] - e["elevation_m"]) > 50:
                # Same name, different height: most likely a different feature. Keep the curated entry.
                report.append(f"{L['id']}: {e['name']} list {e['elevation_m']} m vs {best[5]} m ({best[1]}, {best[0]}); kept the curated entry")
                best = None
            if best:
                pid = best[0]
                # Curated elevations are checked values: prefer them over a DEM estimate.
                db.execute("UPDATE peaks SET elevation_m = ?, elevation_measured = 1 WHERE id = ? AND elevation_measured = 0", (e["elevation_m"], pid))
            else:
                pid = f"list:{L['id']}:{i}"
                st = " ".join(sorted({norm(x) for x in names}))
                db.execute("INSERT OR IGNORE INTO peaks(id,name,alt_names,lat,lon,elevation_m,elevation_measured,country_iso2,feature_code,source,search_text) VALUES (?,?,?,?,?,?,1,?,?,?,?)",
                           (pid, e["name"], "|".join(e.get("alt", [])), e["lat"], e["lon"], e["elevation_m"], e.get("country"), "PK", "Atlas curated list", st))
                report.append(f"{L['id']}: {e['name']} not found in peaks; using the curated position")
            note = e.get("note")
            if e.get("verified") is False:
                note = f"{note} (unverified)" if note else "unverified"
            db.execute("INSERT OR IGNORE INTO peak_list_items(list_id,peak_id,position,note) VALUES (?,?,?,?)", (L["id"], pid, i, note))

    # Generated lists from the peaks table.
    pos += 1
    db.execute("INSERT INTO peak_lists VALUES ('country-highpoints','Country high points','The highest named peak in each country, from GeoNames. Border peaks count for the country GeoNames assigns them to.','Generated from GeoNames',1,?)", (pos,))
    hp = db.execute("""SELECT id, country_iso2 FROM (SELECT id, country_iso2, ROW_NUMBER() OVER (PARTITION BY country_iso2 ORDER BY elevation_measured DESC, elevation_m DESC) AS rn
                       FROM peaks WHERE country_iso2 IS NOT NULL AND country_iso2 != '') WHERE rn = 1 ORDER BY country_iso2""").fetchall()
    for i, (pid, iso) in enumerate(hp):
        db.execute("INSERT INTO peak_list_items VALUES ('country-highpoints',?,?,?)", (pid, i, iso))
    pos += 1
    db.execute("INSERT INTO peak_lists VALUES ('alpine-4000ers','Alpine 4000ers','Named summits of 4,000 m or more in the Alps, from GeoNames. Includes some subsidiary tops that the UIAA list of 82 leaves out.','Generated from GeoNames',1,?)", (pos,))
    alps = db.execute("""SELECT id FROM peaks WHERE elevation_m >= 4000 AND elevation_measured = 1 AND lat BETWEEN 43.5 AND 47.8 AND lon BETWEEN 5.5 AND 13.5
                         AND country_iso2 IN ('CH','FR','IT','AT') ORDER BY elevation_m DESC""").fetchall()
    for i, (pid,) in enumerate(alps):
        db.execute("INSERT INTO peak_list_items VALUES ('alpine-4000ers',?,?,NULL)", (pid, i))

    db.execute("INSERT INTO peaks_rtree(rid,minx,maxx,miny,maxy) SELECT rid, lon, lon, lat, lat FROM peaks")
    db.execute("INSERT INTO peaks_fts(rowid, search_text) SELECT rid, search_text FROM peaks")
    src = "GeoNames allCountries (CC BY 4.0)" if a.geonames and os.path.exists(a.geonames) else "Natural Earth elevation points (public domain)"
    db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES ('peaks_source', ?), ('peaks_count', ?)", (src, str(db.execute('SELECT count(*) FROM peaks').fetchone()[0])))
    db.commit()
    db.execute("VACUUM")
    db.close()
    counts = sqlite3.connect(os.path.join(a.assets, "reference.sqlite")).execute("SELECT list_id, count(*) FROM peak_list_items GROUP BY list_id").fetchall()
    print("lists:", dict(counts))
    print(f"report ({len(report)} entries to review):")
    for r in report:
        print("  " + r)


if __name__ == "__main__":
    main()
