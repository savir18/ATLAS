<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { tripBox } from './core/trips';
  import { computeStatus } from './core/status';
  import { tallyDistricts } from './core/districts';
  import { assetBase, mapArchives } from './data/bridge';
  import * as repo from './data/repo';
  import { store, type Screen, type Selection } from './data/store.svelte';
  import { flagUrl } from './data/flags.svelte';
  import AboutPanel from './features/AboutPanel.svelte';
  import AreaCard from './features/AreaCard.svelte';
  import CountriesPanel from './features/CountriesPanel.svelte';
  import DraftCard from './features/DraftCard.svelte';
  import MapToolbar from './features/MapToolbar.svelte';
  import Onboarding from './features/Onboarding.svelte';
  import PlaceCard from './features/PlaceCard.svelte';
  import PlacesPanel from './features/PlacesPanel.svelte';
  import SearchPalette from './features/SearchPalette.svelte';
  import SettingsPanel from './features/SettingsPanel.svelte';
  import StatsPanel from './features/StatsPanel.svelte';
  import TrashPanel from './features/TrashPanel.svelte';
  import { t } from './i18n';
  import { MapController, type ClickTarget } from './map/controller';
  import { filterVisits, pinFeatures, shadingMaps, tripFeatures } from './map/sync';
  import TripsPanel from './features/TripsPanel.svelte';
  import TimelinePanel from './features/TimelinePanel.svelte';
  import TreksPanel from './features/TreksPanel.svelte';
  import PeaksPanel from './features/PeaksPanel.svelte';
  import { baggedSet } from './core/peaks';
  import TerrainControls from './features/TerrainControls.svelte';
  import AchievementsPanel from './features/AchievementsPanel.svelte';
  import InsightsPanel from './features/InsightsPanel.svelte';
  import StudioPanel from './features/StudioPanel.svelte';
  import type { ProcessedTrack } from './core/gpx/gpx';
  import { photos } from './data/gamesRepo';
  import SightView from './features/SightView.svelte';
  import GamesScreen from './features/games/GamesScreen.svelte';
  import HoloScreen from './features/holo/HoloScreen.svelte';
  import TicksDialog from './features/TicksDialog.svelte';
  import MoreSheet from './features/MoreSheet.svelte';
  import ShortcutsDialog from './features/ShortcutsDialog.svelte';
  import ReplayBar from './features/ReplayBar.svelte';
  import { buildTimeline, frameAt } from './core/replay';
  import { arcGeometry } from './core/geo/arc';
  import { applyFonts, fontsFor } from './fonts';
  import { applyThemeTokens, resolveTheme } from './themes';
  import Icon from './ui/Icon.svelte';
  import Loading from './ui/Loading.svelte';
  import Toasts from './ui/Toasts.svelte';

  let mapEl: HTMLDivElement;
  let ctl = $state<MapController | null>(null);
  let mapReady = $state(false);
  /** A trip or trek is open: on a phone its route stays in view above the details. */
  const routeOpen = $derived((store.screen === 'trips' && !!store.focusTripId) || (store.screen === 'treks' && !!store.focusTrekId));
  let basemapMissing = $state(false);
  let systemDark = $state(typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches);

  const theme = $derived.by(() => {
    void systemDark;
    return resolveTheme(store.settings.theme, store.settings.cbSafe);
  });
  /** A 4K monitor without system scaling shows 14-pixel text as specks: enlarge everything to match the room there is. */
  const measureRoom = () => (typeof window === 'undefined' || devicePixelRatio >= 1.4 ? 1 : Math.max(1, Math.min(2.2, Math.round(Math.min(innerWidth / 2000, innerHeight / 1120) * 20) / 20)));
  let roomScale = $state(measureRoom());
  const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Shading follows the year/companion filters; with no filter it is the full status.
  const filtered = $derived(filterVisits(store.visits, store.settings.filters));
  const mapStatus = $derived(
    filtered === store.visits
      ? store.status
      : computeStatus({ places: store.places, visits: filtered, overrides: store.overrides, admin1: store.ref.admin1, countries: store.ref.countries, plannedPlaceIds: store.planned }),
  );

  // `start` opens a new group in the menu; `bar` earns a place in the bar on a phone.
  const screens = [
    { id: 'map', icon: 'map', label: 'nav.map', bar: true },
    { id: 'hologram', icon: 'holo', label: 'nav.hologram', bar: true },
    { id: 'games', icon: 'game', label: 'nav.games', bar: true },
    { id: 'places', icon: 'list', label: 'nav.places', bar: true, start: true },
    { id: 'trips', icon: 'route', label: 'nav.trips', bar: true },
    { id: 'treks', icon: 'mountain', label: 'nav.treks' },
    { id: 'peaks', icon: 'flag', label: 'nav.peaks' },
    { id: 'timeline', icon: 'clock', label: 'nav.timeline', start: true },
    { id: 'countries', icon: 'globe', label: 'nav.countries' },
    { id: 'stats', icon: 'stats', label: 'nav.stats' },
    { id: 'insights', icon: 'bulb', label: 'nav.insights' },
    { id: 'achievements', icon: 'trophy', label: 'nav.achievements' },
    { id: 'studio', icon: 'image', label: 'nav.studio' },
    { id: 'trash', icon: 'trash', label: 'nav.trash', end: true },
    { id: 'settings', icon: 'settings', label: 'nav.settings' },
    { id: 'about', icon: 'info', label: 'nav.about' },
  ] as const satisfies readonly { id: Screen; icon: string; label: string; bar?: boolean; start?: boolean; end?: boolean }[];
  const inBar = (id: Screen) => screens.some((x) => x.id === id && 'bar' in x);
  let more = $state(false);

  onMount(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onMq = () => (systemDark = mq.matches);
    mq.addEventListener('change', onMq);
    // A shared link can open a screen: …/ATLAS/#games
    const wanted = screens.find((s) => s.id === location.hash.slice(1));
    if (wanted) store.screen = wanted.id;
    void store.init();
    if (import.meta.env.MODE === 'web')
      void import('./web/back').then((b) => (watchBack = b.backCloses(b.browserTrail, () => anyOpen, goBack, (f) => addEventListener('popstate', f))));
    if (import.meta.env.MODE === 'web') void import('./web/install').then((w) => w.setUp(() => store.toast(t('web.updated'), { kind: 'error' })));
    const onSaveFailed = () => store.toast(t('web.saveFailed'), { kind: 'error' });
    window.addEventListener('atlas-save-failed', onSaveFailed);
    window.addEventListener('keydown', onKey);
    const onResize = () => (roomScale = measureRoom());
    window.addEventListener('resize', onResize);
    const ro = new ResizeObserver(() => ctl?.resize());
    ro.observe(mapEl);
    return () => {
      mq.removeEventListener('change', onMq);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('atlas-save-failed', onSaveFailed);
      ro.disconnect();
      ctl?.destroy();
    };
  });

  $effect(() => applyThemeTokens(theme));
  $effect(() => applyFonts(fontsFor(store.settings.font, theme.name)));
  $effect(() => void (store.ready && flagUrl(null))); // so that the first name under the pointer already has its flag

  // Create the map once data is loaded.
  $effect(() => {
    if (!store.ready || ctl) return;
    void (async () => {
      const base = assetBase();
      let basemap: { maxzoom: number } | null = null;
      let districtTiles: { maxzoom: number } | null = null;
      try {
        const archives = (await mapArchives('archives')) as { name: string; header: { max_zoom: number } }[];
        const b = archives.find((a) => a.name === 'basemap');
        if (b) basemap = { maxzoom: b.header.max_zoom };
        const d = archives.find((a) => a.name === 'districts');
        if (d && store.districtTotals) districtTiles = { maxzoom: d.header.max_zoom };
      } catch {
        basemap = null;
      }
      basemapMissing = !basemap;
      try {
        store.packs = (await mapArchives('packs')) as typeof store.packs;
      } catch {
        store.packs = [];
      }
      const dem = store.packs.length ? { maxzoom: Math.max(...store.packs.map((p) => p.header.max_zoom)) } : null;
      let transformRequest: import('maplibre-gl').RequestTransformFunction | undefined;
      if (import.meta.env.MODE === 'web') {
        const w = await import('./web/tiles');
        w.installTiles();
        transformRequest = w.toTiles;
      }
      store.mapEnv = { base, basemap, transformRequest };
      ctl = new MapController({
        container: mapEl,
        base,
        basemap,
        theme,
        mode: store.settings.mode,
        globe: store.settings.globe,
        dem,
        textScale: store.screenScale,
        describe,
        // On a phone an open card hides the lower part of the map.
        // The shares match the sheets in app.css.
        covered: () => {
          const h = mapEl.clientHeight;
          if (innerWidth >= 700) return { top: 0, bottom: 0 };
          if (store.selection) return { top: 100, bottom: h * 0.64 };
          return routeOpen ? { top: 0, bottom: h * 0.6 } : { top: 0, bottom: 0 };
        },
        transformRequest,
        districts: districtTiles,
        camera: store.settings.camera,
        onClick: handleMapClick,
        onMove: (camera) => {
          view = { lat: camera.center[1], lon: camera.center[0], zoom: camera.zoom };
          clearTimeout(cameraTimer);
          cameraTimer = setTimeout(() => void store.setSetting('camera', camera), 800);
        },
        onReady: () => (mapReady = true),
        onTrackHover: (trekId, ll) => {
          if (store.screen === 'treks' && trekId && trekId === store.focusTrekId) store.trekHover = ll;
        },
      });
    })();
  });
  $effect(() => {
    const hooks = (window as unknown as { __atlas?: Record<string, unknown> }).__atlas; // browser build only
    if (hooks && ctl) hooks.map = () => ctl!.raw();
  });
  let cameraTimer: ReturnType<typeof setTimeout>;
  let achTimer: ReturnType<typeof setTimeout>;
  $effect(() => {
    void store.achievementResults;
    if (!store.ready) return;
    clearTimeout(achTimer);
    achTimer = setTimeout(() => void store.syncAchievements(), 250);
  });
  let view = $state<{ lat: number; lon: number; zoom: number }>({ lat: 0, lon: 0, zoom: 1 });
  const terrainCovered = $derived(
    store.packs.some((p) => {
      const [x0, y0, x1, y1] = p.header.bounds;
      return view.lon >= x0 && view.lon <= x1 && view.lat >= y0 && view.lat <= y1 && view.zoom <= p.header.max_zoom + 3;
    }),
  );
  $effect(() => {
    const t = store.terrain;
    ctl?.setTerrain({ on: t.on && store.packs.length > 0, exaggeration: t.exaggeration, hillshade: t.hillshade, contours: t.contours });
  });
  $effect(() => {
    // Terrain opens in Mercator; globe with terrain is a manual choice.
    if (store.terrain.on && store.settings.globe) void store.setSetting('globe', false);
  });

  $effect(() => {
    ctl?.setTheme(theme);
  });
  $effect(() => {
    ctl?.setMode(store.poster && store.settings.mode === 'explore' ? 'poster' : store.settings.mode);
  });
  $effect(() => {
    ctl?.setUnits(store.settings.units === 'imperial');
  });
  $effect(() => {
    ctl?.setGlobe(store.settings.globe);
  });
  $effect(() => {
    // Never behind something that hides the map: that would only cost battery.
    ctl?.setSpin(store.settings.globe && store.settings.spin && !reducedMotion && !store.full && !store.sight);
  });
  $effect(() => {
    store.screenScale = Math.round((store.settings.uiScale ?? 1) * roomScale * 100) / 100;
    document.documentElement.style.setProperty('--ui-scale', String(store.screenScale));
    ctl?.setTextScale(store.screenScale);
  });
  // Heatmap: visits or days per region, log-scaled to 0..1.
  $effect(() => {
    if (!ctl) return;
    if (store.settings.mode !== 'heatmap') {
      ctl.setHeat(new Map());
      return;
    }
    const raw = new Map<number, number>();
    if (store.settings.heatBy === 'visits') {
      for (const [code, r] of mapStatus.regions) if (r.visits > 0) raw.set(store.regionByCode.get(code)!.fid, r.visits);
    } else {
      for (const v of filtered) {
        if (v.deleted_at || v.date_precision !== 'day' || !v.start_date) continue;
        const p = store.placeById.get(v.place_id);
        const r = p?.admin1_code ? store.regionByCode.get(p.admin1_code) : undefined;
        if (!r || p?.deleted_at) continue;
        const days = v.end_date ? Math.round((Date.parse(v.end_date) - Date.parse(v.start_date)) / 86_400_000) + 1 : 1;
        raw.set(r.fid, (raw.get(r.fid) ?? 0) + Math.max(1, days));
      }
    }
    const max = Math.max(1, ...raw.values());
    ctl.setHeat(new Map([...raw].map(([k, v]) => [k, Math.max(0.05, Math.log1p(v) / Math.log1p(max))])));
  });
  const timeline = $derived(store.replay.active ? buildTimeline(store.visits, store.places) : null);
  const replayFrame = $derived(timeline ? frameAt(timeline, store.replay.t) : null);
  // Replay redraws only when the visible set or the travelling arc changes noticeably.
  const replayKey = $derived(replayFrame ? `${replayFrame.shown}:${Math.round(replayFrame.nextProgress * 24)}` : '');
  const arcCache = new Map<string, ReturnType<typeof arcGeometry>>();

  $effect(() => {
    if (!ctl || replayFrame) return;
    const m = shadingMaps(mapStatus, store.ref, store.settings.shadeRegions);
    ctl.setShading(m.countries, m.regions);
  });
  $effect(() => {
    if (!ctl || replayFrame) return;
    const sel = store.selection;
    ctl.setPins(pinFeatures(store.places, mapStatus.places, store.settings.filters, sel?.kind === 'place' ? sel.id : null));
  });
  $effect(() => {
    void replayKey;
    if (!ctl || !timeline || !replayFrame) return;
    const f = replayFrame;
    const countries = new Map<number, 'partial'>();
    for (const iso of f.countries) for (const fid of store.ref.countryFids.get(iso) ?? []) countries.set(fid, 'partial');
    const regions = new Map<number, 'visited'>();
    for (const code of f.regions) {
      const r = store.regionByCode.get(code);
      if (r) regions.set(r.fid, 'visited');
    }
    ctl.setShading(countries, regions);
    const shown = new Set(f.places);
    const status = new Map(f.places.map((id) => [id, 'visited' as const]));
    ctl.setPins(pinFeatures(store.places.filter((p) => shown.has(p.id)), status, { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null }, null));
    const ev = timeline.events;
    const lines = [];
    const located: number[] = [];
    for (let i = 0; i < Math.min(f.shown + 1, ev.length); i++) if (ev[i].lat !== null) located.push(i);
    for (let k = 1; k < located.length; k++) {
      const a = ev[located[k - 1]];
      const b = ev[located[k]];
      if (a.placeId === b.placeId) continue;
      const done = located[k] < f.shown;
      if (!done && f.nextProgress <= 0) continue;
      const key = `${a.placeId}>${b.placeId}`;
      let g = arcCache.get(key);
      if (!g) {
        g = arcGeometry([a.lon!, a.lat!], [b.lon!, b.lat!]);
        arcCache.set(key, g);
      }
      let geometry = g;
      if (!done) {
        const flat = g.coordinates.flat();
        const take = Math.max(2, Math.round(flat.length * f.nextProgress));
        geometry = { type: 'MultiLineString', coordinates: [flat.slice(0, take)] };
      }
      lines.push({ type: 'Feature' as const, properties: { status: 'completed', focused: !done || located[k] === f.shown - 1, tripId: '' }, geometry });
    }
    ctl.setTrips({ type: 'FeatureCollection', features: lines }, { type: 'FeatureCollection', features: [] });
  });
  $effect(() => {
    if (!ctl || !store.districtTotals) return;
    const on = store.settings.districts && !store.replay.active;
    const states = new Map<number, 'visited' | 'wishlist'>();
    if (on) {
      const tally = mapStatus === store.status ? store.districts : tallyDistricts(store.districtOf, mapStatus.places);
      for (const d of store.districtOf.values()) {
        const s = tally.status.get(d.code);
        if (s) states.set(d.fid, s);
      }
    }
    ctl.setDistricts(on, states);
  });
  $effect(() => {
    const sel = store.selection;
    ctl?.selectDistrict(store.settings.districts && sel?.kind === 'region' && sel.district ? sel.district.fid : null);
  });
  $effect(() => {
    if (!ctl) return;
    const sel = store.selection;
    if (sel?.kind === 'country') ctl.select({ source: 'admin0', ids: store.ref.countryFids.get(sel.iso2) ?? [] });
    else if (sel?.kind === 'region') {
      const r = store.regionByCode.get(sel.code);
      ctl.select(r ? { source: 'admin1', ids: [r.fid] } : null);
    } else ctl.select(null);
  });
  $effect(() => {
    if (ctl) ctl.moving = store.movingPlaceId !== null;
  });
  $effect(() => {
    if (!ctl) return;
    const focus = store.focusTrekId;
    const features = store.liveTreks
      .filter((x) => x.track_geojson)
      .map((x) => ({ type: 'Feature' as const, properties: { trekId: x.id, focused: x.id === focus }, geometry: JSON.parse(x.track_geojson!) }));
    ctl.setTreks({ type: 'FeatureCollection', features });
  });
  $effect(() => {
    if (!ctl) return;
    const ov = store.screen === 'peaks' ? store.peakOverlay : null;
    const bagged = baggedSet(store.ascents);
    const unitFt = store.settings.units === 'imperial';
    ctl.setPeaks({
      type: 'FeatureCollection',
      features: (ov?.peaks ?? []).map((p) => ({
        type: 'Feature' as const,
        properties: { id: p.id, name: p.name, bagged: bagged.has(p.id), ele: p.elevation_m === null ? '' : unitFt ? `${Math.round(p.elevation_m * 3.28084)} ft` : `${p.elevation_m} m` },
        geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] },
      })),
    });
  });
  $effect(() => {
    ctl?.setTrekHover(store.screen === 'treks' ? store.trekHover : null);
  });
  $effect(() => {
    if (!ctl || store.replay.active) return;
    const tf = tripFeatures(store.trips, store.stopsByTrip, store.legs, store.placeById, store.focusTripId);
    ctl.setTrips(tf.lines, tf.stops);
    ctl.setDimmed(store.focusTripId !== null && store.screen === 'trips');
  });

  async function handleMapClick(target: ClickTarget): Promise<void> {
    if (store.movingPlaceId) {
      const id = store.movingPlaceId;
      store.movingPlaceId = null;
      await repo.updatePlace(id, { lat: target.lngLat.lat, lon: target.lngLat.lon });
      store.toast(t('toast.moved'), { undo: false });
      store.selection = { kind: 'place', id };
      return;
    }
    if (target.kind === 'place' && target.id) select({ kind: 'place', id: target.id });
    else if (target.kind === 'region' && target.code) select({ kind: 'region', code: target.code, lat: target.lngLat.lat, lon: target.lngLat.lon, district: target.district });
    else if (target.kind === 'country' && target.iso2) select({ kind: 'country', iso2: target.iso2 });
    else if (target.kind === 'trek' && target.id) {
      store.focusTrekId = target.id;
      store.screen = 'treks';
    }
    else store.selection = null;
  }

  let panelEl = $state<HTMLElement>();
  /** In smaller windows a card covers the panel, so opening a screen has to close the card. */
  async function uncoverPanel(): Promise<void> {
    await tick();
    if (store.selection && panelEl && getComputedStyle(panelEl).visibility === 'hidden') store.selection = null;
  }
  function goTo(id: Screen): void {
    more = false;
    store.screen = id;
    void uncoverPanel();
  }
  let lastScreen = store.screen;
  $effect(() => {
    if (store.screen === lastScreen) return;
    lastScreen = store.screen;
    void uncoverPanel();
  });

  function describe(a: { iso2: string; region: string | null }): { title: string; sub: string; flag: string | null } | null {
    const country = store.countryByIso.get(a.iso2);
    if (!country) return null;
    const flag = flagUrl(a.iso2);
    const word = (s: string | undefined) => (s && s !== 'none' ? t(`status.${s}`) : '');
    if (a.region) return { title: store.regionByCode.get(a.region)?.name ?? '', sub: [country.name, word(store.status.regions.get(a.region)?.status)].filter(Boolean).join(' · '), flag };
    return { title: country.name, sub: word(store.status.countries.get(a.iso2)?.status), flag };
  }

  /** Somewhere unexpected: a sight if there are photos, otherwise a country. */
  async function surprise(): Promise<void> {
    if (store.screen !== 'map') store.screen = 'map';
    const sights = await photos();
    if (sights.length) {
      const p = sights[Math.floor(Math.random() * sights.length)];
      store.selection = { kind: 'country', iso2: p.iso2 };
      const near = sights.filter((x) => x.iso2 === p.iso2);
      store.sight = { list: near, at: near.indexOf(p) };
      ctl?.flyTo(p.lon, p.lat, 5);
    } else {
      const list = store.ref.countries.filter((c) => c.un_member);
      const c = list[Math.floor(Math.random() * list.length)];
      openFromPanel({ kind: 'country', iso2: c.iso2 });
    }
  }

  function select(sel: Selection): void {
    store.selection = sel;
  }

  /** Something lies over the bare map. On the website, Back closes it. */
  const onTop = $derived(more || store.poster || !!store.sight || store.shortcutsOpen || store.paletteOpen || store.ticksOpen || !!store.movingPlaceId || store.replay.active || !!store.selection);
  const anyOpen = $derived(onTop || store.playing || store.screen !== 'map');
  let watchBack = $state.raw<(() => void) | null>(null);
  $effect(() => {
    if (anyOpen) watchBack?.();
  });
  /** One step back: what Esc does, and from a trip or trek to its list. */
  function goBack(): void {
    if (!onTop && store.screen === 'trips' && store.focusTripId) store.focusTripId = null;
    else if (!onTop && store.screen === 'treks' && store.focusTrekId) store.focusTrekId = null;
    else document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  function onKey(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey;
    if (store.playing && !mod) return;
    const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      store.paletteOpen = !store.paletteOpen;
    } else if (e.key === 'Escape') {
      // Leaving a field saves it; do that before anything closes.
      if (typing) (e.target as HTMLElement).blur();
      if (more) more = false;
      else if (store.poster) store.poster = false;
      else if (store.sight) store.sight = null;
      else if (store.shortcutsOpen) store.shortcutsOpen = false;
      else if (store.paletteOpen) store.paletteOpen = false;
      else if (store.movingPlaceId) store.movingPlaceId = null;
      else if (store.replay.active) store.replay.active = false;
      else if (store.selection) store.selection = null;
      else if (store.screen !== 'map') store.screen = 'map';
    } else if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      void doUndo();
    } else if (!typing && !mod && !e.altKey) {
      if (e.key === ' ' && store.replay.active) {
        e.preventDefault();
        (document.querySelector('[data-testid=replay-bar] .round') as HTMLButtonElement | null)?.click();
      } else if (e.key === '/') {
        e.preventDefault();
        store.paletteOpen = true;
      } else if (e.key === '?') store.shortcutsOpen = !store.shortcutsOpen;
      else if (store.full) return; // the rest are for the map
      else if (e.key === 'e') void store.setSetting('mode', 'explore');
      else if (e.key === 's') void store.setSetting('mode', 'status');
      else if (e.key === 'c') void store.setSetting('mode', 'scratch');
      else if (e.key === 'h') void store.setSetting('mode', 'heatmap');
      else if (e.key === 'g') void store.setSetting('globe', !store.settings.globe);
      else if (e.key === 'd' && store.districtTotals) void store.setSetting('districts', !store.settings.districts);
      else if (e.key === 'r') void surprise();
      else if (e.key === 'p') store.poster = !store.poster;
      else if (e.key === 't' && store.packs.length) store.terrain.on = !store.terrain.on;
    }
  }

  async function doUndo(): Promise<void> {
    const e = await repo.undoLast();
    store.toast(e ? t('toast.undone', { what: t(e.label) }) : t('toast.nothingToUndo'));
  }

  export function flyToSelection(sel: Selection): void {
    if (!ctl) return;
    if (sel.kind === 'place') {
      const p = store.placeById.get(sel.id);
      if (p?.lat != null && p.lon != null) ctl.flyTo(p.lon, p.lat);
    } else if (sel.kind === 'country') {
      const row = store.countryByIso.get(sel.iso2);
      if (row?.bbox) ctl.fitBounds(JSON.parse(row.bbox) as [number, number, number, number], 5);
      else if (row?.lat != null && row.lon != null) ctl.flyTo(row.lon, row.lat, 4);
    } else if (sel.kind === 'region') {
      ctl.flyTo(sel.lon, sel.lat, 5.5);
    } else if (sel.kind === 'draft') ctl.flyTo(sel.lon, sel.lat, 7);
  }

  function detectPeaks(trekId: string, track: ProcessedTrack): void {
    store.peakCheck = { trekId, track };
    store.screen = 'peaks';
  }

  function startReplay(): void {
    store.selection = null;
    store.screen = 'map';
    store.replay.t = 0;
    store.replay.active = true;
    ctl?.flyTo(20, 20, 1.4);
  }

  function fitTrip(tripId: string): void {
    const pts = (store.stopsByTrip.get(tripId) ?? []).map((s) => store.placeById.get(s.place_id)).filter((p) => p && p.lat != null && p.lon != null);
    const box = tripBox(pts.map((p) => ({ lat: p!.lat!, lon: p!.lon! })));
    if (box) ctl?.fitBounds(box, 7);
  }

  function openFromPanel(sel: Selection): void {
    store.selection = sel;
    flyToSelection(sel);
  }
