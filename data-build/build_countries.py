#!/usr/bin/env python3
"""Country facts for reference.sqlite (Phase 4).

Sources, all open:
  - CLDR (Unicode licence): current currency, official languages, currency
    names and symbols, language names        -> node_modules/cldr-*
  - IANA tz zone1970.tab (public domain): time zones per country
  - Natural Earth populated places (public domain): capitals
  - Wikidata (CC0): calling code, internet TLD, driving side, plug types,
    mains voltage and frequency               -> countries/wikidata-snapshot.json
    (queried live when --fetch is given, then saved as the snapshot)
  - countries/overrides.json: reviewed corrections, each with a source note
  - flag-icons (MIT): 4:3 SVG flags           -> assets/flags/

Driving side is cross-checked against an independent list of left-hand-traffic
countries; disagreements are printed for review.
"""
import argparse, json, os, shutil, sqlite3, sys, urllib.error, urllib.parse, urllib.request
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
NM = os.path.join(ROOT, "node_modules")

# Independent second source for driving side: countries and territories that drive on the left.
LEFT = set("""AG AI AU BB BD BM BN BS BT BW CK CY DM FJ FK GB GD GG GY HK IE IM IN ID JE JM JP KE KI KN KY LC LK
GS LS MO MS MT MU MV MW MY MZ NA NF NP NR NU NZ PG PK PN SB SC SG SH SR SZ TC TH TL TO TT TV TZ UG VC VG VI WS ZA ZM ZW""".split())

SPARQL = """
SELECT ?iso ?calling ?tld ?driveLabel ?plugLabel ?volt ?freq WHERE {
  ?c wdt:P297 ?iso .
  OPTIONAL { ?c wdt:P474 ?calling . }
  OPTIONAL { ?c wdt:P78 ?tldItem . ?tldItem rdfs:label ?tld . FILTER(LANG(?tld) = "en") }
  OPTIONAL { ?c wdt:P1622 ?drive . }
  OPTIONAL { ?c wdt:P2853 ?plug . }
  OPTIONAL { ?c p:P2884/psv:P2884/wikibase:quantityAmount ?volt . }
  OPTIONAL { ?c p:P2144/psv:P2144/wikibase:quantityAmount ?freq . }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
}"""
UNMATCHED = set()
# Landlocked states (the 44 usually listed, plus Kosovo); Caspian shores count as landlocked.
LANDLOCKED = set("""BW BF BI CF TD ET LS MW ML NE RW SS SZ UG ZM ZW AF AM AZ BT KZ KG LA MN NP TJ TM UZ
AD AT BY CZ HU LI LU MD MK SM RS SK CH VA XK BO PY""".split())
UNINHABITED = {"AQ", "BV", "GS", "HM", "TF", "UM"}
# Standard names Wikidata uses for plug items, mapped to the IEC World Plugs letters.
PLUG_NAMES = {
    "nema 1-15": "A", "nema 5-15": "B", "europlug": "C", "cee 7/16": "C", "bs 546": "D", "cee 7/5": "E",
    "schuko": "F", "cee 7/4": "F", "bs 1363": "G", "si 32": "H", "as/nzs 3112": "I", "as 3112": "I",
    "sev 1011": "J", "sn 441011": "J", "ds 60884-2-d1": "K", "cei 23-50": "L", "iec 60906-1": "N", "nbr 14136": "N",
}


def plug_letter(label):
    import re
    low = label.lower()
    m = re.search(r"\btype[\s-]?([a-n])\b", low) or re.match(r"^([a-n])[\s-]type\b", low)
    if m:
        return m.group(1).upper()
    for k, v in PLUG_NAMES.items():
        if k in low:
            return v
    return None




def load(p):
    with open(p, encoding="utf-8") as f:
        return json.load(f)


