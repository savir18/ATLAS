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
| Glyphs | Noto Sans (Regular, Medium, Italic, Devanagari) via protomaps/basemaps-assets | SIL OFL 1.1 | copied at a pinned commit |
| Sprites | protomaps/basemaps-assets | MIT (from tangrams/icons) | copied |
| Map style | `@protomaps/basemaps` | BSD-3-Clause | generated at runtime |

## Worldview

Borders follow Natural Earth's default (de facto) worldview. A boundary shown
does not imply any judgement on the legal status of a territory. The build can
use Natural Earth's India point of view with `WORLDVIEW=ind`.

## Region counts checked

`validate.py` checks the first-level division counts against official lists:
India 36, United States 51, Germany 16, Brazil 27, Japan 47, United Kingdom 4,
France 18, Italy 20, Spain 19; 193 UN members and 2 observers.
