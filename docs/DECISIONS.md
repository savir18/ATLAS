# Decisions

One dated line per departure from SPEC.md or PLAN.md, newest first.

- 2026-12-22: Blocking questions answered with the plan's defaults (owner asked to proceed at full speed): personal use first; Natural Earth default (ISO) worldview, with the India view built as an option; labels in Latin, Cyrillic, Devanagari and Arabic from bundled Noto glyphs, CJK from system fonts.
- 2026-12-22: Builds and installers are produced by GitHub Actions, not on the owner's computer. The cloud workspace that writes the code cannot reach the map data hosts; Actions runners can. Windows (the owner's OS) and Linux build on every push; macOS on release tags only, to save private-repo minutes.
- 2026-12-22: PMTiles is read by a ~200-line reader in atlas-core instead of the `pmtiles` crate. The crate is async (tokio) and pulls an HTTP client; the plan's offline guard forbids HTTP clients in the release tree. Tile IDs are tested against 300 values from the reference JavaScript implementation.
- 2026-12-22: Display borders ship as simplified GeoJSON (mapshaper, admin-0 20%, admin-1 12%, 0.0001° precision, 6.5 MB) instead of tippecanoe-built `borders.pmtiles`. Feature state keys on the same stable `fid` as reference.sqlite. Avoids a native build dependency; revisit if load time or memory exceed budget.
- 2026-12-22: Basemap style comes from the official `@protomaps/basemaps` layer generator, with buildings, POIs, minor roads, shields and OSM boundary lines removed, rather than a hand-written style. It matches the tile schema exactly and handles Devanagari font switching.
- 2026-12-22: Point-in-polygon runs on the main thread with an R*Tree prefilter and parsed-geometry cache; the Web Worker is deferred until a benchmark shows it is needed. Lookups use admin-1 polygons only (they tile every country), so huge admin-0 outlines are never parsed.
- 2026-12-22: Charts in v0.1 are small hand-written SVG components instead of uPlot; uPlot arrives with the elevation profile in Phase 7.
