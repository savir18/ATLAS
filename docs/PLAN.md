# Atlas: Offline Travel Atlas Build Plan

Plan as of 15 November 2026. Spec: [SPEC.md](SPEC.md).

## Start here

The brief is buildable as written, on the stack it names, in 13 phases. My estimate is 55 to 75 working sessions with Claude Code. Seven decisions below change how it gets built. None changes what the app does. Claude writes all of the code, tests, data scripts and documents; your part is a handful of decisions and a short look at the result each phase. Nothing in the plan costs money beyond the Claude plan you already use.

| Area | The brief says | This plan does | Why |
| --- | --- | --- | --- |
| Basemap | Build with Planetiler from an OSM planet file | Cut zoom 0 to 8 out of a pinned Protomaps daily build with `pmtiles extract --maxzoom=8` | A planet build wants a high-end machine and about 512 GB of scratch disk. An extract is one command. Planetiler stays documented as the fallback. |
| Terrain | Build DEM packs from SRTM or Copernicus | Cut packs from Mapterhorn's `planet.pmtiles` by bounding box | It is already Terrarium-encoded, 512 px, zoom 0 to 12. Its licence terms are an open item (see Risks). |
| MapLibre | v5 or later | Pin v6, at 6.9 or later | v6 shipped in July 2026 and is ESM-only with WebGL2 required. Releases 6.7 and 6.9 improved Devanagari and other complex scripts. |
| SQLite access | Tauri SQL plugin or rusqlite | rusqlite behind a small command bridge | The app needs real transactions, the online backup API, ATTACH, and a custom search function. |
| Database files | One SQLite file | `atlas.sqlite` holds all user data. A separate read-only `reference.sqlite` holds bundled data. | The user file stays a few MB and portable. Reference data can be rebuilt without touching it. |
| Country facts | mledoze/countries or equivalent | Wikidata, CLDR and the IANA time zone database | mledoze/countries is ODbL, which is share-alike. CC0 sources avoid that duty. |
| Dev loop | Tauri only | The same Rust core is also served on localhost in development, so the UI runs in Chromium | Claude can then run Playwright and look at screenshots of the map. The shipped app is unaffected. |

What to do first:

1. Answer the five questions in the next section, or accept the defaults.
2. Have Claude install the toolchain listed under Building it with Claude.
3. Create the repo. Save the brief as `docs/SPEC.md` and this plan as `docs/PLAN.md`.
4. Run Phase 0. It opens with three short spikes, each of which can overturn a decision in the table above.

## Blocking questions

None of these stops Phase 0. Each has a default the plan uses until you say otherwise.

| # | Question | Default | What your answer changes |
| --- | --- | --- | --- |
| 1 | Where will Claude Code run? | Locally, in the repo folder on your own computer | The build needs your display for the Tauri window, about 5 GB of disk for data work, and open downloads at data-build time. A cloud session has none of those. |
| 2 | Which OS do you develop on, and which must work on day one? | Develop on your OS. CI builds Windows, macOS and Linux from Phase 0. | Which WebView gets the Phase 0 performance spike. Linux uses WebKitGTK, the one I trust least for WebGL speed. |
| 3 | Is this for you alone, or will you publish it? | Personal first, open-source release later | Public release adds ODbL share-alike duties for any OSM-derived database, and the boundary question in row 4. |
| 4 | Which boundary worldview is the default? | Natural Earth's ISO point of view, as the brief says | If you publish in India, the India point of view should be the default. Indian law penalises maps of India that depart from the Survey of India's depiction. See Risks. |
| 5 | Which label scripts must v1 cover? | English labels, local name as a second line. Bundled glyphs for Latin, Cyrillic, Devanagari and Arabic. CJK drawn from system fonts. | Glyph size (2 to 10 MB, more with extra scripts) and which screenshot checks Phase 1 runs. |

## What it costs

Nothing beyond the Claude plan you already use. Every tool, library and dataset in the plan is free and open, and no step needs an API key, a rented server or a paid account.