def fetch_wikidata(snapshot):
    url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(SPARQL)
    req = urllib.request.Request(url, headers={"User-Agent": "Atlas data build (offline travel atlas; github.com/savir18/ATLAS)", "Accept": "application/sparql-results+json"})
    import time
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                data = json.loads(r.read())
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or attempt == 4:
                raise
            wait = min(int(e.headers.get("Retry-After") or 0) or 65 * (attempt + 1), 300)
            print(f"Wikidata HTTP {e.code}; retrying in {wait} s", file=sys.stderr)
            time.sleep(wait)
    out = {}
    for b in data["results"]["bindings"]:
        iso = b["iso"]["value"].upper()
        e = out.setdefault(iso, {"calling": set(), "tld": set(), "drive": set(), "plugs": set(), "volt": set(), "freq": set()})
        if "calling" in b: e["calling"].add(b["calling"]["value"])
        if "tld" in b: e["tld"].add(b["tld"]["value"])
        if "driveLabel" in b:
            lab = b["driveLabel"]["value"].lower()
            side = "left" if "left" in lab else "right" if "right" in lab else None
            if side:
                e["drive"].add(side)
            else:
                UNMATCHED.add("drive: " + b["driveLabel"]["value"])
        if "plugLabel" in b:
            t = plug_letter(b["plugLabel"]["value"])
            if t:
                e["plugs"].add(t)
            else:
                UNMATCHED.add(b["plugLabel"]["value"])
        if "volt" in b: e["volt"].add(round(float(b["volt"]["value"])))
        if "freq" in b: e["freq"].add(round(float(b["freq"]["value"])))
    snap = {k: {kk: sorted(vv) for kk, vv in v.items()} for k, v in sorted(out.items())}
    snap = {"fetched": date.today().isoformat(), "source": "Wikidata (CC0) via query.wikidata.org", "countries": snap}
    with open(snapshot, "w", encoding="utf-8") as f:
        json.dump(snap, f, indent=1, ensure_ascii=False)
    return snap


