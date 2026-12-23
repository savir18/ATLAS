#!/usr/bin/env python3
"""Build assets/reference.sqlite and the display GeoJSON inputs.

Inputs (downloaded by the Makefile into data-build/cache):
  ne_10m_admin_0_countries.geojson, ne_10m_admin_1_states_provinces.geojson
  and either GeoNames cities15000.txt (+ alternateNamesV2 not needed) or
  Natural Earth populated places as a small fallback.

Outputs:
  assets/reference.sqlite
  build/admin0_full.geojson, build/admin1_full.geojson  (for mapshaper)
  assets/data/country_labels.geojson

Stdlib only, so it runs anywhere Python 3.9+ does.
"""
import argparse
import json
import math
import os
import sqlite3
import sys
import unicodedata
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# Everyday names where the source uses a formal one; the formal name is kept as official_name.
COMMON_NAMES = {"CHN": "China", "USA": "United States", "FSM": "Micronesia", "ATF": "French Southern Territories", "VIR": "US Virgin Islands"}


def country_name(p):
    return COMMON_NAMES.get(p["ADM0_A3"]) or p.get("NAME_EN") or p["ADMIN"]


UN_MEMBERS = """AF AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BY BE BZ BJ BT BO BA BW BR BN BG
BF BI CV KH CM CA CF TD CL CN CO KM CG CR CI HR CU CY CZ KP CD DK DJ DM DO EC EG SV GQ ER EE SZ
ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU IS IN ID IR IQ IE IL IT JM JP JO KZ KE KI
KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MC MN ME MA MZ MM NA NR NP NL
NZ NI NE NG MK NO OM PK PW PA PG PY PE PH PL PT QA KR MD RO RU RW KN LC VC WS SM ST SA SN RS SC
SL SG SK SI SB SO ZA SS ES LK SD SR SE CH SY TJ TH TL TG TO TT TN TR TM TV UG UA AE GB TZ US UY
UZ VU VE VN YE ZM ZW""".split()
UN_OBSERVERS = ["VA", "PS"]
assert len(UN_MEMBERS) == 193 and len(set(UN_MEMBERS)) == 193, len(UN_MEMBERS)

CONTINENT_FIX = {"Seven seas (open ocean)": "Oceania"}

# Natural Earth's admin-1 is finer than the real first-level division for a
# few countries. Group those features by an attribute into proper regions.
# (field, region type). Features whose field is empty keep their own region.
GROUP_ADMIN1 = {
    "GB": ("geonunit", "Country"),
    "FR": ("region", "Region"),
    "IT": ("region", "Region"),
    "ES": ("region", "Autonomous community"),
    "PH": ("region", "Region"),
    "SI": ("region", "Statistical region"),
    "LV": ("region", "Planning region"),
    "UG": ("region", "Region"),
    "MK": ("region", "Statistical region"),
}


def slug(s):
    return "".join(ch if ch.isalnum() else "-" for ch in norm(s)).strip("-")[:40] or "x"


def group_admin1(features):
    """Merge over-detailed admin-1 features into first-level regions."""
    out, groups = [], {}
    for f in features:
        p = f["properties"]
        iso2 = p.get("iso_a2")
        rule = GROUP_ADMIN1.get(iso2)
        key = p.get(rule[0]) if rule else None
        if not rule or not key or str(key) in ("None", "-99"):
            out.append(f)
            continue
        gid = (iso2, key)
        polys = rings(f["geometry"]) if f["geometry"] else []
        if gid not in groups:
            props = dict(p)
            props.update({"adm1_code": f"{iso2}-G-{slug(key)}", "name": key, "name_en": key, "type_en": rule[1],
                          "iso_3166_2": None, "latitude": None, "longitude": None})
            groups[gid] = {"type": "Feature", "properties": props, "geometry": {"type": "MultiPolygon", "coordinates": []}}
            out.append(groups[gid])
        groups[gid]["geometry"]["coordinates"].extend(polys)
    return out