</script>

<div class="app" class:has-panel={store.screen !== 'map' && !store.full && !store.poster} class:has-card={!!store.selection && !store.full && !store.poster} class:route-open={routeOpen} class:in-games={store.full} class:poster={store.poster}>
  <nav class="rail" aria-label={t('nav.label')}>
    <div class="brand" title="Atlas"><Icon name="pin" size={22} /></div>
    {#each screens as s}
      <button class="rail-btn" class:spare={!inBar(s.id)} class:start={'start' in s} class:end={'end' in s} data-screen={s.id} class:active={store.screen === s.id} onclick={() => goTo(s.id)} aria-label={t(s.label)} title={t(s.label)} aria-current={store.screen === s.id ? 'page' : undefined}>
        <Icon name={s.icon} size={20} />
        <span class="cap">{t(s.label)}</span>
      </button>
    {/each}
    <button class="rail-btn more" class:active={more || !inBar(store.screen)} onclick={() => (more = !more)} aria-expanded={more} aria-haspopup="dialog" data-testid="more"><Icon name="grid" size={20} /><span class="cap">{t('nav.more')}</span></button>
  </nav>
  {#if more}<MoreSheet items={screens.filter((x) => !inBar(x.id))} onGo={goTo} onClose={() => (more = false)} />{/if}

  {#if store.screen === 'games' && store.ready}<GamesScreen {theme} />{/if}
  {#if store.screen === 'hologram' && store.ready}<HoloScreen onOpen={(s) => { store.screen = 'map'; openFromPanel(s); }} />{/if}
  {#if store.screen !== 'map' && !store.full && !store.poster}
    <section class="panel" bind:this={panelEl} aria-label={t(`nav.${store.screen}`)} tabindex="0">
      {#if store.screen === 'places'}<PlacesPanel onOpen={openFromPanel} />
      {:else if store.screen === 'trips'}<TripsPanel onOpen={openFromPanel} onFit={fitTrip} />
      {:else if store.screen === 'treks'}<TreksPanel onOpen={openFromPanel} onFit={(bb) => ctl?.fitBounds(bb, 13)} onDetectPeaks={detectPeaks} />
      {:else if store.screen === 'peaks'}<PeaksPanel onFly={(lat, lon) => ctl?.flyTo(lon, lat, 9)} />
      {:else if store.screen === 'timeline'}<TimelinePanel onOpen={openFromPanel} onPlay={startReplay} />
      {:else if store.screen === 'countries'}<CountriesPanel onOpen={openFromPanel} />
      {:else if store.screen === 'stats'}<StatsPanel onOpen={openFromPanel} />
      {:else if store.screen === 'insights'}<InsightsPanel onOpen={openFromPanel} />
      {:else if store.screen === 'studio'}<StudioPanel canvas={() => ctl?.canvas() ?? null} onSharpen={(r) => ctl?.setPixelRatio(r)} onReplay={startReplay} />
      {:else if store.screen === 'achievements'}<AchievementsPanel />
      {:else if store.screen === 'settings'}<SettingsPanel />
      {:else if store.screen === 'about'}<AboutPanel />
      {:else if store.screen === 'trash'}<TrashPanel />{/if}
    </section>
  {/if}

  <main class="map-wrap">
    <div class="map" class:globe={store.settings.globe} bind:this={mapEl} data-testid="map" data-ready={mapReady ? 'true' : 'false'}></div>
    {#if !store.ready && !store.error}<Loading />{/if}
    {#if store.ready && !store.poster}
      <MapToolbar {basemapMissing} onOpenPalette={() => (store.paletteOpen = true)} onSurprise={surprise} />
    {/if}
    {#if store.terrain.on && !store.poster}
      <TerrainControls covered={terrainCovered} onPitch={(p) => ctl?.setPitch(p)} onNorth={() => ctl?.setBearing(0)} />
    {/if}
    {#if store.replay.active && timeline}
      <ReplayBar {timeline} />
    {/if}
    {#if store.demo}
      <div class="demo-banner" role="status">{t('demo.banner')} <button class="link" onclick={() => store.setDemo(false)}>{t('demo.leave')}</button></div>
    {/if}
    {#if store.movingPlaceId}
      <div class="banner" role="status">{t('move.hint')} <button class="link" onclick={() => (store.movingPlaceId = null)}>{t('common.cancel')}</button></div>
    {/if}
    {#if store.error}
      <div class="banner error" role="alert">{t('error.startup')}: {store.error}</div>
    {/if}
  </main>

  {#if store.poster}
    <button class="poster-exit" onclick={() => (store.poster = false)}>{t('poster.exit')}</button>
  {/if}
  {#if store.selection && !store.full && !store.poster}
    <aside class="card" aria-label={t('card.label')} tabindex="0">
      <button class="icon-btn close" onclick={() => (store.selection = null)} aria-label={t('common.close')}><Icon name="close" /></button>
      {#key store.selection}
        {#if store.selection.kind === 'place'}<PlaceCard id={store.selection.id} onFly={() => store.selection && flyToSelection(store.selection)} />
        {:else if store.selection.kind === 'draft'}<DraftCard draft={store.selection} />
        {:else}<AreaCard selection={store.selection} onOpen={openFromPanel} />{/if}
      {/key}
    </aside>
  {/if}

  {#if store.paletteOpen}
    <SearchPalette onPick={openFromPanel} onClose={() => (store.paletteOpen = false)} />
  {/if}
  {#if store.sight}<SightView onFly={(p) => { if (store.full) store.screen = 'map'; ctl?.flyTo(p.lon, p.lat, 8); }} />{/if}
  {#if store.shortcutsOpen}<ShortcutsDialog />{/if}
  {#if store.ticksOpen}<TicksDialog onClose={() => (store.ticksOpen = false)} />{/if}
  {#if store.ready && !store.settings.onboarded && !store.full}
    <Onboarding />
  {/if}
  <Toasts onUndo={doUndo} />
</div>
