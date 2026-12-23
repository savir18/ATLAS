# Architecture

Rust owns every byte on disk; TypeScript owns all domain logic and rendering.

```text
WebView (Svelte 5, TypeScript)
  features/      screens and cards
  map/           MapLibre controller, style builder, map sync (pure)
  data/          bridge, repositories, store (Svelte runes), change events, undo
  core/          pure logic: dates, search, geo, status, stats, trips, replay,
                 gpx, peaks, achievements, csv import, colour checks
        |  invoke (db_select, db_execute, db_batch, backup..., pack...)
        |  atlas://  (tiles, dem, glyphs, sprites, data, licenses)
Rust core (crates/atlas-core): db + migrations, PMTiles reader, asset server,
  terrain packs, backups (rolling, encrypted, validated restore)
Tauri shell (src-tauri): commands and the atlas:// protocol
Disk: atlas.sqlite (user data) + read-only reference.sqlite + PMTiles + glyphs
```

## Rules

- **Derived state is never stored.** Visited status, shading, stats and badge
  progress are computed from visits and overrides (`core/status.ts`,
  `core/stats.ts`). The one stored result is `achievements_unlocked`.
- **`src/core` is pure**: no DOM, no Tauri, no map. Every function is unit-tested.
- **One write path**: repository functions run one transaction (`db_batch`) and
  emit a `DataChanged` event naming the tables touched; the store reloads them.
- **Nothing in app code holds a URL.** The offline guard checks this four ways:
  a strict CSP, a scan for URL literals, no HTTP client crates in the release
  dependency tree, and an end-to-end test that fails on any external request.

## Two databases

| File | Holds | Opened |
| --- | --- | --- |
| `atlas.sqlite` | everything you enter, GPX originals gzip-compressed | read-write, WAL |
| `reference.sqlite` | countries, regions with full-detail polygons and R*Tree, cities with FTS5 and trigram indexes, peaks and lists | attached read-only as `ref` |

Migrations in `migrations/` are numbered, add-only and never edited after
release. Before any pending migration, the app writes
`backups/pre-migration-vN-<time>.sqlite`. A database from a newer app opens
read-only.

## Map

`map/style.ts` builds the whole MapLibre style from a theme, a mode and the
installed data: the Protomaps basemap layers (with buildings, POIs, minor roads
and OSM boundaries removed), Natural Earth borders as GeoJSON keyed by stable
`fid`s, shading through feature state, pins, trips, treks, peaks and terrain.
Switching mode changes paint properties only; switching theme rebuilds the
style and re-applies state.

## Development loop

`atlas-devserver` serves the same Rust core over HTTP on 127.0.0.1 so the UI
runs in Chromium for Playwright tests and screenshots. CI runs unit tests, Rust
tests, the offline guard, the data build and validator, and the end-to-end
suite against the real data, then builds installers for Windows and Linux
(macOS on release tags).