| Need | Free route this plan uses | Paid option it avoids |
| --- | --- | --- |
| Coding agent | Claude Code, which is [included in paid Claude plans](https://support.claude.com/en/articles/11145838) and not in the free one. This is the only cost. | Pay-per-token API credits |
| Basemap | An extract from Protomaps' free daily build | A rented server for a planet build, or a commercial tile service |
| Terrain | An extract from Mapterhorn's free download, or Copernicus DEM | Commercial terrain tiles behind an API key |
| Borders, cities, facts, peaks | Natural Earth, GeoNames, Wikidata, CLDR, IANA tz | Commercial geocoding or country-data APIs |
| Fonts, icons, flags | Noto Sans, Protomaps sprites, flag-icons | Licensed fonts or icon sets |
| Build machine | Your own computer. No step needs more than a normal laptop. | Cloud build machines |
| Code hosting and CI | A public GitHub repo. [Standard runners are free for public repositories](https://docs.github.com/en/billing/concepts/product-billing/github-actions). | Private-repo minutes, where macOS counts ten times |
| Installers for the other two operating systems | The same free runners build Windows, macOS and Linux | Buying or renting other machines |
| Testing the real app | Playwright, and Tauri's embedded WebDriver on all three systems | A paid third-party macOS driver |
| Code signing | None. Installers are unsigned, and the user guide explains the one-time OS warning. | Apple's developer programme; a Windows signing certificate |
| Distribution | GitHub Releases | Paid hosting |

Three things keep it at zero:

- **Stay inside your plan's limits.** Claude Code on a plan has session and weekly limits. When a phase hits one, wait for the reset. Decline any offer of usage credits, and do not set an `ANTHROPIC_API_KEY` environment variable, because Claude Code then bills that key instead of your plan.
- **Keep the repo public, or keep CI small.** A private repo still gets a free monthly allowance. In that case run the macOS job only on release tags, or skip CI and rely on `npm run check` on your machine.
- **Never sign up for a tile or geocoding service.** If Claude proposes one while solving a problem, the answer is no; the offline rule already forbids it.

## Risks and corrections to the brief

Nothing here makes the app infeasible offline or inside the 1 GB budget. Four items need a decision from you, marked in the last column. I am not a lawyer; the licence rows are flags to check, not legal advice.

### Technical

| Risk | What I found | What the plan does |
| --- | --- | --- |
| MapLibre moved to v6 | [v6.0.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.0.0) shipped in [July 2026](https://maplibre.org/news/2026-08-02-maplibre-newsletter-jul-2026/). It is ESM-only and drops WebGL1. | Pin an exact 6.x version. Import with `import * as maplibregl`. Tell Claude to read the v6 migration guide before writing map code. |
| Globe with terrain | Terrain on the globe has worked since [v5.0.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v5.0.0), with fixes still landing in [later releases](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v5.8.0). | Terrain mode opens in Mercator. Globe with terrain is a toggle that Phase 10 checks before it is enabled by default. |
| PMTiles through Tauri | Tauri's asset protocol [answers range requests](https://docs.rs/crate/tauri/2.11.0/source/src/protocol/asset.rs). The one [public thread](https://github.com/orgs/tauri-apps/discussions/12243) on PMTiles reports failures on Android and gives no desktop result. | Serve tiles from Rust instead: an `atlas://` protocol backed by the [pmtiles crate](https://docs.rs/pmtiles) with memory-mapped files. One request per tile, no range logic. Phase 0 spike confirms it. The fallback is pmtiles.js over the asset protocol. |
| Complex scripts in labels | Indic scripts were long a known weak spot. [v6.7](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.7.0) and [v6.9](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.9.0) improved Devanagari, Khmer and Burmese, and draw Arabic and Hebrew without the RTL plugin. | Pin 6.9 or later. Phase 1 has a screenshot check of labels in Devanagari, Tamil, Arabic, CJK and Cyrillic. |
| 60 fps on every WebView | Not verified. WebKitGTK on Linux is the likely slow one. | Phase 0 spike: 5,000 clustered pins, the borders layer and three GPX lines, measured on your machine. |
| Coastlines will not match | Shading comes from Natural Earth at 1:10m. The basemap coast comes from OpenStreetMap. They differ by up to a few kilometres at zoom 8. | Region fills sit under the basemap's water layer, so the sea hides any overshoot. |
| Automated testing on macOS | Tauri's [WebDriver docs](https://v2.tauri.app/develop/tests/webdriver/) now cover macOS through an embedded driver. | Playwright on the dev server is the everyday loop. A WebDriver run drives the real app from Phase 0 onward. |

### Size

| Asset | What I found | What the plan does |
| --- | --- | --- |
| Basemap, zoom 0 to 8 | The full planet is about [120 GB](https://docs.protomaps.com/basemaps/downloads) and each zoom level roughly doubles the size. A zoom 0 to 6 extract was [46 MB](https://til.simonwillison.net/gis/pmtiles) in 2023. | My estimate for zoom 0 to 8 is 250 to 450 MB, inside the brief's budget. Phase 0 runs the extract with `--dry-run` to get the real figure. |
| Global coarse terrain | No published size. My estimate is 50 to 80 MB for zoom 0 to 5, and over 200 MB for zoom 0 to 6. | Ship zoom 0 to 5 in the base install only if the dry run confirms it. Otherwise terrain is packs only. |
| Regional terrain packs | A Himalaya-sized box at zoom 10 could reach about 500 MB by my arithmetic. | The pack script takes a max zoom and prints the dry-run size. Default packs stop at zoom 9. |

### Licences and boundaries

| Item | What I found | What the plan does | Needs you |
| --- | --- | --- | --- |
| Protomaps basemap | Distributed as an ODbL Produced Work; [OpenStreetMap attribution is required](https://docs.protomaps.com/basemaps/downloads). | Attribution on the map and in About & Licenses. | No |
| mledoze/countries | Licensed [ODbL 1.0](https://github.com/mledoze/countries). | Replaced by Wikidata (CC0), CLDR and IANA tz data. Plug, voltage and driving-side values also come from Wikidata, with a reviewed override file. | No |
| Peaks from OpenStreetMap | A peaks database extracted from OSM is an ODbL derivative database. | v1 peaks come from Wikidata. OSM peaks become a separate optional pack with its build script published. | Yes, if you want OSM peaks in the base install |
| Mapterhorn terrain | The [attribution page](https://mapterhorn.com/attribution) defers to a JSON file of sources. I could not confirm the licence terms. | Phase 10 starts by reading that file. If the terms do not suit, build from Copernicus DEM directly, as the brief describes. | Yes, after Phase 10 task 1 |
| Boundary worldview | Natural Earth draws [de facto boundaries by default](https://www.naturalearthdata.com/about/disputed-boundaries-policy/) and has offered point-of-view variants since version 5. Basemap tiles carry OSM's own boundary lines. | Hide the basemap's boundary layer. Draw all borders from our own Natural Earth tiles, one set per worldview, selectable in Settings. | Yes: question 4 |
| Publishing in India | Publishing a map of India that departs from the Survey of India's boundaries [can carry criminal penalties](https://www.mondaq.com/india/publishing/812872/maps-in-publications-permissions-restrictions-and-legal-consequences). | If you plan a public release in India, default to the India point of view and get proper advice before shipping. | Yes: question 3 |
| Admin-1 currency | Not verified. Natural Earth can lag real changes to states and provinces. | Phase 1 checks region counts for India and five other countries against official lists. A patch file corrects any gaps. | No |

## Architecture

Rust owns every byte on disk; TypeScript owns all domain logic and rendering. That split keeps the Rust layer small and generic, and puts everything worth unit-testing in pure TypeScript functions.

```text
+--------------------------------------------------------------------------+
| WebView: Svelte 5 and TypeScript                                         |
|  Screens and panels | Map controller  | Stores and repos | Web Worker    |
|  Svelte components  | MapLibre GL JS 6| typed queries    | geo, dates,   |
|  command palette    | style builder,  | change events    | stats, GPX,   |
|  themes as CSS      | modes, feature- | undo stack       | achievements, |
|  tokens             | state shading   |                  | pure functions|
+--------------------------------------------------------------------------+
                                   ^  v
+--------------------------------------------------------------------------+
| Bridge: invoke commands for data, atlas:// for tiles, glyphs and sprites |
+--------------------------------------------------------------------------+
                                   ^  v
+--------------------------------------------------------------------------+
| Rust core (atlas-core): the only code that touches disk                  |
|  SQLite access      | Tile reader     | File I/O         | Backup        |
|  rusqlite,          | pmtiles,        | GPX, CSV, JSON   | online backup |
|  migrations,        | memory-map,     | import and       | API, rolling, |
|  atomic batches     | pack registry   | export           | encrypted     |
+--------------------------------------------------------------------------+
                                   ^  v
+--------------------------------------------------------------------------+
| Local disk: nothing leaves it                                            |
|  atlas.sqlite       | reference.sqlite| PMTiles archives | Glyphs and    |
|  all user data      | bundled,        | basemap, borders,| sprites: fonts|
|                     | read-only       | DEM              | icons, flags  |
+--------------------------------------------------------------------------+
```

Read it top to bottom: the WebView never opens a file, and the Rust core never decides anything about travel data. Everything between them crosses the bridge.

### Rules that hold everywhere

- **Derived state is never stored.** Visited status, shading levels, stats and achievement progress are computed from visits and overrides. The one stored result is `achievements_unlocked`, which the brief asks for.
- **`src/core` is pure.** No DOM, no Tauri imports, no map objects. It takes plain data and returns plain data. A lint rule enforces the boundary.
- **One write path.** Every change goes through a repository function that runs one transaction and then emits a `DataChanged` event naming the tables touched. Stores, map layers and the achievements engine all listen to that one event.
- **Heavy work runs in one Web Worker.** GPX processing, stats, point-in-polygon batches and achievement evaluation.
- **Nothing in app code holds a URL.** Tiles, glyphs, sprites and flags all load through `atlas://`.

### Key decisions

| Concern | Decision | Why |
| --- | --- | --- |
| Tile serving | `atlas://tiles/{archive}/{z}/{x}/{y}`, plus `atlas://glyphs/...` and `atlas://sprites/...`, handled in Rust | One choke point for everything the map loads. The content security policy then allows only `self` and `atlas:`. |
| Database bridge | Three commands: `db_select`, `db_execute`, `db_batch` (atomic). Typed repositories live in TypeScript. | Far less Rust than one command per entity, and queries sit next to the logic that uses them. |
| Region shading | Our own `borders.pmtiles` with stable numeric feature ids. Styling reads `feature-state` (`status`, `count`, `days`). | Saving a visit updates a few feature states. No geometry is re-uploaded. |
| Point-in-polygon | Full-detail Natural Earth polygons in `reference.sqlite` with an R\*Tree index on bounding boxes. The worker fetches candidates and runs turf. | Indexed lookups stay under a millisecond each, including batch imports. |
| Pins | One clustered GeoJSON source. Status and type are feature properties; filters are style expressions. | Thousands of points with no per-pin DOM. |
| Arcs | Great-circle polylines sampled to 64 points and split at the antimeridian, emitted as GeoJSON lines | The same geometry is correct in Mercator and on the globe. |
| Themes | `themes/*.json` tokens feed CSS variables and a pure `buildStyle(theme, mode, worldview, lang)` function | Adding a theme is one JSON file. The style output is snapshot-tested. |
| Map modes | A `ModeDefinition` lists visible layers, panels, shortcut and camera policy. Switching toggles layer properties; it does not reload the style. | Camera and sources survive a mode switch. |
| Replay | `frameAt(t, timeline)` is a pure function returning visible pins, arc progress, filled regions and counters | Deterministic, so frames can be exported later. |
| Undo | Soft delete on every user table, plus an in-memory stack of inverse operations. Bulk actions carry a `batch_id`. | "Complete trip" is undone by deleting one batch. |
| Search | FTS5 with diacritic removal and prefix matching, then a trigram index for typos, ranked by match quality and population | Meets the fuzzy and diacritic-insensitive requirement without an extension. |
| Dev mode | `atlas-devserver` wraps the same Rust core over HTTP on 127.0.0.1, development builds only | Playwright and screenshots work in Chromium on any OS. |

### What happens when you save a visit

1. The visit editor calls `visits.create()` in the repository layer.
2. The repository asks the worker for the place's country and region if they are not yet cached, then writes one transaction.
3. `DataChanged { visits, places }` fires.
4. The shading module re-reads two status views and sets feature state on the affected region and country.
5. Stores refresh the place card, timeline and filters.
6. After a 250 ms debounce, the worker recomputes stats and re-evaluates achievements. New unlocks raise a toast.

## Repository structure

One repo holds the app, the Rust core, the data-build scripts and the documents Claude works from. Built data files stay out of git; a committed manifest records their sizes and hashes.

```text
atlas/
  CLAUDE.md                  rules Claude reads every session, under 80 lines
  docs/
    SPEC.md                  the brief, unchanged
    PLAN.md                  this plan
    DECISIONS.md             one dated line per departure from SPEC or PLAN
    ARCHITECTURE.md  DATA_SOURCES.md  USER_GUIDE.md  CHANGELOG.md
    plans/phase-NN.md        task-level plan, written when a phase starts
    checklists/phase-NN.md   manual test checklist for that phase
  src/                       frontend: Svelte 5, TypeScript strict, Vite
    core/                    pure logic, colocated *.test.ts files
      dates/ geo/ search/ stats/ trips/ replay/ gpx/ peaks/ achievements/
    data/                    bridge client, repositories, change events, undo
    map/                     MapLibre controller, style builder, modes, layers
    features/                one folder per screen
      places/ trips/ treks/ peaks/ countries/ timeline/ stats/
      achievements/ settings/ about/ onboarding/
    ui/                      shared components, command palette, toasts
    workers/                 compute.worker.ts, hosts src/core
    themes/                  light, dark, vintage, minimal, high-contrast (.json)
    i18n/                    en.json
  crates/
    atlas-core/              db, migrations, tiles, packs, backup, file I/O
    atlas-devserver/         dev-only HTTP wrapper around atlas-core
  src-tauri/                 thin shell: commands, atlas:// protocol, CSP, bundling
  migrations/                0001_init.sql, 0002_..., user database only
  data-build/                reproducible dataset scripts, one folder per asset
    Makefile                 one target per asset, plus all and size-report
    basemap/ borders/ cities/ countries/ peaks/ terrain/ glyphs/ flags/
    reference-schema.sql
    manifest.json            sizes, hashes, source versions, licences
  assets/                    build outputs, git-ignored
    basemap.pmtiles  borders.pmtiles  reference.sqlite
    glyphs/  sprites/  flags/
  tests/
    fixtures/                small GPX, CSV, tiny .pmtiles, sample atlas.sqlite
    e2e/                     Playwright: smoke flows, offline guard, screenshots
    bench/                   generated large dataset and timing script
  .claude/                   settings.json (hooks, permissions), agents/
  .github/workflows/         ci.yml, release.yml
```

Three boundaries matter more than the rest:

- `src/core` imports nothing from `data`, `map`, `ui`, `features` or `@tauri-apps`.
- `crates/atlas-core` has no Tauri dependency, so `cargo test` covers it without a window.
- `data-build` may use the network. Nothing under `src`, `crates` or `src-tauri` may.

## Data model

The brief's tables stand. The changes below remove array columns, pin down what "visited" means at each level, and keep anything derived out of storage.

### Two files

| File | Holds | Opened as | Changes when |
| --- | --- | --- | --- |
| `atlas.sqlite` | Everything the user creates, including raw GPX files as compressed blobs | Read-write, WAL mode, foreign keys on | The user edits data, or a migration runs |
| `reference.sqlite` | Countries, facts, admin-1 regions and polygons, cities and search indexes, peaks, peak lists, dataset versions | Attached read-only as `ref` | The data-build pipeline produces a new version |

Moving your data to another machine means copying one file, `atlas.sqlite`. The Export screen writes a clean single-file copy with `VACUUM INTO`, so no WAL sidecar files travel with it.

### Core tables

```sql
CREATE TABLE places (
  id            TEXT PRIMARY KEY,        -- UUIDv7
  type          TEXT NOT NULL CHECK (type IN
                ('country','region','district','town','trek','peak','custom')),
  name          TEXT NOT NULL,
  lat           REAL,
  lon           REAL,
  ref_kind      TEXT,                    -- country | admin1 | admin2 | city | peak
  ref_id        TEXT,                    -- key of the reference row, if any
  country_iso2  TEXT,                    -- found by point-in-polygon
  admin1_code   TEXT,
  admin2_code   TEXT,                    -- only when a district pack is installed
  located_with  TEXT,                    -- boundary data version and worldview used
  wishlist      INTEGER NOT NULL DEFAULT 0,
  wishlist_added_at TEXT,
  priority      TEXT CHECK (priority IN ('low','med','high')),
  notes         TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  deleted_at    TEXT                     -- soft delete; the trash view filters on this
);

CREATE TABLE visits (
  id             TEXT PRIMARY KEY,
  place_id       TEXT NOT NULL REFERENCES places(id),
  start_date     TEXT,                   -- padded ISO date: "2019" is stored 2019-01-01
  end_date       TEXT,
  date_precision TEXT NOT NULL CHECK (date_precision IN
                 ('day','month','year','unknown')),
  notes          TEXT,
  rating         INTEGER CHECK (rating BETWEEN 1 AND 5),
  trip_id        TEXT REFERENCES trips(id),
  batch_id       TEXT,                   -- set by bulk actions such as Complete trip
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  deleted_at     TEXT
);

CREATE TABLE region_overrides (
  level      TEXT NOT NULL CHECK (level IN ('country','admin1','admin2')),
  code       TEXT NOT NULL,
  state      TEXT NOT NULL CHECK (state IN ('visited','not_visited','wishlist')),
  note       TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (level, code)
);
```

### Changes from the brief's model

| Brief | Plan | Reason |
| --- | --- | --- |
| `places.parent_ids` | `country_iso2`, `admin1_code`, `admin2_code`, stamped with `located_with` | Queryable and indexable. The stamp tells the app which places to re-locate after a boundary update or a worldview change. |
| `companions[]`, `tags`, `links[]` arrays | Junction tables `visit_companions`, `trek_companions`, `place_tags`, `visit_tags`. Links stay as a JSON text column. | Filters by companion and tag become plain joins. |
| `trip_legs.distance_km`, `est_duration` | Not stored. Computed from stop coordinates and per-mode speeds in Settings. | They are derived values. |
| `treks` stat columns | Kept, with a `stats_version` column | They are a cache of a pure function of the raw GPX. The version lets a parameter change trigger a recompute. |
| `treks.gpx_raw or file path` | `trek_files(trek_id, gpx_gzip, original_name, sha256)` | Keeps the one-file promise and export fidelity. |
| `peak_lists` in reference data only | Bundled lists in `ref`. User lists in `user_peak_lists` and `user_peak_list_items`. | The brief asks for imported and custom lists. |
| `achievements_def` table | `src/core/achievements/definitions.json`, shipped with the code | Adding an achievement is a JSON edit and a test. |
| No soft delete columns listed | `deleted_at` on every user table | Trash view and undo. |
| `settings` columns | Key and JSON value rows | New settings need no migration. |

### What "visited" means

| Level | Counts as visited when | Shown as partial | Shown as fully visited |
| --- | --- | --- | --- |
| Region (admin-1) | A live visit exists on a place located in it, or its override is `visited`. An override of `not_visited` wins over visits. | Only with a district pack: some but not all districts visited | Otherwise |
| Country | Any region in it is visited, or a visit exists on the country itself, or its override is `visited` | Visited, but not every region is, and there is no country-level visit or `visited` override | Every region visited, or a country-level visit, or a `visited` override |

Wishlist shading applies when a place inside is on the wishlist, or the override is `wishlist`, and the area is not visited. "Planned" is derived too: a place is planned when it is a stop on a trip whose status is `planned` or `ongoing`.

### Dates

Dates are stored as padded ISO strings plus a precision. Plain text sorting is then chronological, and the formatter shows only what the precision allows. Unknown dates are `NULL` and sort last. Stats that need real durations, such as days away, use day-precision ranges only and say so on screen.

### Migrations and safety

- Files in `migrations/` are numbered and never edited after release. A `schema_migrations` table records version, time and checksum.
- Before any pending migration runs, the app writes `backups/pre-migration-v{N}-{timestamp}.sqlite` with `VACUUM INTO`.
- Each migration runs in one transaction. Migrations only add: new tables, new columns, new indexes. A rename is a new column plus a copy.
- A database written by a newer app version opens read-only with a clear message.
- `reference.sqlite` carries a `meta` table of dataset versions and dates. The country card footer and the About screen read it.

### Open point

The brief's size budget mentions photos attached by reference path, but section 3 does not list photos in scope. The plan creates an `attachments` table in Phase 0 and builds no photo UI in v1. Say so if you want basic attach-by-path in Phase 12.

## Data build pipeline

Every bundled asset comes from one `make` target that downloads a pinned source, builds the output into `assets/`, and updates `data-build/manifest.json`. Sizes below are my estimates until the Phase 0 dry runs replace them.

| Asset | Source | Licence | How it is built | Estimated size | Phase |
| --- | --- | --- | --- | --- | --- |
| `basemap.pmtiles` | Protomaps daily build, pinned by date | ODbL Produced Work, OSM attribution | `pmtiles extract` to zoom 8 | 250 to 450 MB | 1 |
| `borders.pmtiles` | Natural Earth 10m admin-0 (one layer per worldview) and admin-1 | Public domain | tippecanoe, zoom 0 to 8, stable feature ids | 20 to 50 MB | 1 |
| Region polygons for lookups | Same Natural Earth files, full detail | Public domain | Script loads them into `ref.admin_geom` with an R\*Tree index | 20 to 40 MB | 1 |
| Cities and search index | GeoNames `cities15000`, with a build option for 5000 or 1000 | CC BY, attribution required | Script loads rows and alternate names, builds two FTS5 indexes | 5 to 30 MB | 1 |
| Glyphs and sprites | Noto Sans, Protomaps basemap sprites | SIL OFL for fonts; check sprite licence at build | Glyph PBF ranges for the scripts chosen at build time | 2 to 10 MB | 1 |
| Country facts | Wikidata, CLDR, IANA tz database, Natural Earth attributes | CC0, Unicode licence, public domain | Saved SPARQL queries, a committed response snapshot, and a reviewed override file | Under 2 MB | 4 |
| Flags | flag-icons, as the brief suggests | MIT per the brief; confirm at build | Copy SVGs, record licence file | About 2 MB | 4 |
| Peaks and lists | Wikidata for the peaks table; hand-checked JSON for each list | CC0 for Wikidata | Query mountains with coordinates and elevation; validate lists against a JSON schema | A few MB | 8 |
| Terrain | Mapterhorn `planet.pmtiles`, zoom 0 to 12 | To confirm in Phase 10 | `pmtiles extract` by bounding box and max zoom | Tens to hundreds of MB per pack | 10 |

The commands, to be confirmed against current tool versions when each target is written:

```sh
# Basemap: check the size first, then download
pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles \
  assets/basemap.pmtiles --maxzoom=8 --dry-run
pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles \
  assets/basemap.pmtiles --maxzoom=8

# Borders for display: one admin-0 layer per worldview, one admin-1 layer
tippecanoe -o assets/borders.pmtiles -Z0 -z8 \
  --use-attribute-for-id=fid --detect-shared-borders \
  -L admin0_iso:build/admin0_iso.geojson \
  -L admin0_ind:build/admin0_ind.geojson \
  -L admin1:build/admin1.geojson

# Terrain pack from a bounding box (min_lon,min_lat,max_lon,max_lat)
pmtiles extract https://download.mapterhorn.com/planet.pmtiles \
  packs/himalaya.pmtiles --bbox=72,26,97,37 --maxzoom=9 --dry-run
```

Points that are easy to get wrong:

- **Pin every source.** The manifest records the Protomaps build date, the Natural Earth version, the GeoNames download date and the Wikidata snapshot date. Protomaps keeps daily builds for a limited time, so keep your own copy of the extract.
- **Simplification.** Display borders use tippecanoe's per-zoom simplification from full 10m data. Lookup polygons are not simplified at all, because accuracy near borders matters more than size. `DATA_SOURCES.md` records both.
- **Stable ids.** Each admin feature gets an integer `fid` assigned by the build script and stored in `reference.sqlite`. The map's feature state and the database must agree on it, so the script writes both from one table.
- **Worldviews.** `WORLDVIEWS=iso,ind` is the default build list. Each extra worldview adds one admin-0 layer and one polygon set.
- **Terrain encoding.** Terrarium throughout, to match Mapterhorn. Tiles are 512 px WebP.
- **Size gate.** `make size-report` prints a table per asset and fails if any line or the 1 GB total is over budget. CI runs it against the manifest.

## Phases 0 to 4: a working atlas

After Phase 3 the app is usable for real data: search, pin, log visits, see shading and stats. The phases keep the brief's order. Each lists its tasks, the tests that prove them, and the gate for your go-ahead. A task-level plan for each phase is written at its start (see Building it with Claude).

### Phase 0: foundation

Three spikes run first, each on a throwaway branch with its result written to `DECISIONS.md`.

| Spike | Question | Pass | If it fails |
| --- | --- | --- | --- |
| Tile path | Does `atlas://` serve a zoom 0 to 8 archive to MapLibre on your OS? | Map renders; median tile response under 15 ms | Use pmtiles.js over the asset protocol |
| Frame rate | Do 5,000 clustered pins, the borders layer and three GPX lines pan at 60 fps? | 95th percentile frame under 16.7 ms | Lower the pixel ratio on that platform and note a minimum GPU |
| Sizes | What do the basemap, coarse DEM and one terrain pack really weigh? | Base install under 1 GB | Drop coarse DEM from the base install; lower pack zoom |

Tasks:

1. Scaffold the Tauri 2 app with Svelte 5 and strict TypeScript. Create the Cargo workspace with `atlas-core` and `atlas-devserver`. Add ESLint with the import-boundary rule, Vitest, Playwright, and WebdriverIO with Tauri's embedded driver so Claude can drive the real app.
2. `atlas-core::db`: open or create `atlas.sqlite`, set pragmas, attach `ref`, run migrations with a pre-migration backup. Tests: fresh database; upgrade from a version 1 fixture; a failing migration rolls back and leaves the backup.
3. Bridge: `db_select`, `db_execute`, `db_batch` in Rust. `src/data/bridge.ts` with two transports, Tauri invoke and dev HTTP. Test: a batch with one bad statement changes nothing.
4. `atlas://` protocol for tiles, glyphs and sprites. Missing tiles return an empty 204.
5. Map shell: a full-window MapLibre map on a small fixture archive. `buildStyle()` version 0 with light and dark tokens, following the system setting. Add the app shell from brief section 8: left rail, right contextual panel, bottom panel and screen routing.
6. Offline guard, four layers: the CSP in `tauri.conf.json`; a Playwright test that fails on any request outside `self` and `atlas:`; a dependency check that no HTTP client crate is in the release build; a scan of `dist/` for URL literals outside an allowlist of licence texts.
7. Data-build skeleton: Makefile targets, manifest, size report. CI workflow running lint, typecheck, unit tests, `cargo test`, Playwright, the offline guard and the size gate on three operating systems.
8. `CLAUDE.md`, `DECISIONS.md`, `ARCHITECTURE.md` stub, and migration `0001_init.sql` with the full user schema.

Done when: the app opens with networking disabled and shows a themed world map from local tiles; `npm run check` and CI are green; all three spikes are recorded.

### Phase 1: map, borders, search, places

1. Build the real `basemap.pmtiles`, `borders.pmtiles`, glyphs and sprites. Write the style layers the brief lists in 6.1: land and water, borders from our own tiles, place labels, major roads, rivers and lakes, ocean labels. No buildings, no minor streets. Source max zoom 8, map max zoom 10.
2. Build `reference.sqlite` version 1: countries, admin-1 with polygons and R\*Tree, cities with both search indexes, and the `meta` table.
3. `core/search`: prefix query first, trigram fallback, ranking by match quality and population. Tests: "sao paulo" finds São Paulo; "munchen" finds Munich; "bangalroe" finds Bengaluru; an empty query returns nothing.
4. `core/geo/locate`: bounding-box prefilter, then point-in-polygon. Tests with fixture points: inland; on a coast; inside an enclave (Lesotho); in open ocean (returns null and the place still saves); near the antimeridian (Fiji); in a disputed area under two worldviews.
5. Places repository and the three ways to create one: map click with snap to the nearest city within 25 km and a confirm or rename dialog; search; manual coordinates. Custom pins can be dragged.
6. Pins layer with clustering, hover tooltips, fit-to-bounds, and the place card: name, type, breadcrumbs, status chips, wishlist toggle, notes.
7. Command palette on Ctrl/Cmd+K with search and "add place".
8. Label check: a Playwright screenshot of fixed views over Delhi, Chennai, Cairo, Tokyo and Moscow, inspected by Claude, glanced at by you, and then kept as a baseline.
9. Admin-1 sanity check: region counts for six countries against official lists; write `admin1_patches` if any are wrong.

Done when: with networking off you can search a city, fly to it, add it, see the right country and region in its breadcrumb, restart, and find it still there.

### Phase 2: visits, shading, status mode, filters

1. `core/dates`: a `FuzzyDate` type with parse, sort key, locale format, day count and overlap. Tests: "2019" stores as 2019-01-01 and displays as "2019"; month precision; unknown sorts last; ranges across a year end; 29 February.
2. Visit editor: start and end date with a precision selector, notes, rating, companions, tags. Several visits per place.
3. Status logic exactly as the "What visited means" table: two SQL views for derived counts, overrides applied in `core/status`. Tests cover every cell of that table, including an override of `not_visited` beating visits.
4. Shading layers under the water layer, driven by feature state. `map/shading.ts` updates only the regions named by a change event. Override indicator and one-click reset on the place card.
5. Mode framework: `ModeDefinition`, toolbar switcher, keyboard shortcuts, camera preserved. Ship Explore and Status map, with the status legend.
6. Layers and filters panel: visited, wishlist and planned toggles; year range; companion; tag; type.
7. Soft delete with an undo toast, and the trash view.
8. Wishlist view: priority, tags, notes; filter by country, continent, type and priority.

Done when: adding a visit to a town shades its region and marks its country partial; an override flips it and shows the indicator; deleting the visit removes the shading; undo brings it back.

### Phase 3: stats

1. `core/stats`: one pure function per metric in brief 6.13, each taking query rows and settings. No stat is stored.
2. Denominator setting: 193, 195, or the full Natural Earth list. `ref.countries` carries `un_member` and `un_observer`. The denominator is printed next to the percentage. The units setting (km or mi, m or ft) is applied through one formatting helper.
3. Two methods written down and shown in an info popover. Land area: the sum of visited admin-1 areas, plus the whole country where there is a country-level visit or override, over all land except Antarctica. Distance: trip legs for trips, plus a round trip from home for dated visits outside any trip.
4. Stats screen with uPlot charts: visits per year, cumulative countries, continent breakdown. Country drill-down with "x of y regions" bars. Fun facts and time-spent ranking.
5. A fixture database with hand-computed answers for every metric. Tests include fuzzy dates left out of day counts, and east and west extremes on both sides of the antimeridian.
6. Recompute in the worker with a debounce. Budget: under 300 ms on the benchmark dataset.

Done when: every number on the Stats screen matches the fixture's hand calculations, and changing the denominator changes the percentage and its label.

### Phase 4: country facts

1. `data-build/countries`: saved SPARQL queries, CLDR and tz inputs, a committed snapshot of the query results, and `overrides.yaml` where each corrected value carries a source note.
2. Fields as brief 6.10 lists them, with no visa or entry data, plus an optional best-months tag you set by hand. The dataset version and date go into `ref.meta`.
3. Country card and a browsable Countries panel with sort and filter by continent and status.
4. Personal overlay on the card: status, visit count, first and last visit, days spent, regions visited of total. Peaks bagged is added in Phase 8.
5. Tests: every ISO 3166-1 entry is present; required fields are non-null; driving side, plug types and voltage are cross-checked against a second free source, with disagreements listed for you.

Done when: clicking any country shows its flag, facts, your personal overlay and the dataset date, with networking off.

## Phases 5 to 8: trips, time and mountains

These four phases add the features that depend on dates and tracks. Phases 7 and 8 share the GPX code, so they run back to back.

### Phase 5: trips

1. Trips, stops and legs: repositories and the Trips screen. Stops reference places, including treks and peaks. Reordering renumbers positions in one transaction. The visit editor gains its trip link and the filter panel a trip filter.
2. `core/trips`: leg distance by great circle; duration from per-mode average speeds held in Settings; trip summary with total distance, countries, regions, days and a per-day grouping.
3. `core/geo/arc`: 64-point great-circle sampling with an antimeridian split. Flights draw as arcs; other modes as lighter, flatter lines. Planned legs are dashed and planned pins have their own style.
4. Trip planning mode: one trip in focus, stops numbered, other pins dimmed, trip panel open.
5. "Promote from wishlist": multi-select wishlist places and drop them into a new or existing trip in one action.
6. "Complete trip": a preview lists each visit that will be created and its dates. Confirming writes them in one transaction under one `batch_id` and sets the trip to completed. Undo deletes the batch and restores the status.
7. Tests: Delhi to London is about 6,700 km within 1%; Tokyo to Los Angeles splits into two line parts; complete then undo leaves a database dump identical to the one before.

Done when: you can build a four-stop trip from the wishlist, see dashed arcs, complete it, watch shading and stats change, and undo all of it.

### Phase 6: timeline and replay

1. Timeline view: a virtualised list of visits and treks grouped by year and trip, with country, type and companion filters.
2. `core/replay.buildTimeline()`: day-precision items sit on their date. Month-precision items spread evenly inside their month. Year-precision items spread evenly inside their year. Unknown dates go to an "undated" bucket outside the replay.
3. `core/replay.frameAt(t)`: returns visible place ids, progress along each arc, regions first visited by `t`, and running counters for countries, regions and kilometres.
4. Replay mode: scrubber in the bottom panel, play and pause, speed, step forward and back, jump to year. Pins filter by time; arcs draw by progress; regions fill through feature state.
5. Reduced motion: no easing or pulses, and stepping replaces continuous play.
6. Tests: `frameAt` gives identical output for identical input; counters never decrease as `t` grows; stepping forward then back returns the same frame; 10,000 events evaluate in under 4 ms.

Done when: the sample data replays smoothly from the first year to the last, and dragging the scrubber to any point shows the right state at once.

### Phase 7: treks

1. `core/gpx` as a pipeline of pure steps: parse (multi-track, segments, waypoints); clean (drop duplicate points and GPS spikes); smooth elevation; compute stats; simplify for display. All thresholds live in one `params.ts` with documented defaults.
2. Stats: distance, ascent and descent with a noise threshold, minimum and maximum altitude, and moving time and average speed when timestamps exist.
3. Import runs in the worker with progress. It stores the raw file in `trek_files`, the simplified track, and the computed stats with `stats_version`. A trek place is created with dates taken from the timestamps.
4. Trek mode: track layer, elevation profile in the bottom panel with uPlot, and two-way hover sync between chart and map. Optional gradient colouring.
5. Trek stops editor for multi-day treks: camps and waypoints by day, with per-day distance, ascent, descent and sleeping altitude.
6. Trek metadata form, and trek totals on the Stats screen: total kilometres, total ascent, highest altitude, longest trek, treks per year and per country.
7. Fixture tests: a loop of known length; a track with one spike; a file with no elevation; a file with no timestamps; a multi-segment file; a 50,000-point file that must parse in under 2 seconds.

Done when: three of your own GPX files import, their distance is within 3% and ascent within 10% of the app that recorded them, and hover sync works in both directions.

### Phase 8: peak lists

1. `data-build/peaks`: the Wikidata extraction into `ref.peaks`, and one JSON file per starter list in a documented schema. Lists: the 14 eight-thousanders; the Seven Summits in both the Bass and Messner variants; the highest peak of each Indian state; country high points; US state high points; the UIAA list of Alpine 4000ers; and two or three more.
2. A script cross-checks every list entry's elevation and coordinates against a second free source and writes a report, with a source note kept in each file. You look only at the entries that disagree.
3. Peak ascents: manual logging with date and precision. Lists screen with a progress bar, sorting, bagged and unbagged filter, map overlay, and "next up" as the nearest unbagged peak to home or to a chosen place.
4. User lists: import from JSON or CSV, or build from the peaks table and custom points.
5. GPX detection: for each imported track, find peaks within a horizontal radius (default 100 m) whose elevation is within a vertical tolerance (default 50 m) of the track at its closest point. Offer to log each match.
6. Peaks feed Stats (highest summit, count, altitude bar chart) and the country card.
7. Tests: every list validates against the schema; a fixture track passing 60 m from a summit is detected; one passing 300 m away is not; one crossing a pass far below the summit is not.

Done when: the Seven Summits list shows 0 of 7 in both variants, logging an ascent moves the bar, and the fixture GPX offers its ascent.

## Phases 9 to 12: presentation, terrain, achievements, shipping

The last four phases add no new data concepts. They finish the map modes and themes, add 3D terrain, turn existing stats into achievements, and make the app installable.

### Phase 9: globe, remaining modes, full theme set

1. Globe toggle through MapLibre's projection setting, offered in Explore, Scratch, Status, Heatmap, Replay and Trip modes. Optional gentle idle spin, off under reduced motion. Sky and atmosphere colours come from the theme.
2. Scratch map mode: grey unvisited land, visited areas filled with a subtle sprite texture, minimal labels. A setting chooses country or region granularity.
3. Heatmap mode: regions coloured by visit count or by days spent, read from feature state, with a legend and a switch between the two.
4. Poster mode: all chrome hidden for screenshots, Esc to leave.
5. Themes: add Vintage, Minimal and High-Contrast to Light and Dark. Each theme file defines every token the brief lists in 6.5. Settings gets a manual theme override.
6. Palette checks as unit tests: contrast ratios for text tokens, and a colour-vision simulation that requires the wishlist, partial and visited colours to stay distinguishable. A colourblind-safe palette is available as an option.
7. Globe checks: arcs across the antimeridian and near the poles, and label placement, captured as screenshots for a subset of theme and mode pairs.

Done when: every mode built so far and all five themes switch without losing the camera, and the palette tests pass.

### Phase 10: 3D terrain

1. Read Mapterhorn's source list and licence terms. Record the decision. If the terms do not suit, switch this phase's source to Copernicus DEM tiles built locally.
2. `data-build/terrain/make-pack.sh <name> <bbox> <maxzoom>`: prints the dry-run size, then builds. Document three example packs: Himalaya, Alps, Western Ghats.
3. Pack manager in Settings: install by choosing a local `.pmtiles` file, validated as a DEM archive from its header. List name, bounding box, zoom range and size. Remove with confirmation.
4. One DEM source for MapLibre, `atlas://dem/{z}/{x}/{y}`. Rust answers each tile from the highest-resolution installed pack that covers it, then the coarse global file, then an empty response.
5. Terrain mode: terrain on, hillshade layer with a toggle, exaggeration slider, pitch and bearing controls.
6. "No terrain data here, install a pack" hint when the viewport lies outside every pack and beyond the coarse file's zoom.
7. GPX tracks drape on the terrain, and the elevation profile cursor moves a marker along the 3D track.
8. Check globe with terrain on your machine and decide whether the toggle ships enabled.

Done when: a pack installed from a file shows a trek in 3D, and removing the pack shows the hint with no errors in the console.

### Phase 11: achievements

1. `definitions.json`: id, name, description, tier, icon, rule key and parameters. Parameterised rule keys cover most of the starter set, for example `countries_visited {n}`, `continents {n}`, `altitude_reached {m}`, `trek_km_total {km}`, `crossed_latitude {deg}`.
2. `core/achievements`: each rule is a pure function from a data snapshot to progress, target and, when met, the date of the qualifying event.
3. Engine: on each debounced change event, evaluate every rule in the worker and compare with `achievements_unlocked`. A newly met rule is inserted and raises a toast. A rule no longer met is removed without a toast and noted in an activity log.
4. Unlock dates use the qualifying event's date when it has day or month precision. Otherwise they use the date of computation and are marked approximate.
5. "Crossed" a line of latitude means visits exist on both sides of it, or a GPX track crosses it.
6. Achievements page: tiers, unlocked dates, and progress bars for locked ones.
7. Every item in the brief's 6.14 starter set is implemented. Each rule has three tests: just below the threshold, exactly at it, and revoked after a delete.

Done when: the sample data unlocks the expected set, and deleting one visit revokes the achievements that depended on it.

### Phase 12: import, export, backup and shipping

1. Import: CSV with documented columns, a column-mapping step, a preview, and duplicate detection by name and distance. JSON in the full app format with a schema version. GPX in batches.
2. Export: full JSON, GeoJSON for places and tracks, CSV for visits and places, original GPX files, and the portable database copy.
3. Backup: one click, plus rolling backups on a schedule and before migrations, in a folder you choose, keeping the last N. Optional passphrase encryption. Restore validates the file before replacing anything.
4. Round-trip test: export JSON, import into an empty database, and compare dumps.
5. Onboarding: home location, units, theme, denominator, optional first import. The sample-data toggle opens a separate demo database, never yours.
6. Accessibility pass: full keyboard navigation, focus order, ARIA labels, UI scale, reduced motion, and an automated axe check in Playwright.
7. Performance pass on the benchmark dataset: 5,000 places, 30,000 visits, 20 GPX tracks, against the budgets under Testing.
8. Packaging: installers for Windows, macOS and Linux with data bundled as resources; a release workflow; an installed-size check. Free GitHub runners build the installers for the two systems you do not own. Installers are unsigned, which costs nothing; the user guide explains the one-time OS warning.
9. About & Licenses, generated from the data manifest and the dependency licence reports. README, ARCHITECTURE, DATA\_SOURCES, the user guide, and a page on moving your data between machines.
10. A lint rule that fails on hard-coded UI strings outside `i18n/`.

Done when: a clean machine with no network installs the app, completes onboarding, imports a CSV and a GPX, and every phase checklist still passes.

## Building it with Claude

Use Claude Code on your own computer, one phase at a time, with a written plan before any code and a check Claude can run after every task. The habits below follow Anthropic's [Claude Code best practices](https://code.claude.com/docs/en/best-practices); the prompts are written for this project.

### One-time setup

1. Have Claude install and verify the toolchain: Rust stable and the Tauri prerequisites for your OS; a current Node LTS; the `pmtiles` CLI; tippecanoe; mapshaper. Java is needed only for the Planetiler fallback. On Windows, run the data-build scripts inside WSL, which is free; as far as I know tippecanoe has no native Windows build.
2. Create the repo. Save the brief as `docs/SPEC.md`. Export this plan to Markdown and save it as `docs/PLAN.md`. Create an empty `docs/DECISIONS.md`.
3. Open the repo folder in Claude Code (the Code tab of the desktop app, or the terminal) and add the `CLAUDE.md` below. Keep it short; a long file gets ignored.
4. Ask Claude to write two hooks into `.claude/settings.json`: one that runs typecheck and lint after file edits, and one that blocks edits to any migration file that is already committed.
5. Pre-approve the routine commands (`npm run *`, `cargo test`, `cargo clippy`, `git add`, `git commit`) so sessions are not a stream of prompts.
6. Add one project subagent, `.claude/agents/spec-reviewer.md`, with read-only tools. Its job is prompt C below.

```markdown
# Atlas
Offline desktop travel atlas.
Spec: docs/SPEC.md. Plan: docs/PLAN.md. Decisions: docs/DECISIONS.md.

## Hard rules
- IMPORTANT: no network at runtime. Never add a URL, CDN, remote font,
  or HTTP client to app code. data-build/ is the only place that downloads.
- "Visited" is derived from visits and overrides. Never store a visited flag.
- src/core imports nothing from data, map, ui, features or @tauri-apps.
- The user database changes only through a new file in migrations/.
  Never edit a migration that is already committed.
- UI strings go through t(). No string literals in components.
- MapLibre is v6 (ESM only). Check current docs before using an API from memory.

## Commands
- npm run check       typecheck, lint, vitest, cargo test
- npm run dev:web     Vite + atlas-devserver; use for Playwright and screenshots
- npm run tauri dev   the real app
- npm run e2e         Playwright smoke tests and the offline guard
- make -C data-build size-report

## Workflow
- One task per commit. Tests first for src/core and crates/atlas-core.
- For UI or map changes, take a Playwright screenshot and look at it
  before saying the task is done.
- If a task needs to depart from SPEC or PLAN, stop and ask.
  Record the outcome in docs/DECISIONS.md.
```

### The loop for every phase

1. **Plan.** Open a fresh session in plan mode and send prompt A. Claude writes `docs/plans/phase-NN.md` and the checklist. No code yet.
2. **Review the plan.** Read it for ten minutes. Fix scope in the file, not in chat. This is the cheapest place to catch a wrong turn, and it is the main thing only you can do.
3. **Build task by task.** Send prompt B for each task, or tell Claude to work through the whole plan with a fresh subagent per task. Clear the context between tasks.
4. **Verify.** Claude runs `npm run check`, `npm run e2e`, the size report, and looks at its own screenshots. Ask for the output, not a claim that it passed.
5. **Review with fresh eyes.** Send prompt C. A reviewer that did not write the code checks the diff against the spec.
6. **Run the checklist.** Claude drives the real app through the embedded WebDriver and ticks off each checklist item with a screenshot. You then spend five minutes in the app yourself with `npm run tauri dev`.
7. **Close.** Claude writes the changelog entry and any new lines in `DECISIONS.md`, and tags `phase-NN`. You give the go-ahead for the next phase.

You have the superpowers plugin installed. Its brainstorming, writing-plans, subagent-driven-development and code-review skills map onto steps 1, 3 and 5; use them in place of plain plan mode if you prefer their structure.

### Prompts

Prompt A, plan a phase:

```text
Read docs/SPEC.md sections <list>, the Phase N section of docs/PLAN.md,
and docs/DECISIONS.md. Explore the current code.

Write docs/plans/phase-NN.md. Break the phase into tasks small enough to
test and commit one at a time. For each task give: files to create or
change, exact function signatures, the tests that prove it (names and
assertions), and the command to run. Put anything in SPEC you find
ambiguous at the top as questions for me.

Also write docs/checklists/phase-NN.md: the manual steps I should run in
the real app. Do not write any code yet.
```

Prompt B, build one task:

```text
Implement Task K from docs/plans/phase-NN.md and nothing else.
Write the failing test first and run it. Implement. Run npm run check.
For UI or map work, start npm run dev:web, take a Playwright screenshot,
and inspect it. Commit with the task number in the message.
Show me the test output and stop.
```

Prompt C, review a phase:

```text
Use the spec-reviewer subagent to review the diff from tag phase-(N-1) to
HEAD against docs/plans/phase-NN.md and the SPEC sections it cites.
Report only gaps that affect correctness or a stated requirement:
a requirement with no code, a listed edge case with no test, any network
access, any stored derived state, any departure not in DECISIONS.md.
No style comments.
```

### Habits that matter on this project

- **Short sessions.** One task, then clear. If you have corrected Claude twice on the same thing, start over with a better prompt.
- **Research in subagents.** For example: "use a subagent to read the MapLibre v6 migration guide and report what affects our style builder." The reading stays out of your main context.
- **Current docs over memory.** MapLibre shipped a breaking major version in 2026, and Tauri and the pmtiles tools release often. Tell Claude to check their docs when an API call fails or looks dated.
- **Screenshots are the map's test suite.** Claude cannot judge a style it cannot see. The dev server exists so it can look.
- **Parallel work where it is safe.** The data-build scripts for Phases 4 and 8 do not touch app code. Run them in a second session on a separate git worktree while a UI phase is in progress.

### Who does what

Claude does the building. My estimate of your time is 20 to 30 minutes per phase, plus the decisions in the last row.

| Work | Claude | You |
| --- | --- | --- |
| Toolchain | Runs the installers and checks each tool's version | Approve the commands |
| Code, tests, migrations | Writes all of it, tests first | Read the phase plan before it starts |
| Data builds | Runs every `make` target, downloads included, and the size report | Approve the downloads, which are large |
| Verification | Unit tests, Playwright flows, a WebDriver run of the real app, and screenshots it inspects itself | A five-minute look at the real app |
| Data checking | Cross-checks peak lists and country facts against a second source | Look only at entries that disagree |
| Review | A fresh subagent checks each phase against the spec | Give the go-ahead |
| Documents | README, architecture, data sources, user guide, changelog, licences screen | Nothing |
| Your own data | Imports and checks it | Supply a few of your GPX files and, if you have one, a CSV of past trips |
| Decisions | Lays out options with a recommendation | Worldview, public release, OSM peaks, and visual taste: theme colours, scratch texture, label density |

## Testing and verification

Most of the app's risk sits in pure functions, so most tests are fast unit tests. Playwright covers the flows, and four separate layers enforce the offline rule.

| Layer | Tool | Covers | Runs |
| --- | --- | --- | --- |
| Pure logic | Vitest | Dates, locate, search ranking, status rules, stats, trips, arcs, replay, GPX, peak detection, achievements, style builder snapshots | Every task |
| Rust core | `cargo test` | Migrations and backups, batch atomicity, tile reader, pack validation, export and restore | Every task |
| UI flows | Playwright on `npm run dev:web` | Add place to visit to shading to stats; trip complete and undo; GPX import; mode and theme switching; screenshots | Every phase |
| Packaged app | WebdriverIO with Tauri's embedded driver | One smoke flow on the real installer per OS | Every phase from Phase 0, on your OS; all three in release CI |
| Reference data | Build-time validators | Schema, row counts, required fields, id agreement between tiles and database, size budget | Each data build |
| Performance | `tests/bench` | Frame times and compute times on the generated large dataset | Phase 0 spike, Phase 12 |

### The offline guard

1. **Policy.** The Tauri content security policy allows only `self` and `atlas:` for scripts, styles, images, fonts and connections.
2. **Behaviour.** A Playwright test records every request during the smoke flows and fails on any origin outside the allowlist.
3. **Dependencies.** A CI step fails if an HTTP client crate appears in the release dependency tree. The pmtiles crate is built with only its memory-map backend.
4. **Reality.** On Linux CI the packaged app runs its smoke flow inside a network namespace with no interfaces.

### Performance budgets

These are my targets on the benchmark dataset of 5,000 places, 30,000 visits and 20 GPX tracks. Phase 0 confirms they are reachable on your hardware.

| Measure | Budget |
| --- | --- |
| Pan and zoom frame time, 95th percentile | 16.7 ms |
| Search results after a keystroke | 50 ms |
| Visit saved to shading updated | 100 ms |
| Stats recompute | 300 ms |
| Launch to interactive map | 3 s |

### Where bugs are most likely

The brief does not spell these out, and each one gets named tests in the phase that owns the code.

1. **Edges of polygons.** Points on coasts, in the sea, on borders and in enclaves. A place with no region must still save.
2. **The antimeridian and the poles.** Arcs, bounding boxes, easternmost and westernmost stats, and the globe view.
3. **Fuzzy and missing dates.** Sorting, day counts, replay order, achievement unlock dates and CSV import.
4. **Edits after derived things exist.** Deleting a visit that unlocked an achievement, undoing a completed trip, deleting a place that has visits, treks and ascents.
5. **Bad files.** Malformed or huge GPX, CSV with wrong encoding or columns, a non-DEM archive offered as a terrain pack, a backup from a newer version.
6. **Reference data updates.** Places must be re-located when boundaries change, and overrides for codes that no longer exist must be surfaced, not dropped.

## Effort and order of work

My estimate is 55 to 75 sessions in total, where a session is one sitting of two to three hours of Claude working, mostly unattended. The app is usable for your real travel data after Phase 3, at 18 to 24 sessions.

| Phase | Sessions | What you have at the end |
| --- | --- | --- |
| 0 Foundation | 5 to 7 | An offline app shell with a themed map, migrations, CI and the offline guard |
| 1 Map, search, places | 5 to 7 | Real basemap, offline search, pins and place cards |
| 2 Visits and shading | 5 to 6 | Visits with fuzzy dates, region and country shading, filters |
| 3 Stats | 3 to 4 | Every percentage and chart in the brief. **First usable version.** |
| 4 Country facts | 2 to 3 | Country cards with flags and facts |
| 5 Trips | 4 to 5 | Trip planning, arcs, "Complete trip" |
| 6 Timeline and replay | 4 to 5 | Timeline view and animated replay |
| 7 Treks | 5 to 7 | GPX import, elevation profiles, trek stats |
| 8 Peaks | 4 to 5 | Peak lists, ascents, GPX peak detection |
| 9 Globe, modes, themes | 5 to 8 | Globe, scratch and heatmap modes, five themes |
| 10 Terrain | 3 to 5 | 3D terrain with installable packs |
| 11 Achievements | 3 to 4 | Rules engine and achievements page |
| 12 Shipping | 7 to 9 | Import, export, backup, onboarding, installers |

The order follows the brief. Two things can run ahead in a second session without touching app code: the country facts build (Phase 4) and the peaks build (Phase 8).

The estimate assumes the Phase 0 spikes pass. A failed tile-path or frame-rate spike adds two to four sessions. Usage limits on your plan set the pace more than the work does, so expect calendar time to run longer than session count suggests.

### Where the stretch backlog attaches later

None of these is built now. Each has a place to land without a rewrite.

| Stretch item | Hook already in the design |
| --- | --- |
| Nearby wishlist nudges, gap finder | `core/geo` distance functions and the R\*Tree index |
| District-level shading pack | `admin2_code` on places, `level` in overrides, partial status at region level |
| Photo linking, "On this day" | The `attachments` table and fuzzy-date queries |
| Replay export as GIF or video, posters | `frameAt(t)` is deterministic; poster mode already hides the chrome |
| Trek comparison, stage planner | The `core/gpx` stats pipeline and stored simplified tracks |
| Time zones between stops | `cities.timezone` in reference data |
| Budget tracker, packing lists | New tables keyed by `trip_id`; no change to existing ones |
| PDF and ICS trip export | The export module from Phase 12 |
| Google Takeout import, merging two files | The import pipeline, UUID keys and duplicate detection |
| Contour lines, best-season hints | Additional optional packs through the pack manager |
| Year in review, yearly goals | `core/stats` functions filtered by year |

## Sources

Figures marked as estimates in this plan are mine and are replaced by measurements in Phase 0. Facts about tools and licences come from these pages, read on 14 and 15 November 2026.

- MapLibre GL JS: [v6.0.0 release notes](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.0.0), [July 2026 newsletter](https://maplibre.org/news/2026-08-02-maplibre-newsletter-jul-2026/), [v6.7.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.7.0), [v6.9.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v6.9.0), [v5.0.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v5.0.0), [v5.8.0](https://newreleases.io/project/github/maplibre/maplibre-gl-js/release/v5.8.0)
- Protomaps: [basemap downloads](https://docs.protomaps.com/basemaps/downloads), [building a custom basemap](https://docs.protomaps.com/basemaps/build), [getting started](https://docs.protomaps.com/guide/getting-started)
- Extract sizes: [Simon Willison on PMTiles extracts](https://til.simonwillison.net/gis/pmtiles)
- Mapterhorn: [data access](https://mapterhorn.com/data-access), [attribution](https://mapterhorn.com/attribution), [Protomaps blog post](https://protomaps.com/blog/mapterhorn-terrain/)
- Tauri: [asset protocol source](https://docs.rs/crate/tauri/2.11.0/source/src/protocol/asset.rs), [PMTiles range request discussion](https://github.com/orgs/tauri-apps/discussions/12243), [WebDriver testing](https://v2.tauri.app/develop/tests/webdriver/)
- PMTiles for Rust: [pmtiles crate](https://docs.rs/pmtiles)
- Natural Earth: [disputed boundaries policy](https://www.naturalearthdata.com/about/disputed-boundaries-policy/)
- Country data licence: [mledoze/countries](https://github.com/mledoze/countries)
- Maps of India: [Mondaq note on publishing maps](https://www.mondaq.com/india/publishing/812872/maps-in-publications-permissions-restrictions-and-legal-consequences)
- Claude Code: [best practices](https://code.claude.com/docs/en/best-practices), [using Claude Code with a Pro or Max plan](https://support.claude.com/en/articles/11145838)
- GitHub Actions: [how usage is measured and billed](https://docs.github.com/en/billing/concepts/product-billing/github-actions)

Not checked against a source, and flagged where they appear: the GeoNames and flag-icons licences as stated in the brief, tippecanoe's flags and Windows support, and Wikidata's coverage of plug and voltage data.
