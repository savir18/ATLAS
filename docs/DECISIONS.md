# Decisions

One dated line per departure from SPEC.md or PLAN.md, newest first.

- 2026-12-23: Contour lines are computed in the app by maplibre-contour (BSD-3-Clause, no dependencies) from the terrain packs, instead of a separate contour pack. No extra download, and lines match the 3D surface. Detail follows the packs (zoom 9 to 10).

- 2026-12-23: The owner asked for as many features as possible, so SPEC section 12 (stretch backlog, "do NOT build now") is now in scope. Built: nearby wishes, season tags, time zones, packing, budget, itinerary and calendar export, stage planner, trek comparison, photos, on this day, companions, year in review, goals, gap finder, posters, replay video, Google Takeout, merging files. Not built: climate-derived seasons (no suitable openly licensed grid checked yet), district packs.
- 2026-12-23: The itinerary is exported as a self-contained HTML page to print or save as PDF, not as a PDF directly. Generating PDF text in Indian and other complex scripts would need an embedded shaping engine; the browser already has one.
- 2026-12-23: Photos store only a 480 px preview in the user database. Originals are never copied, moved or changed, so backups stay small.
- 2026-12-23: Exchange rates are typed by the user. A bundled rate table would be wrong within weeks and the app never goes online.
- 2026-12-23: Replay records with the web view's MediaRecorder (MP4 where available, else WebM) instead of GIF, which is larger and limited to 256 colours.

- 2026-12-22: Phase 4 completed after the fact: country cards now carry capital, currency, official languages, time-zone offsets, driving side, landlocked, neighbours, calling code, TLD, plugs/voltage and a flag. Wikidata cannot be reached from the workspace, so CI runs the SPARQL query on every data build and publishes the response next to the screenshots for committing as the snapshot. Neighbours come from shared Natural Earth boundary vertices rather than Wikidata P47, which lists maritime neighbours too. Ethiopia shows as coastal in the geometry check because Natural Earth's Somaliland has no ISO code; the landlocked list wins.

- 2026-12-22: Phase 10 task 1 done. Mapterhorn's attribution.json lists only open terms: CC BY 2.5–4.0, CC0, public domain (USGS, ASTER), Datenlizenz Deutschland, UK/Canada/France/Taiwan/Romania/Estonia open government licences, the Copernicus DEM licence and Japan GSI terms; none is non-commercial or no-redistribution. Terrain stays on Mapterhorn, with the full source list shipped in About & Licenses.
- 2026-12-22: Five themes (Light, Dark, Vintage, Minimal, High contrast) plus a colour-blind-safe option using Okabe–Ito colours. Every theme is unit-tested for WCAG AA text contrast and for wishlist/partial/visited separation under protanopia, deuteranopia and tritanopia.
- 2026-12-22: Peak list matching rejects a same-name GeoNames feature whose height differs by more than 50 m and keeps the curated entry (Black Mesa, OK matched a different 1,597 m mesa).

- 2026-12-22: Peaks come from GeoNames allCountries (PK, MT, VLC; surveyed heights from 800 m, DEM-only heights from 2,500 m) instead of Wikidata SPARQL, which is unreliable for bulk pulls from CI. Curated lists (eight-thousanders, both Seven Summits, US state high points, 25 Indian states) are matched to GeoNames by name and distance with a disagreement report; country high points and Alpine 4000ers are generated. Assam, Punjab and Uttar Pradesh are left out of the Indian list until verified.
- 2026-12-22: The Alpine 4000ers list is "all named GeoNames summits of 4,000 m or more in the Alps", not the UIAA's 82; the list description says so.
- 2026-12-22: Phase 0 size spike, measured in CI: the zoom 0-8 basemap is 566 MB (plan estimate 250-450 MB), the whole install 647 MB, inside the 1 GB budget. Zoom 8 stays.
- 2026-12-22: The Windows installer uses NSIS with compression off: tiles are already compressed, and LZMA over 560 MB only slows the build. Installer: 621 MB.
- 2026-12-22: macOS builds run only on release tags (the account's macOS runner type is limited and costs 10x minutes on a private repo).
- 2026-12-22: Natural Earth regions that are finer than the country's real first-level division are grouped: UK (4 nations), France (18 regions), Italy (20), Spain (19), Philippines (17), Slovenia, Latvia, Uganda, North Macedonia. Validated counts: IN 36, US 51, DE 16, BR 27, JP 47.

- 2026-12-22: Blocking questions answered with the plan's defaults (owner asked to proceed at full speed): personal use first; Natural Earth default (ISO) worldview, with the India view built as an option; labels in Latin, Cyrillic, Devanagari and Arabic from bundled Noto glyphs, CJK from system fonts.
- 2026-12-22: Builds and installers are produced by GitHub Actions, not on the owner's computer. The cloud workspace that writes the code cannot reach the map data hosts; Actions runners can. Windows (the owner's OS) and Linux build on every push; macOS on release tags only, to save private-repo minutes.
- 2026-12-22: PMTiles is read by a ~200-line reader in atlas-core instead of the `pmtiles` crate. The crate is async (tokio) and pulls an HTTP client; the plan's offline guard forbids HTTP clients in the release tree. Tile IDs are tested against 300 values from the reference JavaScript implementation.
- 2026-12-22: Display borders ship as simplified GeoJSON (mapshaper, admin-0 20%, admin-1 12%, 0.0001° precision, 6.5 MB) instead of tippecanoe-built `borders.pmtiles`. Feature state keys on the same stable `fid` as reference.sqlite. Avoids a native build dependency; revisit if load time or memory exceed budget.
- 2026-12-22: Basemap style comes from the official `@protomaps/basemaps` layer generator, with buildings, POIs, minor roads, shields and OSM boundary lines removed, rather than a hand-written style. It matches the tile schema exactly and handles Devanagari font switching.
- 2026-12-22: Point-in-polygon runs on the main thread with an R*Tree prefilter and parsed-geometry cache; the Web Worker is deferred until a benchmark shows it is needed. Lookups use admin-1 polygons only (they tile every country), so huge admin-0 outlines are never parsed.
- 2026-12-22: Charts in v0.1 are small hand-written SVG components instead of uPlot; uPlot arrives with the elevation profile in Phase 7.
