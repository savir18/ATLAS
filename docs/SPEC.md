# PROJECT BRIEF: Offline Personal Travel Atlas (desktop app)

You are a senior full-stack engineer and technical lead. Help me design and build a fully offline desktop app where I mark places I've visited and want to visit, shade regions on a world map, log treks from GPX files, plan basic multi-city trips, and see stats, achievements and a timeline of my travels.

Start by reading the whole brief. Before writing code, reply with (1) any blocking questions (max 5), (2) your proposed architecture and folder structure, and (3) a phased implementation plan. Then build phase by phase, waiting for my go-ahead between phases.

---

## 1. HARD CONSTRAINTS

- 100% OFFLINE at runtime. No network requests, no CDNs, no API keys, no telemetry. Every asset (tiles, fonts, sprites, glyphs, icons, datasets, flags) is bundled or user-installed locally. Add a build/test check that fails if any external URL is requested at runtime.
- Local-first data ownership. All user data lives in one local SQLite file. Everything must be exportable to open formats (JSON, GeoJSON, GPX, CSV). No lock-in.
- Free and open-source dependencies and datasets only. Include an in-app "About & Licenses" screen with all required attributions (OpenStreetMap/ODbL, Natural Earth, GeoNames CC BY, any elevation dataset, fonts, flag icons, etc.).
- Target size: base install roughly 0.5-1 GB (dominated by the basemap). Optional downloadable regional packs (terrain, extra detail) sit on top and are installed by the user from local files.
- Cross-platform: Windows, macOS, Linux.
- Must feel fast: smooth pan/zoom at 60 fps with thousands of places, tens of thousands of visits-worth of points and several GPX tracks.

## 2. TECH STACK (propose alternatives only if you have a strong reason)