def norm(s):
    """Lowercase, strip diacritics, keep letters/digits/spaces. Mirrors src/core/search/normalize.ts."""
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("ß", "ss").replace("ø", "o").replace("æ", "ae").replace("đ", "d").replace("ł", "l").replace("ı", "i")
    out = []
    for c in s:
        out.append(c if c.isalnum() else " ")
    return " ".join("".join(out).split())


def rings(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"]
    return []


def ring_area_km2(ring):
    # Spherical excess approximation (same formula as turf.area), radius 6378.137 km.
    r = 6378.137
    n = len(ring)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        lo1, la1 = ring[i - 1][0], ring[i - 1][1]
        lo2, la2 = ring[i][0], ring[i][1]
        total += math.radians(lo2 - lo1) * (2 + math.sin(math.radians(la1)) + math.sin(math.radians(la2)))
    return abs(total * r * r / 2.0)


def geom_area_km2(geom):
    a = 0.0
    for poly in rings(geom):
        if not poly:
            continue
        a += ring_area_km2(poly[0])
        for hole in poly[1:]:
            a -= ring_area_km2(hole)
    return max(a, 0.0)


def bbox(geom):
    xs, ys = [], []
    for poly in rings(geom):
        for ring in poly:
            for x, y, *_ in ring:
                xs.append(x)
                ys.append(y)
    return [min(xs), min(ys), max(xs), max(ys)]


def largest_poly_centroid(geom):
    best, best_a = None, -1
    for poly in rings(geom):
        a = ring_area_km2(poly[0])
        if a > best_a:
            best, best_a = poly[0], a
    xs = [p[0] for p in best]
    ys = [p[1] for p in best]
    return [sum(xs) / len(xs), sum(ys) / len(ys)]


def round_geom(geom, nd=6):
    def rr(c):
        if isinstance(c[0], (int, float)):
            return [round(c[0], nd), round(c[1], nd)]
        return [rr(x) for x in c]
    return {"type": geom["type"], "coordinates": rr(geom["coordinates"])}


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cache", default=os.path.join(HERE, "cache"))
    ap.add_argument("--out", default=os.path.join(ROOT, "assets"))
    ap.add_argument("--build", default=os.path.join(HERE, "build"))
    ap.add_argument("--cities", default="auto", help="geonames | ne | auto")
    ap.add_argument("--worldview", default="iso", help="iso | ind")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    os.makedirs(os.path.join(args.out, "data"), exist_ok=True)
    os.makedirs(args.build, exist_ok=True)
    out_db = os.path.join(args.out, "reference.sqlite")
    tmp_db = out_db + ".tmp"
    if os.path.exists(tmp_db):
        os.remove(tmp_db)

    a0_name = "ne_10m_admin_0_countries.geojson" if args.worldview == "iso" else f"ne_10m_admin_0_countries_{args.worldview}.geojson"
    a0 = load(os.path.join(args.cache, a0_name))
    a1 = load(os.path.join(args.cache, "ne_10m_admin_1_states_provinces.geojson"))

    db = sqlite3.connect(tmp_db)
    db.executescript(open(os.path.join(HERE, "reference-schema.sql"), encoding="utf-8").read())

    # ---- admin-1 (source of truth for "where is this point") ----
    admin1_rows = []
    admin1_feats = []
    country_area = {}
    country_regions = {}
    fid = 100000
    seen_codes = set()
    for f in group_admin1(a1["features"]):
        p = f["properties"]
        g = f["geometry"]
        if not g:
            continue
        iso2 = p.get("iso_a2")
        if not iso2 or iso2 == "-99":
            continue
        code = p["adm1_code"]
        if code in seen_codes:
            continue
        seen_codes.add(code)
        fid += 1
        area = geom_area_km2(g)
        bb = bbox(g)
        if p.get("longitude") is not None:
            lon, lat = p["longitude"], p["latitude"]
        else:
            lon, lat = largest_poly_centroid(g)
        name = p.get("name_en") or p.get("name") or code
        admin1_rows.append((code, fid, iso2, name, p.get("name") or name, p.get("type_en") or p.get("type"), p.get("iso_3166_2"), area, lon, lat))
        db.execute("INSERT INTO admin_geom(fid, level, code, iso2, geojson) VALUES (?,?,?,?,?)", (fid, "admin1", code, iso2, json.dumps(round_geom(g), separators=(",", ":"))))
        db.execute("INSERT INTO admin_rtree(fid, minx, maxx, miny, maxy) VALUES (?,?,?,?,?)", (fid, bb[0], bb[2], bb[1], bb[3]))
        country_area[iso2] = country_area.get(iso2, 0) + area
        country_regions[iso2] = country_regions.get(iso2, 0) + 1
        admin1_feats.append({"type": "Feature", "id": fid, "properties": {"fid": fid, "code": code, "iso2": iso2, "name": name}, "geometry": g})
    db.executemany("INSERT INTO admin1(code, fid, iso2, name, local_name, type, iso_3166_2, area_km2, lon, lat) VALUES (?,?,?,?,?,?,?,?,?,?)", admin1_rows)

    # ---- admin-0 ----
    best = {}
    admin0_feats = []
    labels = []
    fid = 0
    for f in a0["features"]:
        p = f["properties"]
        g = f["geometry"]
        if not g:
            continue
        fid += 1
        iso2 = p.get("ISO_A2_EH") if p.get("ISO_A2_EH") not in (None, "-99") else None
        if iso2 is None and p.get("ISO_A2") not in (None, "-99"):
            iso2 = p["ISO_A2"]
        db.execute("INSERT INTO country_features(fid, iso2, adm0_a3, name, type) VALUES (?,?,?,?,?)", (fid, iso2, p["ADM0_A3"], country_name(p), p.get("TYPE")))
        admin0_feats.append({"type": "Feature", "id": fid, "properties": {"fid": fid, "iso2": iso2 or "", "name": country_name(p)}, "geometry": g})
        if not iso2:
            continue
        area = geom_area_km2(g)
        rank = (1 if p.get("TYPE") in ("Sovereign country", "Country") else 0, area)
        if iso2 not in best or rank > best[iso2][0]:
            best[iso2] = (rank, p, g)
    for iso2, (_, p, g) in sorted(best.items()):
        bb = bbox(g)
        cont = CONTINENT_FIX.get(p.get("CONTINENT"), p.get("CONTINENT"))
        lx, ly = p.get("LABEL_X"), p.get("LABEL_Y")
        if lx is None:
            lx, ly = largest_poly_centroid(g)
        db.execute(
            """INSERT INTO countries(iso2, iso3, adm0_a3, name, official_name, continent, subregion, region_un,
                 population, area_km2, region_count, un_member, un_observer, lon, lat, bbox, wikidata_id)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (iso2, p.get("ISO_A3_EH") if p.get("ISO_A3_EH") != "-99" else p.get("ADM0_A3"), p["ADM0_A3"],
             country_name(p), p.get("FORMAL_EN") or p["ADMIN"], cont, p.get("SUBREGION"), p.get("REGION_UN"),
             p.get("POP_EST"), round(country_area.get(iso2, geom_area_km2(g)), 1), country_regions.get(iso2, 0),
             1 if iso2 in UN_MEMBERS else 0, 1 if iso2 in UN_OBSERVERS else 0, lx, ly, json.dumps([round(v, 4) for v in bb]), p.get("WIKIDATAID")),
        )
        labels.append({"type": "Feature", "properties": {"iso2": iso2, "name": country_name(p), "rank": p.get("LABELRANK", 5)}, "geometry": {"type": "Point", "coordinates": [lx, ly]}})

    missing = [c for c in UN_MEMBERS if c not in best]
    if missing:
        print("WARNING: UN members missing from boundaries:", missing, file=sys.stderr)

    with open(os.path.join(args.build, "admin0_full.geojson"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": admin0_feats}, f)
    with open(os.path.join(args.build, "admin1_full.geojson"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": admin1_feats}, f)
    with open(os.path.join(args.out, "data", "country_labels.geojson"), "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": labels}, f, separators=(",", ":"))

    # ---- cities ----
    gn = os.path.join(args.cache, "cities15000.txt")
    source = args.cities
    if source == "auto":
        source = "geonames" if os.path.exists(gn) else "ne"
    n = 0
    if source == "geonames":
        with open(gn, encoding="utf-8") as f:
            for line in f:
                c = line.rstrip("\n").split("\t")
                if len(c) < 19:
                    continue
                alts = [a for a in c[3].split(",") if a and len(a) < 60]
                # Keep alternate names that add something searchable (Latin script mostly), capped.
                keep = []
                seen = {norm(c[1]), norm(c[2])}
                for a in alts:
                    k = norm(a)
                    if k and k not in seen and all(ord(ch) < 0x2000 for ch in k):
                        seen.add(k)
                        keep.append(a)
                    if len(keep) >= 12:
                        break
                db.execute(
                    "INSERT INTO cities(geonameid,name,ascii_name,alt_names,country_iso2,admin1_code,lat,lon,population,elevation,timezone,search_text) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                    (int(c[0]), c[1], c[2], "|".join(keep), c[8], c[10], float(c[4]), float(c[5]), int(c[14] or 0),
                     int(c[15]) if c[15] else (int(c[16]) if c[16] and c[16] != "-9999" else None), c[17],
                     " ".join(sorted(seen))),
                )
                n += 1
    else:
        pp = load(os.path.join(args.cache, "ne_10m_populated_places_simple.geojson"))
        for i, f in enumerate(pp["features"]):
            p = f["properties"]
            if not p.get("iso_a2") or p["iso_a2"] == "-99":
                continue
            names = {norm(p.get("name")), norm(p.get("nameascii")), norm(p.get("namealt")), norm(p.get("ls_name"))} - {""}
            db.execute(
                "INSERT INTO cities(geonameid,name,ascii_name,alt_names,country_iso2,admin1_code,lat,lon,population,elevation,timezone,search_text) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                (int(p.get("ne_id") or i + 1), p["name"], p.get("nameascii") or p["name"], p.get("namealt") or "", p["iso_a2"], None,
                 p["latitude"], p["longitude"], int(p.get("pop_max") or 0), None, None, " ".join(sorted(names))),
            )
            n += 1
    db.execute("INSERT INTO cities_fts(rowid, search_text) SELECT geonameid, search_text FROM cities")
    db.execute("INSERT INTO cities_tri(rowid, search_text) SELECT geonameid, search_text FROM cities")
    db.execute("INSERT INTO cities_rtree(id, minx, maxx, miny, maxy) SELECT geonameid, lon, lon, lat, lat FROM cities")

    meta = {
        "dataset_version": "1",
        "built_on": date.today().isoformat(),
        "natural_earth": "5.1.2 (nvkelso/natural-earth-vector master)",
        "worldview": args.worldview,
        "cities_source": "GeoNames cities15000 (CC BY 4.0)" if source == "geonames" else "Natural Earth populated places (public domain)",
        "cities_count": str(n),
    }
    db.executemany("INSERT INTO meta(key, value) VALUES (?,?)", meta.items())
    db.commit()
    db.execute("ANALYZE")
    db.commit()
    db.execute("VACUUM")
    db.close()
    os.replace(tmp_db, out_db)
    print(f"reference.sqlite: {len(best)} countries, {len(admin1_rows)} regions, {n} cities ({source})")


if __name__ == "__main__":
    main()
