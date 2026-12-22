# Changelog

## 0.1.0 (in progress)

Phases 0 to 3 of the plan: foundation, map and places, visits and shading, stats.

- Rust core: SQLite with versioned migrations and pre-migration backups, atomic
  batches, read-only reference database, PMTiles v3 reader, `atlas://` asset protocol
- Data pipeline: Natural Earth countries and regions (with over-detailed countries
  grouped into real first-level divisions), GeoNames cities with FTS5 and trigram
  search, simplified display borders, Noto glyphs, Protomaps basemap extract,
  size gate and validator
- App: map with explore and status modes, search palette, place and area cards,
  visit editor with fuzzy dates, manual overrides, wishlist, places and countries
  panels, stats panel, settings with export/import/backup, trash, onboarding
- Offline guard: strict CSP, no URL literals in app code, no HTTP client crates,
  and an end-to-end test that fails on any external request