- Shell: Tauri (Rust backend, small installer)
- Frontend: Svelte + TypeScript + Vite (React is acceptable if you justify it)
- Map: MapLibre GL JS v5+ (needed for globe projection and terrain)
- Tiles: PMTiles single-file archives, read locally via the pmtiles protocol handler (served through Tauri's asset protocol or a small local handler). Vector basemap plus optional raster-dem terrain packs.
- Storage: SQLite (via Tauri SQL plugin or rusqlite) with versioned migrations. Use SpatiaLite only if clearly needed; otherwise do geo logic in the app.
- Geo logic: turf.js (point-in-polygon, distance, bearing, great-circle arcs, area)
- Charts: a lightweight chart lib (uPlot or Chart.js) for elevation profiles and stats
- Search: bundled GeoNames cities in SQLite FTS5 for offline place search, with fuzzy and diacritic-insensitive matching
- Tests: Vitest for logic, Playwright or Tauri WebDriver for a smoke test of the main flows

## 3. SCOPE

IN SCOPE (v1):
1. Offline world map with basemap down to about zoom 8 (regions and towns level)
2. Map modes (see 6.2), globe projection, 3D terrain view, themes
3. Places, visits, wishlist, fuzzy dates
4. Auto-derived and manually overridable region and country shading
5. Treks via GPX import with elevation profiles and stats
6. Peak bagging lists with progress
7. Offline country facts cards
8. Basic trip planning (ordered stops, legs drawn as arcs, status flow)
9. Timeline view and map replay
10. Stats (including percentage visited metrics)
11. Achievements
12. Import/export/backup

OUT OF SCOPE for v1 (but design the data model and architecture so they can be added later without rewrites):
- Real road routing, address-level geocoding, street-level maps
- Cloud sync, accounts, multi-user collaboration
- Mobile apps
See the stretch backlog in section 12.

## 4. CORE CONCEPT: PLACE vs VISIT (do not deviate)

- PLACE = a thing on Earth: country, region (state/province), district (optional), town/city, trek, peak, or custom point. It has coordinates and/or geometry, a type, a parent hierarchy, and a wishlist flag.
- VISIT = a place plus a date (or date range) with notes, rating and companions. A place can have many visits.
- "Visited" is DERIVED (a place is visited if at least one visit exists, or it is manually overridden). Never store a redundant visited boolean that can drift.
- Wishlist is a flag on a place. Statuses shown in the UI: wishlist, planned (in a future trip), visited.
- Hierarchy rollup: visiting a town auto-marks its region and country as "visited (derived)" using point-in-polygon against bundled boundaries. The user can manually mark any region or country as visited/not visited, and the manual override wins over the derived value.

## 5. DATA MODEL (SQLite; refine as needed, but keep these concepts)

Use stable UUIDs for user-created rows. Use integer or code keys for bundled reference data. Include created_at, updated_at on user tables.

Reference data (read-only, shipped with the app, versioned):
- countries (iso2, iso3, name, official_name, continent, subregion, capital, population, area_km2, un_member flag, geometry ref, centroid, bbox)
- country_facts (see 6.10)
- admin1_regions (code, country_iso2, name, type, area_km2, geometry ref, centroid, bbox)
- admin2_districts (optional pack; same shape, loaded only if the pack is installed)
- cities (geonameid, name, ascii_name, alt_names, country_iso2, admin1_code, lat, lon, population, elevation, timezone) plus an FTS5 index
- peaks (id, name, alt_names, lat, lon, elevation_m, prominence_m, range, country_iso2, admin1_code)
- peak_lists (id, name, description, source) and peak_list_items (list_id, peak_id, order)
- achievements_def (id, name, description, tier, rule key, icon)

User data:
- places (id, type[country|region|district|town|trek|peak|custom], name, lat, lon, ref_id to reference row if any, parent_ids, wishlist bool, wishlist_added_at, priority, tags, notes, created_at, updated_at)
- visits (id, place_id, start_date, end_date, date_precision[day|month|year|unknown], notes, rating 1-5, companions[], trip_id nullable, created_at, updated_at)
- region_overrides (region_or_country_code, state[visited|not_visited|wishlist], note)
- treks (id, place_id, name, gpx_raw or file path, simplified track geometry, distance_km, ascent_m, descent_m, min_elev_m, max_elev_m, duration_s if available, difficulty, start_date, end_date, weather, gear, companions, notes)
- trek_stops (id, trek_id, order, name, lat, lon, elevation_m, day_number, type[camp|pass|summit|village|other])
- peak_ascents (id, peak_id, visit_id or trek_id nullable, date, date_precision, detected_from_gpx bool, notes)
- trips (id, name, start_date, end_date, status[idea|planned|ongoing|completed], notes)
- trip_stops (id, trip_id, order, place_id, arrive_date, depart_date, notes, links[])
- trip_legs (id, trip_id, from_stop_id, to_stop_id, mode[flight|train|road|bus|ferry|trek|other], distance_km computed, est_duration computed, notes)
- achievements_unlocked (achievement_id, unlocked_at, context_json)
- settings (home_location, theme, default_map_mode, denominators, units km/mi, language, etc.)
- companions (id, name) for tagging people on visits and treks

Rules:
- Store dates as ISO strings plus a precision field. Sorting and stats must handle fuzzy dates gracefully (e.g., "2019" sorts as 2019-01-01 but displays as "2019").
- Migrations must be versioned and non-destructive. Include automatic pre-migration backup.

## 6. FEATURE SPECIFICATIONS

### 6.1 Map and basemap
- MapLibre vector basemap from a local PMTiles file. Layers: land/water, country borders, admin-1 borders, place labels (countries, regions, cities, towns), major roads, major rivers and lakes, ocean labels, no buildings and no minor streets. Max zoom about 8 (allow overzoom to about 10 for pin placement).
- Build the tileset with Planetiler (OpenMapTiles-style schema or Protomaps schema) restricted to those layers, or extract and trim an existing Protomaps build. Document the exact build command and expected output size.
- Bundle glyph PBFs and sprites locally. Fonts must cover Latin plus a configurable set of other scripts (Devanagari, Tamil, Arabic, CJK, Cyrillic, etc.) with the glyph packs chosen at build time to control size.
- Interactions: click to add a place (reverse-snap to the nearest town in the GeoNames DB with a confirm/rename dialog), search box (offline FTS), hover tooltips, click for place card, drag to move custom pins, cluster pins at low zoom, fit-to-bounds actions.
- Place cards show: name, type, hierarchy breadcrumbs, status chips, visit list, wishlist toggle, notes, add visit button, add to trip button, and country facts for countries.

### 6.2 Map modes
Provide a mode switcher (toolbar plus keyboard shortcuts). Each mode changes layers, styling and which side panel is shown. Modes must be state-preserving (switching doesn't lose camera position unless the mode requires it).
1. Explore (default): standard basemap with pins and shading
2. Scratch map: stylized poster look. Unvisited land is grey, visited countries/regions are colored or "scratched off" with a subtle texture, minimal labels
3. Status map: choropleth with explicit legend: wishlist, partially visited, visited (shading levels below)
4. Heatmap / visit count: regions shaded by number of visits or by days spent
5. Timeline replay mode: map plus scrubber; places and arcs appear in chronological order (see 6.12)
6. Trip planning mode: focus on one trip; stops numbered, legs drawn, other pins dimmed, trip side panel open
7. Trek mode: focus on GPX tracks with elevation profile panel, track hover syncing a marker on the map and the chart
8. Terrain mode: 3D terrain view (see 6.4)
9. Poster/clean mode: hides UI chrome for screenshots (full poster export is in the stretch backlog)

### 6.3 Globe projection
- Use MapLibre's native globe projection. Provide a toggle between Mercator (flat) and Globe, available in every mode where it makes sense.
- Globe auto-spins gently on idle (optional setting), with atmosphere/space background that respects the theme.
- Handle label and line rendering correctly on the globe (great-circle arcs especially).

### 6.4 3D terrain view
- Use MapLibre terrain with raster-dem tiles from local PMTiles (Terrarium or Mapbox-style RGB encoding; pick one and document it) plus hillshade layer.
- Base install ships a coarse global DEM only if it fits the size budget; otherwise terrain is provided as downloadable regional packs (e.g., "Himalaya", "Alps", "Western Ghats") built by a documented script from open DEM data (SRTM or Copernicus DEM). Packs are installed by choosing a local .pmtiles file; the app lists installed packs, bounding boxes, and sizes, and lets the user remove them.
- Controls: exaggeration slider, pitch/bearing, hillshade on/off, optional contour lines pack (stretch).
- In terrain mode, GPX treks drape over the terrain, and the elevation profile cursor moves a marker along the 3D track.
- If no DEM pack covers the viewport, show a friendly "no terrain data here, install a pack" hint instead of failing.

### 6.5 Themes
- Implement a theme system using design tokens (CSS variables) plus matching map styles generated from a single style template, so adding a theme is a data change, not a rewrite.
- Ship at least: Light, Dark, Vintage/Parchment, Minimal (monochrome), and High-Contrast (accessibility). Follow system light/dark by default with manual override.
- Each theme defines: UI colors, basemap colors, shading palette for wishlist/partial/visited, pin colors, arc colors, globe atmosphere/background, chart colors, and font choices.
- Shading palettes must remain distinguishable for color-blind users (check with a simulator, and offer an optional colorblind-safe palette).

### 6.6 Places, visits, wishlist
- Create places from: map click, search, or manual coordinates. Types: country, region, town, trek, peak, custom.
- Visit editor: start/end date with precision selector, notes, 1-5 rating, companions, tags, link to a trip. Support multiple visits per place.
- Wishlist: toggle on any place, priority (low/med/high), tags, notes. Wishlist view lists and filters by country/continent/type/priority.
- Filters and layers: toggle visited/wishlist/planned, filter by year range, trip, companion, tag, type.
- "Promote from wishlist": select wishlist places and drop them into a new or existing trip in one action.
- Deleting is soft with undo, plus a trash view.

### 6.7 Region shading
- Country shading from Natural Earth admin-0 and region shading from Natural Earth admin-1 (states/provinces), pre-simplified for performance (document the simplification tolerance and keep it good enough at zoom 8).
- Levels: wishlist (outline or light tint), partially visited (some child regions visited), visited. Partial applies at country level (some regions visited) and at region level if district data is installed.
- Auto-derivation: when a visit is saved to a place with coordinates, run point-in-polygon to find the containing admin-1 region and country, and mark them visited (derived). Re-run on boundary data updates.
- Manual override per region or country (visited / not visited / wishlist), with a visible "overridden" indicator and a one-click "reset to derived".
- Architect the admin hierarchy to be pluggable so a finer level (districts, e.g. India) can be added later as an optional data pack with no schema change. Default for v1: shading stops at states/provinces.
- Border disputes and territories: use a clearly documented Natural Earth worldview setting (default: the ISO/neutral option the dataset provides), and make the worldview selectable in settings if feasible.

### 6.8 Treks
- Treks are a special place type. Import GPX (single or multi-track, waypoints included). Parse, clean (remove GPS spikes, de-duplicate points), smooth elevation, and store a simplified geometry for display plus the raw file for export fidelity.
- Auto-compute: distance, total ascent/descent, min/max altitude, moving time and average speed if timestamps exist.
- Elevation profile chart linked to the map (hover on chart moves a marker on the map and vice versa), with gradient coloring optional.
- Multi-day treks: optional day-by-day camps/waypoints as trek_stops, with per-day distance, ascent, descent, and sleeping altitude.
- Trek metadata: date(s), difficulty, weather, gear, companions, notes, rating.
- Trek stats: total trek km, total ascent, highest altitude reached, longest trek, treks per year/country.
- Peak detection: when a track passes within a configurable horizontal radius and vertical tolerance of a peak in the peaks DB, offer to auto-log a peak ascent.
- Trek comparison (stretch): overlay two elevation profiles and compare stats in a table.

### 6.9 Peak bagging lists
- Bundle starter lists as open data files in a documented JSON schema: the 14 eight-thousanders, the Seven Summits (note both common variants), highest peak per Indian state and per country, US state high points, Alpine 4000ers (UIAA list), and a few more of your choice. Each peak has name, alt names, coordinates, elevation, prominence where known, range, and country/region.
- Let the user import their own lists (JSON/CSV) and create custom lists from the peaks DB or custom points.
- UI: list view with progress bar (x of y bagged, percentage), sortable by elevation/name/date/country, filter bagged/unbagged, a "next up" suggestion (closest unbagged peak to current location or to a selected place), and map overlay of the list with bagged vs unbagged markers.
- Bagging = a peak_ascent record (manual or auto-detected from GPX), with date and precision.
- Feed bagged peaks into stats (highest summit, peaks count) and achievements.
- Document data sources and licensing for peak data (e.g., OSM/Wikidata extracts) and the script that builds the peaks DB.

### 6.10 Offline country facts
Bundle a country dataset and show a Country Card on each country (and in a browsable "Countries" panel):
- Name, official name, flag (bundled SVG, license-checked), ISO2/ISO3 codes, capital, continent/subregion, population, area, UN member status, landlocked flag, neighbors
- Currency (code, name, symbol), official languages, calling code, internet TLD
- Driving side, plug/socket types, voltage and frequency
- Time zone(s) and UTC offsets
- Optional: best months to visit (manual tag from the user, stretch: climate-derived)
- Personal overlay on the card: status, visits count, first/last visit, days spent, regions visited out of total, peaks bagged in that country
- Do NOT include visa/entry requirements or anything that goes stale quickly. Show a "dataset version/date" on the card footer.
- Document the source datasets, how plug/driving-side data was compiled, and a build script to regenerate.

### 6.11 Basic trip planning
- A trip has a name, dates, status (idea, planned, ongoing, completed), notes.
- Ordered stops (drag to reorder) with arrive/depart dates, notes, links. Stops reference places (including treks and peaks).
- Legs between consecutive stops with a mode (flight, train, road, bus, ferry, trek, other). Render as great-circle arcs (flight) or straight/curved lines (others) with straight-line distance and a rough duration estimate from configurable per-mode average speeds. No road routing in v1.
- Trip summary: total distance, number of countries/regions, number of days, per-day grouping view.
- Status flow: wishlist -> planned -> visited. A "Complete trip" action converts all stops into visits (with the dates provided) in one click, with a preview and undo, so the timeline, shading and stats update automatically.
- Planned trips show as dashed arcs and planned pins in a distinct style.

### 6.12 Timeline and replay
- Timeline view: chronological list/scroll of visits and treks grouped by year/trip, respecting fuzzy date precision, with filters (country, type, companion).
- Replay: a scrubber at the bottom of the map. Pressing play animates the map: pins light up, arcs draw between consecutive visits in time order, regions fill as they are first visited, and a running counter shows countries/regions/km so far. Speed control, pause, step forward/back, jump to year.
- Fuzzy dates in replay: spread undated-within-year items sensibly across the period, and place unknown-date items in an "undated" bucket outside the replay.
- Replay export as GIF/video is in the stretch backlog, but keep the animation driven by a deterministic function of time so it can be rendered frame by frame later.

### 6.13 Stats (all derived live from data, never stored redundantly)
- % of countries visited, with a selectable denominator: 193 UN members, 195 (UN members plus observers), or the full Natural Earth country list (default 193; make it a setting and show the denominator on screen).
- % of regions visited per country (e.g., "14 of 28 states"), with a country drill-down list and a progress bar.
- % of world land area visited (area-weighted using country/region area; document how partially visited countries are treated, e.g., by visited admin-1 area).
- Continents covered (of 6 inhabited plus Antarctica shown separately), countries and regions counts
- Total distance traveled (from consecutive visit order and/or trip legs; document the method), trips per year, visits per year, days away
- Trek stats and peak stats (from 6.8, 6.9)
- Fun facts: times around the Earth, farthest point from home, northernmost/southernmost/easternmost/westernmost places, most visited place, longest trip, highest altitude
- Time spent: countries ranked by days spent where date ranges exist
- Charts: visits per year, countries over time (cumulative), continent breakdown, altitude bar chart

### 6.14 Achievements
- Data-driven achievement definitions (id, name, description, tier bronze/silver/gold, rule key, icon) evaluated by a rules engine on every relevant data change, with unlock toasts and an achievements page showing progress for locked ones.
- Starter set (implement all, and make it trivial to add more):
  * First pin, first visit, first wishlist item, first trip planned, first trip completed
  * Countries visited: 5, 10, 25, 50, 100
  * Continents: 3, 5, 6 ("all six inhabited continents")
  * Visited every region in a country (any country), and in 3 countries
  * First trek, 100 km trekked total, 500 km trekked total, 10,000 m total ascent
  * First 3000 m, 4000 m, 5000 m, 6000 m, 8000 m altitude reached
  * Bagged first peak, finished a peak list (any), finished the Seven Summits, finished the 14 eight-thousanders
  * Crossed the equator, crossed the Arctic Circle, crossed the Antarctic Circle, crossed the Tropic of Cancer/Capricorn
  * Visited the same place 5 times ("regular")
  * Traveled 40,075 km total ("around the world")
  * Visited a country on every inhabited continent in a single year
  * Long-trip and short-trip badges (e.g., 30+ day trip, weekend micro-trip)
  * Wishlist conversion: completed 10 wishlist places
- Achievements must be computed from data (not manually granted) and re-evaluated if data is edited or deleted (unlocks can be revoked or marked stale; document the behavior). Unlock dates should reflect the date the qualifying event happened where possible, not just when the app computed it.

### 6.15 Import, export, backup
- Import: GPX (treks and track history), CSV (places/visits with documented columns), JSON (full app format). Stretch: Google Takeout location history, photo EXIF scan for GPS and dates.
- Export: full JSON backup, GeoJSON (places, tracks), CSV (visits, places), GPX (treks), and a single-file portable database copy.
- Backup: one-click backup plus automatic rolling backups before migrations and on a schedule (configurable folder, keep last N). Optional passphrase encryption of backups.
- Because the data is one file, document how to move it between machines (USB stick, Syncthing). Include a "merge another travel file into mine" option as a stretch with duplicate detection.

## 7. DATA SOURCES AND BUILD PIPELINE

Provide reproducible scripts (and a README) for building every bundled dataset, so the app can be regenerated and updated:
- Basemap: OpenStreetMap extract (Geofabrik planet or continent files) -> Planetiler/Protomaps -> trimmed layers -> PMTiles to about zoom 8. Document commands, expected size and layer list.
- Borders: Natural Earth admin-0 and admin-1 (public domain), simplified (mapshaper or similar), stored as GeoJSON/TopoJSON or in tiles plus an indexed geometry table for point-in-polygon.
- Cities: GeoNames cities15000 by default, with a build option for cities5000 or cities1000 (attribution required, CC BY)
- Country facts: open country dataset (e.g., mledoze/countries or equivalent) plus curated plug/driving-side tables
- Peaks: extracted from OSM natural=peak or Wikidata, filtered and de-duplicated, plus hand-curated lists with verified elevations
- Terrain: DEM (SRTM or Copernicus) -> terrarium/RGB PNG or WebP tiles -> PMTiles, per region, plus the script to create packs from a bounding box
- Fonts/glyphs: build glyph PBFs for the chosen Noto Sans subsets and scripts
- Flags: license-compatible SVG set (e.g., flag-icons, MIT)
- Produce a size report after build (per asset) and enforce the budget with a CI check.

Approximate size budget to aim for:
- App code and shell: under 15 MB (Tauri)
- Basemap (zoom 0-8, trimmed): 300-800 MB
- Admin-1 borders: 20-40 MB, admin-0: 1-10 MB
- Cities DB: 5-30 MB, peaks DB: a few MB, country facts and flags: a few MB
- Fonts/glyphs/sprites: 2-10 MB (more with extra scripts)
- Optional terrain packs: tens to hundreds of MB each
- User data: a few MB, plus any photos the user attaches (stored by reference path, not copied, unless the user opts in)

## 8. UI/UX

- Layout: a map filling the window, a left rail with mode switcher and layers/filters, a right contextual panel (place card / trip / trek / stats / country card), a bottom panel for the timeline scrubber and elevation profile, and a command palette (Ctrl/Cmd+K) for search and actions.
- Main screens: Map, Places & Wishlist, Trips, Treks, Peaks, Countries, Timeline, Stats, Achievements, Settings, About & Licenses.
- Onboarding: first-run wizard to set home location, units, theme, denominator, and optionally import a CSV/GPX; show an empty-state with sample data toggle for demoing.
- Keyboard shortcuts for modes, search, add place, toggle globe, toggle terrain, play/pause replay.
- Accessibility: keyboard navigable, ARIA labels on controls, color-blind-safe palette option, adjustable UI scale, respect prefers-reduced-motion (disable globe spin and replay flourishes).
- i18n-ready UI strings (English first), unit settings (km/mi, m/ft), and date formatting by locale.

## 9. NON-FUNCTIONAL REQUIREMENTS

- Performance: lazy-load heavy datasets, index geometry (bbox prefilter before point-in-polygon), debounce recomputation, run heavy work (GPX parsing, stats recomputation, point-in-polygon batches) off the main thread (Web Worker or Rust command).
- Reliability: atomic writes, migrations with automatic backups, never corrupt the DB on crash, undo for destructive actions.
- Privacy: no network, no analytics, no crash reporting. All data stays on disk.
- Code quality: strict TypeScript, clear module boundaries (data, geo, map, ui, features), unit tests for geo logic, stats, date precision handling, achievement rules and GPX processing, fixture data for tests.
- Documentation: README with setup and data build steps, ARCHITECTURE.md, DATA_SOURCES.md with licenses, and a short user guide.

## 10. PHASED IMPLEMENTATION PLAN (follow this order; confirm with me between phases)

Phase 0: Repo scaffold, Tauri + Svelte + MapLibre + PMTiles wiring, SQLite with migrations, theme token system, data-build scripts skeleton, offline-check test
Phase 1: Basemap, country and admin-1 borders, offline search, click-to-add places, place cards, wishlist flag
Phase 2: Visits with fuzzy dates, auto-derived and manual region/country shading, status map mode, layers and filters
Phase 3: Stats panel (including all percentage metrics and denominator setting)
Phase 4: Country facts dataset and cards
Phase 5: Trips with ordered stops, legs as arcs, distance/duration estimates, status flow and "Complete trip"
Phase 6: Timeline view and replay mode
Phase 7: Treks: GPX import, stats, elevation profile linked to the map, trek stops
Phase 8: Peak bagging lists, peak ascents, GPX peak detection
Phase 9: Globe projection, scratch-map mode, heatmap mode, remaining map modes, full theme set
Phase 10: 3D terrain view with DEM pack installer
Phase 11: Achievements engine and page
Phase 12: Import/export/backup polish, onboarding, accessibility pass, performance pass, packaging and installers, licenses screen

For each phase deliver: working code, tests, any data-build scripts needed, a short changelog, and a manual test checklist so I can verify it.

## 11. HOW TO RESPOND

- Be concrete: give file trees, key code, SQL schemas, and exact commands. Don't hand-wave with "implement X here".
- When a decision has trade-offs, give your recommendation and why in 2-3 lines, then proceed with it unless I object.
- Flag any licensing risk, size-budget risk, or MapLibre/PMTiles limitation you hit (e.g., globe + terrain interaction, raster-dem via PMTiles) as soon as you see it.
- If something I asked for is not feasible offline within the size budget, say so and offer the closest alternative.

## 12. STRETCH BACKLOG (do NOT build now; keep the architecture compatible)

- Nearby wishlist nudges: when adding a trip stop, suggest unvisited wishlist places within about 100-150 km
- Best-season hints from bundled climate grids and manual season tags
- Time zone and jet-lag display between stops
- Packing list templates per trip type
- Budget tracker with manual currency rates and cost per day
- Trip export to PDF itinerary and ICS calendar
- Trek stage planner (Naismith's rule), acclimatization warnings, trek comparison overlays
- Photo linking via EXIF GPS/date scan, "On this day" memories, travel companion stats
- Year-in-review ("wrapped") summary, yearly goals, gap finder (nearest unvisited region to complete a country)
- Exportable SVG/PNG posters, replay export as GIF/video
- District-level shading pack (e.g., India) as an optional data pack
- Google Takeout import, merge two travelers' files, contour-line pack

## 13. DEFAULTS AND ASSUMPTIONS (change only if I say so)

- Shading granularity: country + states/provinces (admin-1); districts later as an optional pack
- Country denominator: 193 UN members
- Units: kilometers and meters, with a setting for miles and feet
- Basemap max zoom about 8, no street-level data
- Home location asked on first run and used for "farthest from home" stats
- App name is a placeholder: "Atlas" (rename freely)
- Language: English UI first, with multi-script map labels

Begin with your clarifying questions (if any), the architecture proposal, and the phased plan.