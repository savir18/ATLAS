# Atlas

Offline personal travel atlas for the desktop: mark places visited and wished for, shade countries and regions on a world map, log visits with exact or rough dates, and see how much of the world you have seen. Fully offline at runtime; your data lives in one SQLite file on your computer.

## Download

Installers are built by GitHub Actions on every push and attached to the
[Releases](../../releases) page (`latest-…` pre-releases for development builds).
Windows: run `Atlas_x.y.z_x64-setup.exe`. The installer is unsigned, so Windows
SmartScreen shows "Windows protected your PC" the first time: choose
**More info → Run anyway**. Linux: `.AppImage` or `.deb`.

## What works today (v0.1)

- Offline world map: OpenStreetMap basemap to zoom 8 (Protomaps), Natural Earth borders
- Search 30,000+ cities, every country and region, offline, with typo tolerance
- Click the map or search to add places; snap to the nearest town
- Visits with day, month, year or unknown dates, ratings, companions, notes
- Countries and states/provinces shade automatically; manual overrides with reset
- Explore and Status map modes, filters by status, year range and companion
- Stats: % of countries (193 / 195 / all), continents, regions per country, % of land,
  distance from home, visits per year, countries over time, extremes, days away
- Wishlist with priorities, places list, countries browser, trash with restore, undo
- Export to JSON, GeoJSON and CSV; JSON import; one-click database backup
- Light and dark themes, keyboard shortcuts (Ctrl/⌘ K to search)

The full roadmap (trips, timeline replay, GPX treks, peaks, globe, terrain,
achievements) is in [docs/PLAN.md](docs/PLAN.md).

## Develop

```sh
npm ci
make -C data-build dev CITIES=ne   # reference data, borders, glyphs (no basemap, small city list)
npm run check                      # typecheck, unit tests, Rust tests
npm run dev:web                    # browser build on http://127.0.0.1:8787
npm run e2e                        # smoke flow + offline guard (needs dev:web running)
npm run tauri dev                  # the real desktop app
```

`make -C data-build all` builds everything, including the ~400 MB basemap
(needs the `pmtiles` CLI and internet access). CI does this automatically.

## Documents

- [docs/SPEC.md](docs/SPEC.md): the project brief
- [docs/PLAN.md](docs/PLAN.md): architecture, data pipeline and the 13-phase build plan
- [docs/DECISIONS.md](docs/DECISIONS.md): log of departures from the spec or plan
- [docs/CHANGELOG.md](docs/CHANGELOG.md): what changed in each version
