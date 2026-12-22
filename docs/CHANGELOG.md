# Changelog

## 1.0.0

Phase 12: import, backup, accessibility, performance, docs. All 13 phases of the plan are in.

- CSV import with automatic column matching, a preview of problems and duplicates, and one-step undo
- Backups: automatic rolling copies on a schedule (default every 7 days, keep 10), optional
  AES-256-GCM passphrase encryption, restore that validates the file and keeps your current data first
- Sample-data demo in a separate database, from first-run setup or Settings
- Accessibility: axe checks on all 11 screens, WCAG AA text contrast in every theme,
  keyboard-reachable panels, labelled controls, reduced motion respected
- Performance on 5,000 places and 30,000 visits: stats 89 ms, badges 191 ms, replay frame 0.1 ms
- Export/import round trip tested end to end; no hard-coded UI text (tested)
- User guide, architecture and data sources documents; installer size gate in CI
- Country cards: flag, capital, currency, official languages, time zones (as UTC offsets), driving side,
  landlocked, clickable neighbours, calling code, internet domain, plug types and voltage

## 0.4.0

Phases 10 and 11: 3D terrain and achievements.

- 3D terrain (T) from Mapterhorn elevation data: a coarse world layer built in,
  regional packs (Himalaya, Alps, Western Ghats) published next to the installers;
  exaggeration, tilt and hillshade controls; a hint where no detailed terrain exists;
  pack manager in Settings validates files before installing
- 39 achievements across bronze, silver and gold, computed from your data and
  revoked if the qualifying data is deleted; unlock dates come from the qualifying
  trip, visit, trek or ascent, and are marked approximate when the date is fuzzy
- Fix: adding trip stops quickly no longer loses the next search

## 0.3.0

Phase 9: globe, map modes, themes.

- Globe projection toggle (G) with atmosphere, space background and an optional gentle idle spin
- Scratch map (C): grey land, visited countries filled and hatched, no labels or roads
- Heatmap (H): regions coloured by number of visits or days spent
- Poster mode (P): hides every control for clean screenshots
- Vintage, Minimal and High-contrast themes; colour-blind-safe shading option; UI size slider
- Peak lists: stricter matching, spaceless name matching

## 0.2.0

Phases 5 to 8: trips, timeline and replay, treks, peaks.

- Trips: ordered stops with drag-and-drop, arrive/depart dates, leg modes with
  great-circle arcs (split at the antimeridian), distance and time estimates,
  status flow, "Complete trip" with a preview that logs all visits in one undoable step,
  "Add to trip" from any place, and "promote from wishlist" in bulk
- Timeline grouped by year with filters; animated replay with scrubber, speed,
  step and jump-to-year; fuzzy dates spread inside their month or year
- Treks: GPX import (tracks, routes, waypoints) with spike removal, elevation
  smoothing, distance, climb, moving time; elevation profile linked both ways to
  the map; camps and day-by-day stages; original file kept compressed; GPX export
- Peaks: bundled lists with progress, logging ascents with fuzzy dates, "next up",
  map overlay, user lists from CSV or JSON, and summit detection on GPX tracks
- Stats: distance now uses completed trips' legs; trek and peak totals; country
  cards show first/last visit, days spent and peaks bagged

## 0.1.0

First downloadable build (Windows installer, Linux AppImage and .deb).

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
