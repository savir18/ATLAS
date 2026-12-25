# Atlas

Offline personal travel atlas for the desktop: mark places visited and wished for, shade countries and regions on a world map, log visits with exact or rough dates, and see how much of the world you have seen. Fully offline at runtime; your data lives in one SQLite file on your computer.

**Try it in the browser: https://savir18.github.io/ATLAS/** (your data stays in that browser)

## Download

Installers are built by GitHub Actions on every push and attached to the
[Releases](../../releases) page (`latest-…` pre-releases for development builds).
Windows: run `Atlas_x.y.z_x64-setup.exe`. The installer is unsigned, so Windows
SmartScreen shows "Windows protected your PC" the first time: choose
**More info → Run anyway**. Linux: `.AppImage` or `.deb`.

## What it does

- Offline world map (OpenStreetMap to zoom 8), globe view, 3D terrain, five themes
- Search 34,000 cities, every country and region, offline, typo-tolerant
- Places, visits with exact or fuzzy dates, wishlist; countries and states shade themselves
- Trips with great-circle arcs and one-click "Complete trip"; timeline and animated replay
- GPX treks with elevation profiles; peak lists and summit detection
- Stats against 193/195/all countries; 39 badges
- Packing lists, budgets, time zones, printable itineraries and calendar files
- Insights: on this day, year in review, goals, closest countries to complete
- Trips that know the best months, the usual weather at each stop, and a shorter way round
- A 3D hologram of the world with real mountains, your travels as beams and arcs, and where to go in each month
- Eight geography games with a daily challenge: guess the place from a 4K photo, pin cities, flags, capitals and more
- Posters, 4K replay video, photos, Google location history import
- CSV/JSON import, JSON/GeoJSON/CSV/GPX export, automatic and encrypted backups
- No network, no account: your data is one SQLite file

See the [user guide](docs/USER_GUIDE.md).

## Develop

```sh
npm ci
make -C data-build dev CITIES=ne   # reference data, borders, glyphs (no basemap, small city list)
npm run check                      # typecheck, unit tests, Rust tests
npm run dev:web                    # browser build on http://127.0.0.1:8787
npm run e2e                        # smoke flow + offline guard (needs dev:web running)
npm run e2e:features               # planning, insights, photos, posters (empty database)
npm run e2e:games                  # plays every game (empty database)
npm run e2e:holo                   # the hologram (empty database)
npm run e2e:everyday               # a new person's first minutes; MOBILE=1 plays it on a phone (empty database)
npm run e2e:scale                  # 5,000 places and 30,000 visits (empty database)
npm run tauri dev                  # the real desktop app
```

`make -C data-build all` builds everything, including the ~400 MB basemap
(needs the `pmtiles` CLI and internet access). CI does this automatically.

## Documents

- [docs/SPEC.md](docs/SPEC.md): the project brief
- [docs/PLAN.md](docs/PLAN.md): architecture, data pipeline and the 13-phase build plan
- [docs/DECISIONS.md](docs/DECISIONS.md): log of departures from the spec or plan
- [docs/CHANGELOG.md](docs/CHANGELOG.md): what changed in each version
- [docs/USER_GUIDE.md](docs/USER_GUIDE.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md)
