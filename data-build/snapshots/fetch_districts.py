#!/usr/bin/env python3
"""Downloads openly licensed second-level divisions from geoBoundaries (gbOpen, ADM2).

Only countries whose own licence allows redistribution are taken; each keeps its source and licence in
districts-sources.json. Run by .github/workflows/snapshot.yml.
"""
import json, os, re, sys, time, urllib.request

API = "https://www.geoboundaries.org/api/current/gbOpen/ALL/ADM2/"
OK = re.compile(r"open data commons open database|odbl|public domain|cc0|open government licen[cs]e|open government canada|data licen[cs]e germany - attribution|etalab|singapore open data licen[cs]e|creative commons attribution(?!.*(non-?commercial|share-?alike|no-?deriv))|^cc[- ]by(?![- ](nc|sa|nd))", re.I)


def get(url):
    for i in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "atlas-data-build"})
            return urllib.request.urlopen(req, timeout=180).read()
        except Exception as e:  # noqa: BLE001
            err = e; time.sleep(3 * (i + 1))
    raise err


def main(out):
    os.makedirs(out + "/raw", exist_ok=True)
    used, skipped = [], []
    for m in sorted(json.loads(get(API)), key=lambda m: m["boundaryISO"]):
        lic = m.get("boundaryLicense") or m.get("licenseDetail") or ""
        rec = {"iso3": m["boundaryISO"], "name": m.get("boundaryName"), "year": m.get("boundaryYearRepresented"), "type": m.get("boundaryCanonical"), "licence": lic, "source": m.get("boundarySource"), "licence_url": m.get("licenseSource"), "id": m.get("boundaryID")}
        if not OK.search(lic):
            skipped.append(rec); print("skip", rec["iso3"], lic); continue
        try:
            g = json.loads(get(m["simplifiedGeometryGeoJSON"]))
        except Exception as e:  # noqa: BLE001
            rec["error"] = str(e); skipped.append(rec); print("FAILED", rec["iso3"], e); continue
        feats = [{"type": "Feature", "properties": {"iso3": rec["iso3"], "name": (f["properties"].get("shapeName") or "").strip(), "id": f["properties"].get("shapeID")}, "geometry": f["geometry"]} for f in g["features"] if f.get("geometry")]
        rec["count"] = len(feats)
        json.dump({"type": "FeatureCollection", "features": feats}, open(f"{out}/raw/{rec['iso3']}.geojson", "w"))
        used.append(rec); print(rec["iso3"], len(feats), lic, flush=True)
    json.dump({"used": used, "skipped": skipped}, open(out + "/districts-sources.json", "w"), indent=1, ensure_ascii=False)
    print(len(used), "countries", sum(r["count"] for r in used), "districts;", len(skipped), "skipped")
    if len(used) < 80: sys.exit("too few countries")


main(sys.argv[1])
