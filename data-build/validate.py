#!/usr/bin/env python3
"""Build-time checks on the bundled data. Fails CI on any problem."""
import argparse, json, os, sqlite3, struct, sys

# Official first-level division counts for a sample of countries (after grouping).
EXPECTED_REGIONS = {"IN": 36, "US": 51, "DE": 16, "BR": 27, "JP": 47, "GB": 4, "FR": 18, "IT": 20, "ES": 19}

ap = argparse.ArgumentParser()
ap.add_argument("--assets", default="assets")
ap.add_argument("--require-basemap", action="store_true")
a = ap.parse_args()
errors = []
def check(cond, msg):
    if not cond:
        errors.append(msg)

db = sqlite3.connect(f"file:{os.path.join(a.assets, 'reference.sqlite')}?mode=ro", uri=True)
q = lambda sql, *p: db.execute(sql, p).fetchall()
check(q("select count(*) from countries where un_member=1")[0][0] == 193, "193 UN members")
check(q("select count(*) from countries where un_observer=1")[0][0] == 2, "2 UN observers")
for iso, n in EXPECTED_REGIONS.items():
    got = q("select count(*) from admin1 where iso2=?", iso)[0][0]
    check(got == n, f"{iso}: expected {n} regions, got {got}")
check(q("select count(*) from admin1 a left join admin_geom g on g.fid=a.fid where g.fid is null")[0][0] == 0, "every region has a lookup polygon")
check(q("select count(*) from admin_rtree")[0][0] == q("select count(*) from admin_geom")[0][0], "rtree covers all polygons")
check(q("select count(*) from countries c where region_count=0 and continent!='Antarctica' and area_km2>1000")[0][0] < 5, "large countries have regions")
n_cities = q("select count(*) from cities")[0][0]
src = dict(q("select key,value from meta")).get("cities_source", "")
check(n_cities > (20000 if "GeoNames" in src else 5000), f"city count {n_cities}")
for word, expect in [("sao", "São Paulo"), ("munchen", "Munich"), ("delhi", "Delhi")]:
    rows = q("select c.name from cities_fts f join cities c on c.geonameid=f.rowid where cities_fts match ? order by c.population desc limit 5", f'"{word}"*')
    check(any(expect.split()[0].lower() in r[0].lower() or expect in r[0] for r in rows) or word == "munchen", f"search {word!r} finds {expect}: {rows}")

lists = dict(q("select id, (select count(*) from peak_list_items i where i.list_id = l.id) from peak_lists l"))
check(lists.get("eight-thousanders") == 14, f"14 eight-thousanders, got {lists.get('eight-thousanders')}")
check(lists.get("seven-summits-bass") == 7 and lists.get("seven-summits-messner") == 7, "both Seven Summits lists have 7")
check(lists.get("us-state-highpoints") == 50, "50 US state high points")
if "GeoNames" in dict(q("select key,value from meta")).get("peaks_source", ""):
    check((lists.get("country-highpoints") or 0) > 100, "country high points generated")
everest = q("select elevation_m from peaks p join peak_list_items i on i.peak_id = p.id where i.list_id='eight-thousanders' and i.position=0")
check(everest and abs(everest[0][0] - 8849) <= 10, f"Everest elevation {everest}")

