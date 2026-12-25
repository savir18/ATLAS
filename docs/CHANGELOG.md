# Changelog

## 1.5.0

**The website, made for phones**
- Opens after an 8 MB download instead of 52 MB; the rest comes when something needs it
- Works without a connection once opened, and can be put on the home screen like an app (Settings, On this device)
- A bar with the six main sections and a "More" sheet for the others, a wide search field, and wording for fingers instead of mouse and keyboard
- Games come first, their options fold away
- Back (the button, or the swipe) closes what is open, one thing at a time, before it leaves the site
- On an iPhone, saving a picture, an itinerary or a copy of your data opens the share sheet
- A layout for a phone on its side; no accidental zooming, pull-to-refresh or grey flashes
- A shared link shows a picture and a description

**Quicker start.** Tap the flags of the countries you have been to, on first start or later from Countries

**Trips**
- The best months for all stops together, from typical weather
- What the weather is usually like at each stop in the month you are there
- A shorter order for the stops, when there is one; one click to use it, one to undo
- On a phone the route stays in view above the details, for trips and treks
- The map goes to a trip or trek wherever you open it from, and the short way round over the date line

**Fonts.** Fourteen typefaces in Settings, and a new house style: Onest for text, Unbounded for headings, Instrument Serif in the vintage theme, Chakra Petch in the hologram

**Looks**
- Flags in the lists of places, countries, the timeline and statistics
- The menu is grouped, and nothing in it is hidden in low windows
- A town you have pinned is no longer named twice on the map
- Country cards show the time there now and open the country in the hologram
- Badge messages come as one, with a button to the badges
- A city found under another name says so ("also Bombay")

## 1.4.0

**Hologram.** A new section: the world as a 3D hologram above a projector, with real mountain heights
- My travels: places you have been to are beams of light, trips are glowing arcs, countries and states shine in their status colour
- Click a country and it rises out of the globe, with its weather through the year and photos of its sights
- Day and night now, with city lights where it is dark
- Drawn at up to 4K, with a button that saves the view as a 3840 x 2160 picture
- Four mirrored views for a clear plastic pyramid: laid flat, the screen shows a globe that floats in the air

**When to go.** Pick a month and see where the weather is usually mild and dry
- The globe is coloured for the month; Play runs through the year. Temperature and rain can be shown too
- A list of good places for that month, with your wishlist first

**Also**
- Computers without a graphics chip get a lighter hologram, so that the buttons still answer at once
- A link that ends in `#hologram` opens it straight away

## 1.3.0

**Games.** A new section with eight of them, on a flat map or a globe, for the whole world, one continent or India:
- Photo guess: look at one of 288 photos in 4K and put a pin where it was taken
- Pin the city, Find it on the map, Mystery country (guess from the weather, size and neighbours), Flags, Capitals, Outlines, Name them all
- A daily challenge that is the same for everyone, with a streak; three difficulty levels, optional timer, best scores, results to copy

**A livelier map**
- Country and region names with flags under the pointer
- "Take me somewhere" (R) opens a random sight; countries show photos of their sights, which go on your wishlist with one click
- The globe fills the view, has stars behind it in dark themes, and stops spinning when it can't be seen or the computer is slow

**4K**
- On very large screens everything grows to match: text, buttons, names, pins and lines
- Replay videos record in 4K; posters were already larger than that
- The web version's map has one more level of detail

**Phones.** The web version has a layout of its own on small screens: menu along the bottom, full-width lists, cards over the map.

**Fixed**
- The map comes back by itself after the graphics driver drops it (sleep, driver update)
- Outdated capitals in the source data (Astana, Gitega, Dodoma and others)
- Badges are worked out up to 30 times faster, which people with long histories and wishlists notice on every edit

## 1.2.0

New
- Districts: 44,800 districts, counties and municipalities in 164 countries. Turn them on in Layers or with D; a
  district counts once you have visited a place in it. Country and state cards show how many you have
- Typical weather on every place card: day and night temperature and rain by month, corrected for height in the
  mountains, with the usually mild and dry months, which can become your best months in one click
- Trips warn when a stop falls in a month that is usually very hot, very wet or freezing
- Itineraries export straight to PDF, with a small route map and the packing list, in any script
- Assam, Punjab and Uttar Pradesh joined the Indian state high points, which now cover all 28 states
- Search reaches every screen, map mode, theme, trip and trek; ? lists all shortcuts
- A test version that runs in a browser and keeps its data there

Better to look at and use
- Names on the map are readable in every theme; shading fades as you zoom in; forests no longer look visited
- No more town names printed twice under your own pins
- Layouts for small windows and for 140% text; no text under 11 px; menus open next to their button
- Opening a screen in a small window closes the card that would have covered it
- Settings has a jump bar; opening the app shows a progress screen

Fixed
- Towns on small islands and quays (Tromsø, Ushuaia) had no country
- Hill shading appeared after changing map mode with 3D off
- Notes being typed were lost if the panel closed at that moment, or if a refresh of an earlier save arrived late
- Many quick edits in a very large history could take a minute to go through
- Contour lines never appeared on computers too busy to start them within 20 seconds

## 1.1.0

Most of the stretch backlog, and a full-scale test pass.

New
- Trips: packing lists from five templates, a budget with typed exchange rates, time-zone changes and
  jet-lag estimates between stops, notes per stop, nearby wishlist suggestions, best-month warnings,
  export as a printable page or a calendar file
- Insights: on this day, year in review, yearly goals, closest countries to complete, travel companions
- Create: travel posters (world or one country, five themes, PNG or SVG) and a recorded replay video
- Treks: day stages with walking times, altitude hints, side-by-side comparison of two treks
- Contour lines in 3D view, worked out on your computer from the installed terrain packs
- Photos: find visits from the place and time in your pictures, previews on place cards
- Google location history import (phone Timeline export and older Takeout files)
- Place cards show the local time there and your best months
- Country cards: flag and practical facts, with a committed and reviewed Wikidata snapshot
- Trips can be restored from the trash

Fixed
- Notes typed just before pressing Escape were lost; they are now saved first
- The JSON export left out treks, GPX files, summits and peak lists. It now carries everything
- The JSON export no longer includes the backup passphrase
- Importing a file from someone with a companion of the same name failed; files now merge without duplicates
- Restoring a deleted trek's place now restores the trek; emptying the trash handles treks, trips and links
- Bursts of edits no longer reload all data after each one
- A damaged terrain pack is refused instead of possibly crashing the app
- Arcs between points on the 180° meridian, and visits whose end date is before their start
- The map's scale bar follows the miles setting
- Dark themes stay dark with the colour-blind-safe option; status labels meet text contrast in every theme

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
