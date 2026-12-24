# Data sources

Every bundled dataset is rebuilt by `make -C data-build all` from pinned
sources. `data-build/manifest.json` records sizes and hashes after each build;
`make size-report` fails if the install exceeds 1 GB.

| Asset | Source | Licence | Build |
| --- | --- | --- | --- |
| `basemap.pmtiles` (566 MB) | Protomaps daily build of OpenStreetMap, zoom 0–8 | ODbL Produced Work; © OpenStreetMap contributors | `pmtiles extract --maxzoom=8` |
| Borders, regions | Natural Earth 10m admin-0 and admin-1, v5.1.2 | Public domain | `build_reference.py`; regions grouped for GB, FR, IT, ES, PH, SI, LV, UG, MK; display copies simplified with mapshaper (admin-0 20%, admin-1 12%, 0.0001°) |
| Cities (34,304) | GeoNames `cities15000` | CC BY 4.0 | `build_reference.py`, FTS5 + trigram indexes |
| Peaks (162,000) | GeoNames `allCountries`, feature codes PK, MT, VLC | CC BY 4.0 | `build_peaks.py`: surveyed heights ≥ 800 m, DEM-only ≥ 2,500 m |
| Peak lists | Curated in `data-build/peaks/lists/*.json`; generated country high points and Alpine 4000ers | CC BY 4.0 (positions from GeoNames) | matched by name and distance; disagreements over 50 m reported and kept curated |
| `terrain.pmtiles` (81 MB) | Mapterhorn `planet.pmtiles`, zoom 0–5, Terrarium WebP | Open sources: CC BY, CC0, public domain, national open-government licences, Copernicus DEM; full list in `licenses/terrain-sources.json` | `terrain/fetch_coarse.sh` |
| Terrain packs | Mapterhorn by bounding box | as above | `terrain/make-pack.sh <name> <bbox> <maxzoom>` |
| Country facts (239) | Unicode CLDR 45 (currency, official languages), IANA tz `zone1970.tab` at tag 2026f, Natural Earth (capitals, ISO3), Wikidata (calling code, TLD, driving side, plugs, voltage, frequency) | Unicode License v3; public domain; CC0 | `build_countries.py`: Wikidata comes from the committed, reviewed `countries/wikidata-snapshot.json` (refresh with `make facts FETCH_WIKIDATA=1`); reviewed corrections in `countries/overrides.json`; driving side cross-checked against a second list of left-hand-traffic countries; neighbours from shared Natural Earth boundary vertices; landlocked from the standard list of 44 states plus Kosovo, cross-checked against the geometry |
| Flags (239 SVG) | flag-icons 7, 4:3 | MIT | copied by `build_countries.py` |
| Glyphs | Noto Sans (Regular, Medium, Italic, Devanagari) via protomaps/basemaps-assets | SIL OFL 1.1 | copied at a pinned commit |
| Sprites | protomaps/basemaps-assets | MIT (from tangrams/icons) | copied |
| Map style | `@protomaps/basemaps` | BSD-3-Clause | generated at runtime |

## Added in 1.2

| Data | Source | Licence |
| --- | --- | --- |
| Districts | geoBoundaries gbOpen ADM2, 164 countries | per country, listed in `assets/licenses/DISTRICTS.txt`; combined file ODbL 1.0 |
| Weather by month | CHELSA V2.1, 1981-2010 | CC BY 4.0 |

To refresh them, push to the `data-job` branch (`.github/workflows/snapshot.yml`), review the result on
`data-snapshots`, then update `data-build/snapshots/PIN`.

## Added in 1.3

| Data | Source | Licence |
| --- | --- | --- |
| Photos of sights | Wikimedia Commons, one author per photo | CC0, public domain, CC BY or CC BY-SA; each photo's author and licence is in `assets/photos/photos.json` and listed in the app under About |

`data-build/photos/`: `landmarks.txt` is the wish list, `find_candidates.py` makes contact sheets (push to the
`photo-find` branch), `picks.json` is what was chosen by eye, `get_photos.py` downloads and resizes it (push to
`photo-get`, result on the `photos-v1` release). Then put the zip's SHA-256 into `data-build/photos/PIN`.

## Worldview

Borders follow Natural Earth's default (de facto) worldview. A boundary shown
does not imply any judgement on the legal status of a territory. The build can
use Natural Earth's India point of view with `WORLDVIEW=ind`.

## Region counts checked

`validate.py` checks the first-level division counts against official lists:
India 36, United States 51, Germany 16, Brazil 27, Japan 47, United Kingdom 4,
France 18, Italy 20, Spain 19; 193 UN members and 2 observers.