def neighbours(admin0_path):
    """Countries that share at least two exact boundary vertices in Natural Earth admin-0.

    Natural Earth builds countries from shared boundary lines, so land neighbours share vertices.
    Also returns, per country, how many of its vertices are not shared (coast or lake shore)."""
    import collections
    g = load(admin0_path)
    owner = collections.defaultdict(set)
    for f in g["features"]:
        iso = f["properties"].get("iso2")
        if not iso:
            continue
        geom = f["geometry"]
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else geom["coordinates"]
        for poly in polys:
            for ring in poly:
                for x, y in ring:
                    owner[(round(x, 6), round(y, 6))].add(iso)
    pairs = collections.Counter()
    unshared = collections.Counter()
    for s in owner.values():
        if len(s) == 1:
            unshared[next(iter(s))] += 1
        for a in s:
            for b in s:
                if a < b:
                    pairs[(a, b)] += 1
    nb = collections.defaultdict(set)
    for (a, b), n in pairs.items():
        if n >= 2:
            nb[a].add(b)
            nb[b].add(a)
    return nb, unshared


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", default=os.path.join(ROOT, "assets"))
    ap.add_argument("--cache", default=os.path.join(HERE, "cache"))
    ap.add_argument("--build", default=os.path.join(HERE, "build"))
    ap.add_argument("--fetch", action="store_true", help="query Wikidata and refresh the snapshot")
    a = ap.parse_args()

    snap_path = os.path.join(HERE, "countries", "wikidata-snapshot.json")
    wd = {}
    if a.fetch:
        try:
            wd = fetch_wikidata(snap_path)["countries"]
            print(f"Wikidata: {len(wd)} countries fetched; unmatched labels: {sorted(UNMATCHED)}")
        except Exception as e:  # keep the committed snapshot if the live query fails
            print(f"Wikidata fetch failed ({e}); using the snapshot", file=sys.stderr)
    if not wd and os.path.exists(snap_path):
        wd = load(snap_path)["countries"]
    overrides = load(os.path.join(HERE, "countries", "overrides.json")) if os.path.exists(os.path.join(HERE, "countries", "overrides.json")) else {}

    cur = load(os.path.join(NM, "cldr-core/supplemental/currencyData.json"))["supplemental"]["currencyData"]["region"]
    terr = load(os.path.join(NM, "cldr-core/supplemental/territoryInfo.json"))["supplemental"]["territoryInfo"]
    cnames = load(os.path.join(NM, "cldr-numbers-modern/main/en/currencies.json"))["main"]["en"]["numbers"]["currencies"]
    lnames = load(os.path.join(NM, "cldr-localenames-modern/main/en/languages.json"))["main"]["en"]["localeDisplayNames"]["languages"]

    zones = {}
    zt = os.path.join(a.cache, "zone1970.tab")
    if os.path.exists(zt):
        for line in open(zt, encoding="utf-8"):
            if line.startswith("#") or not line.strip():
                continue
            parts = line.rstrip("\n").split("\t")
            for cc in parts[0].split(","):
                zones.setdefault(cc, []).append(parts[2])

    capitals = {}
    pp = load(os.path.join(a.cache, "ne_10m_populated_places_simple.geojson"))
    for f in pp["features"]:
        p = f["properties"]
        if p.get("adm0cap") == 1 and p.get("iso_a2") not in (None, "-99"):
            # Several (e.g. administrative and legislative) capitals: keep the most populous first.
            capitals.setdefault(p["iso_a2"], []).append((p.get("pop_max") or 0, " ".join(p["name"].split())))

    nb, unshared = neighbours(os.path.join(a.build, "admin0_full.geojson"))

    db = sqlite3.connect(os.path.join(a.assets, "reference.sqlite"))
    db.executescript("""
      DROP TABLE IF EXISTS country_facts;
      CREATE TABLE country_facts (
        iso2 TEXT PRIMARY KEY, capital TEXT, currency_code TEXT, currency_name TEXT, currency_symbol TEXT,
        languages TEXT, calling_code TEXT, tld TEXT, driving_side TEXT, plug_types TEXT, voltage TEXT, frequency TEXT,
        timezones TEXT, flag TEXT, landlocked INTEGER, neighbors TEXT);
    """)
    flags_src = os.path.join(NM, "flag-icons/flags/4x3")
    flags_dst = os.path.join(a.assets, "flags")
    os.makedirs(flags_dst, exist_ok=True)
    report = []
    n = 0
    for (iso2,) in db.execute("SELECT iso2 FROM countries ORDER BY iso2").fetchall():
        code = None
        for entry in cur.get(iso2, []):
            for c, meta in entry.items():
                if "_to" not in meta and meta.get("_tender") != "false":
                    code = c
        cn = cnames.get(code, {}) if code else {}
        langs = []
        for lang, meta in sorted(terr.get(iso2, {}).get("languagePopulation", {}).items(), key=lambda kv: -float(kv[1].get("_populationPercent", 0))):
            if meta.get("_officialStatus") in ("official", "de_facto_official"):
                nm = lnames.get(lang) or lnames.get(lang.split("_")[0])
                if nm and nm not in langs:
                    langs.append(nm)
        w = wd.get(iso2, {})
        calling = ", ".join(f"+{c.lstrip('+')}" for c in w.get("calling", [])[:3]) or None
        tld = ", ".join(t if t.startswith(".") else f".{t}" for t in [x for x in w.get("tld", []) if x.isascii()][:1]) or (".uk" if iso2 == "GB" else f".{iso2.lower()}")
        sides = [d for d in w.get("drive", []) if d in ("left", "right")]
        drive = sides[0] if len(sides) == 1 else None
        if drive is None and iso2 not in UNINHABITED:
            drive = "left" if iso2 in LEFT else "right"
        if drive and (drive == "left") != (iso2 in LEFT):
            report.append(f"{iso2}: Wikidata says {drive}, the second list says {'left' if iso2 in LEFT else 'right'}")
        plugs = "".join(sorted(set(w.get("plugs", [])))) or None
        volt = "/".join(str(v) for v in sorted(set(w.get("volt", [])))[:2]) or None
        freq = "/".join(str(v) for v in sorted(set(w.get("freq", [])))[:2]) or None
        caps = [nm for _, nm in sorted(capitals.get(iso2, []), reverse=True)]
        o = overrides.get(iso2, {})
        flag = None
        src = os.path.join(flags_src, f"{iso2.lower()}.svg")
        if os.path.exists(src):
            shutil.copyfile(src, os.path.join(flags_dst, f"{iso2.lower()}.svg"))
            flag = f"{iso2.lower()}.svg"
        row = {
            "capital": ", ".join(caps[:2]) or None, "currency_code": code, "currency_name": cn.get("displayName"),
            "currency_symbol": cn.get("symbol-alt-narrow") or cn.get("symbol"), "languages": json.dumps(langs[:6]),
            "calling_code": calling, "tld": tld, "driving_side": drive, "plug_types": plugs, "voltage": volt, "frequency": freq,
            "timezones": json.dumps(zones.get(iso2, [])), "flag": flag,
            "landlocked": 1 if iso2 in LANDLOCKED else 0, "neighbors": json.dumps(sorted(nb.get(iso2, []))),
        }
        # Second check: a country with no unshared boundary vertices has no coast (Caspian states excepted).
        if (unshared.get(iso2, 0) == 0) != (iso2 in LANDLOCKED) and iso2 not in ("AZ", "KZ", "TM") and iso2 in nb:
            report.append(f"{iso2}: landlocked list says {iso2 in LANDLOCKED}, geometry says {unshared.get(iso2, 0) == 0}")
        row.update({k: v for k, v in o.items() if k != "_source"})
        db.execute("INSERT INTO country_facts VALUES (:iso2,:capital,:currency_code,:currency_name,:currency_symbol,:languages,:calling_code,:tld,:driving_side,:plug_types,:voltage,:frequency,:timezones,:flag,:landlocked,:neighbors)", {"iso2": iso2, **row})
        n += 1
    os.makedirs(os.path.join(a.assets, "licenses"), exist_ok=True)
    for src, dst in (("flag-icons/LICENSE", "flag-icons-LICENSE.txt"), ("cldr-core/LICENSE", "CLDR-LICENSE.txt")):
        if os.path.exists(os.path.join(NM, src)):
            shutil.copyfile(os.path.join(NM, src), os.path.join(a.assets, "licenses", dst))
    srcs = "CLDR 45, IANA tz, Natural Earth"
    if wd:
        srcs += f", Wikidata {load(snap_path)['fetched'] if os.path.exists(snap_path) else ''}".rstrip()
    meta = {"facts_version": date.today().isoformat(), "facts_sources": srcs}
    db.executemany("INSERT OR REPLACE INTO meta(key,value) VALUES (?,?)", meta.items())
    db.commit()
    db.close()
    filled = {k: 0 for k in ("currency", "langs", "calling", "drive", "plugs", "volt", "tz", "flag")}
    c2 = sqlite3.connect(os.path.join(a.assets, "reference.sqlite"))
    for r in c2.execute("SELECT currency_code, languages, calling_code, driving_side, plug_types, voltage, timezones, flag FROM country_facts"):
        filled["currency"] += bool(r[0]); filled["langs"] += r[1] != "[]"; filled["calling"] += bool(r[2]); filled["drive"] += bool(r[3])
        filled["plugs"] += bool(r[4]); filled["volt"] += bool(r[5]); filled["tz"] += r[6] != "[]"; filled["flag"] += bool(r[7])
    print(f"country_facts: {n} countries; filled {filled}")
    print(f"driving-side and landlocked disagreements ({len(report)}):")
    for r in report:
        print("  " + r)


if __name__ == "__main__":
    main()