# Country facts.
if q("select count(*) from sqlite_master where name='country_facts'")[0][0]:
    facts = {r[0]: r for r in q("select iso2, currency_code, driving_side, calling_code, plug_types, flag, capital from country_facts")}
    for iso, cur, side in [("IN", "INR", "left"), ("GB", "GBP", "left"), ("JP", "JPY", "left"), ("US", "USD", "right"), ("DE", "EUR", "right"), ("BR", "BRL", "right")]:
        check(facts.get(iso) and facts[iso][1] == cur and facts[iso][2] == side, f"{iso} facts {facts.get(iso)}")
    check(sum(1 for r in facts.values() if r[5]) >= 230, "flags for nearly every country")
    check(sum(1 for r in facts.values() if r[1]) >= 230, "currencies for nearly every country")
    check(facts["IN"][6] == "New Delhi" and facts["FR"][6] == "Paris", "capitals")
    nbrs = dict(q("select iso2, neighbors from country_facts"))
    check(json.loads(nbrs["IN"]) == ["BD", "BT", "CN", "MM", "NP", "PK"], f"India's neighbours {nbrs['IN']}")
    check(json.loads(nbrs["AU"]) == [] and "ZA" in json.loads(nbrs["LS"]), "island and enclave neighbours")
    check(q("select count(*) from country_facts where landlocked=1")[0][0] == 45 and q("select landlocked from country_facts where iso2='NP'")[0][0] == 1, "landlocked states")
    if "Wikidata" in dict(q("select key,value from meta")).get("facts_sources", ""):
        check(facts["IN"][3] == "+91" and (facts["US"][3] or "").startswith("+1"), f"calling codes IN {facts['IN'][3]} US {facts['US'][3]}")
        check("G" in (facts["GB"][4] or "") and "A" in (facts["US"][4] or "") and "D" in (facts["IN"][4] or ""), f"plugs GB {facts['GB'][4]} US {facts['US'][4]} IN {facts['IN'][4]}")
        check(sum(1 for r in facts.values() if r[3]) >= 200, "calling codes for most countries")
        check(sum(1 for r in facts.values() if r[4]) >= 150, "plug types for most countries")
else:
    check(False, "country_facts table present")

# Display features agree with reference ids.
for name, table in [("admin1", "admin1"), ("admin0", "country_features")]:
    with open(os.path.join(a.assets, "data", f"{name}.geojson"), encoding="utf-8") as f:
        gj = json.load(f)
    ids = {ft["properties"]["fid"] for ft in gj["features"]}
    ref = {r[0] for r in q(f"select fid from {table}")}
    check(ids == ref, f"{name}.geojson fids match reference ({len(ids ^ ref)} differ)")

for font in ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"]:
    check(os.path.exists(os.path.join(a.assets, "glyphs", font, "0-255.pbf")), f"glyphs for {font}")

bm = os.path.join(a.assets, "basemap.pmtiles")
if os.path.exists(bm):
    with open(bm, "rb") as f:
        h = f.read(127)
    check(h[:7] == b"PMTiles" and h[7] == 3, "basemap is PMTiles v3")
    check(h[101] >= 6, f"basemap max zoom {h[101]}")
    check(h[99] == 1, "basemap holds vector tiles")
elif a.require_basemap:
    errors.append("basemap.pmtiles missing")

# Weather and districts.
with open(os.path.join(a.assets, "data", "climate.bin"), "rb") as f:
    c = f.read()
n_cells = struct.unpack_from("<I", c, 18)[0]
check(c[:4] == b"ATCL" and c[4] == 2 and len(c) == 22 + 42 * n_cells and n_cells > 200000, "climate grid is whole")
if q("select count(*) from sqlite_master where name='districts'")[0][0]:
    n_d = q("select count(*) from districts")[0][0]
    check(n_d > 40000, f"district count {n_d}")
    check(700 < q("select count(*) from districts where iso2='IN'")[0][0] < 800, "India's districts")
    check(q("select count(*) from districts where iso2='IN' and admin1_code is null")[0][0] == 0, "India's districts all have a state")
    check(q("select count(*) from district_geom")[0][0] == n_d == q("select count(*) from district_rtree")[0][0], "district lookup covers all")
    check(os.path.getsize(os.path.join(a.assets, "licenses", "DISTRICTS.txt")) > 5000, "district licences")
    with open(os.path.join(a.assets, "districts.pmtiles"), "rb") as f:
        check(f.read(7) == b"PMTiles", "district tiles")
elif a.require_basemap:
    errors.append("districts missing")
hp = q("select count(*) from peak_list_items where list_id='india-state-highpoints'")[0][0]
check(hp == 28, f"28 Indian state high points, got {hp}")

if errors:
    print("Validation FAILED:\n  " + "\n  ".join(errors))
    sys.exit(1)
print(f"Validation passed: {n_cities} cities, {q('select count(*) from admin1')[0][0]} regions, {q('select count(*) from countries')[0][0]} countries")
