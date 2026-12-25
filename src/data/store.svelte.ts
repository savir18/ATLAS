/**
 * App state. User rows are loaded whole (thousands of rows is small) and
 * reloaded on each change event; derived status and stats recompute from them.
 */
import { haversineKm } from '../core/geo/distance';
import { computeStats, type Denominator, type Stats } from '../core/stats';
import { computeStatus, type StatusResult } from '../core/status';
import { DEFAULT_SPEEDS, plannedPlaceIds, type LegMode, type LegRow, type StopRow, type TripRow } from '../core/trips';
import * as tripsRepo from './tripsRepo';
import * as treksRepo from './treksRepo';
import * as peaksRepo from './peaksRepo';
import * as achievementsRepo from './achievementsRepo';
import * as planRepo from './planRepo';
import * as gamesRepo from './gamesRepo';
import * as districtRepo from './districtRepo';
import { tallyDistricts, type DistrictRef } from '../core/districts';
import type { GoalRow } from '../core/insights';
import { t, tn } from '../i18n';
import { DEFINITIONS, evaluate, type Result } from '../core/achievements';
import type { AscentRow, PeakRow } from '../core/peaks';
import type { OverrideRow, PlaceRow, VisitRow } from '../core/types';
import { onChange, type Table } from './events';
import * as repo from './repo';
import { bridge } from './bridge';

export type Theme = 'system' | 'light' | 'dark' | 'vintage' | 'minimal' | 'high-contrast';
export type Units = 'metric' | 'imperial';
export type MapMode = 'explore' | 'status' | 'scratch' | 'heatmap';
export type Screen = 'map' | 'places' | 'trips' | 'treks' | 'peaks' | 'timeline' | 'stats' | 'countries' | 'achievements' | 'insights' | 'studio' | 'games' | 'hologram' | 'settings' | 'about' | 'trash';

export interface Filters {
  visited: boolean;
  wishlist: boolean;
  other: boolean;
  yearFrom: number | null;
  yearTo: number | null;
  companion: string | null;
}

export interface Settings {
  font: string;
  theme: Theme;
  denominator: Denominator;
  units: Units;
  mode: MapMode;
  home: { lat: number; lon: number; name: string } | null;
  filters: Filters;
  onboarded: boolean;
  camera: { center: [number, number]; zoom: number } | null;
  shadeRegions: boolean;
  districts: boolean;
  speeds: Record<LegMode, number>;
  globe: boolean;
  spin: boolean;
  cbSafe: boolean;
  heatBy: 'visits' | 'days';
  uiScale: number;
  backup: { auto: boolean; everyDays: number; keep: number; dir: string | null; pass: string };
}

export const DEFAULT_SETTINGS: Settings = {
  font: 'mix',
  theme: 'system',
  denominator: 'un193',
  units: 'metric',
  mode: 'explore',
  home: null,
  filters: { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null },
  onboarded: false,
  camera: null,
  shadeRegions: true,
  districts: false,
  speeds: { ...DEFAULT_SPEEDS },
  globe: false,
  spin: true,
  cbSafe: false,
  heatBy: 'visits',
  uiScale: 1,
  backup: { auto: true, everyDays: 7, keep: 10, dir: null, pass: '' },
};

export type Selection =
  | { kind: 'place'; id: string }
  | { kind: 'country'; iso2: string }
  | { kind: 'region'; code: string; lat: number; lon: number; district?: { code: string; name: string; fid: number } }
  | { kind: 'draft'; lat: number; lon: number; name: string; iso2: string | null; admin1: string | null; cityId: number | null; snappedKm: number | null; moveId?: string };

export interface Toast {
  id: number;
  text: string;
  undo?: boolean;
  kind?: 'info' | 'error';
  icon?: string;
  action?: { label: string; run: () => void };
}

class AppStore {
  ready = $state(false);
  error = $state<string | null>(null);
  ref = $state.raw<repo.RefData>({ countries: [], admin1: [], countryFids: new Map(), fidToIso2: new Map(), meta: {} });
  places = $state.raw<PlaceRow[]>([]);
  visits = $state.raw<VisitRow[]>([]);
  overrides = $state.raw<OverrideRow[]>([]);
  trips = $state.raw<TripRow[]>([]);
  stops = $state.raw<StopRow[]>([]);
  legs = $state.raw<LegRow[]>([]);
  focusTripId = $state<string | null>(null);
  treks = $state.raw<treksRepo.TrekRow[]>([]);
  trekStops = $state.raw<treksRepo.TrekStopRow[]>([]);
  focusTrekId = $state<string | null>(null);
  trekHover = $state<{ lat: number; lon: number } | null>(null);
  peakCheck = $state.raw<{ trekId: string; track: import('../core/gpx/gpx').ProcessedTrack } | null>(null);
  liveTreks = $derived(this.treks.filter((t) => !t.deleted_at));
  ascents = $state.raw<AscentRow[]>([]);
  ascentPeaks = $state.raw<Map<string, PeakRow>>(new Map());
  peakOverlay = $state.raw<{ peaks: PeakRow[]; listName: string } | null>(null);
  photos = $state.raw<planRepo.PhotoRow[]>([]);
  goals = $state.raw<GoalRow[]>([]);
  gameResults = $state.raw<import('./gamesRepo').GameResultRow[]>([]);
  /** What a second map needs to draw the same tiles as the main one. */
  mapEnv = $state.raw<{ base: string; basemap: { maxzoom: number } | null; transformRequest?: import('maplibre-gl').RequestTransformFunction } | null>(null);
  photosByPlace = $derived.by(() => {
    const m = new Map<string, planRepo.PhotoRow[]>();
    for (const p of this.photos) m.set(p.place_id, [...(m.get(p.place_id) ?? []), p]);
    return m;
  });
  districtTotals = $state.raw<districtRepo.DistrictTotals | null>(null);
  districtOf = $state.raw<Map<string, DistrictRef>>(new Map());
  unlocked = $state.raw<achievementsRepo.Unlocked[]>([]);
  listMembership = $state.raw<Map<string, string[]>>(new Map());
  trekTracks = $derived(
    new Map(
      this.treks.map((t) => {
        if (!t.track_geojson) return [t.id, undefined] as const;
        const g = JSON.parse(t.track_geojson) as { coordinates: [number, number][][] };
        const all = g.coordinates.flat();
        const step = Math.max(1, Math.floor(all.length / 200));
        return [t.id, all.filter((_, i) => i % step === 0).map(([lon, lat]) => [lon, lat] as [number, number])] as const;
      }),
    ),
  );
  achievementResults = $derived.by(() => {
    const snap = {
      places: this.places, visits: this.visits, status: this.status, countries: this.countryByIso as Map<string, import('../core/types').CountryRef>,
      trips: this.trips, treks: this.treks.map((t) => ({ ...t, track: this.trekTracks.get(t.id) })), ascents: this.ascents,
      peakElevation: new Map([...this.ascentPeaks].map(([k, v]) => [k, v.elevation_m])), lists: this.listMembership,
      distanceKm: this.stats.distance.km, today: new Date().toISOString().slice(0, 10),
    };
    const out = new Map<string, Result>();
    for (const d of DEFINITIONS) out.set(d.id, evaluate(d, snap));
    return out;
  });
  replay = $state({ active: false, playing: false, t: 0, speed: 90, autoplay: false });
  recording = $state(false);
  stopRecording: (() => void) | null = null;
  poster = $state(false);
  terrain = $state({ on: false, exaggeration: 1.5, hillshade: true, contours: false });
  packs = $state.raw<{ name: string; bundled: boolean; size: number; header: { min_zoom: number; max_zoom: number; bounds: [number, number, number, number] } }[]>([]);
  settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));
  info = $state.raw<Record<string, unknown>>({});

  screen = $state<Screen>('map');
  /** Games and the hologram take the whole window; the map behind them rests. */
  full = $derived(this.screen === 'games' || this.screen === 'hologram');
  selection = $state<Selection | null>(null);
  paletteOpen = $state(false);
  /** Text size setting times the enlargement for very large screens. */
  screenScale = $state(1);
  /** Photo opened large, with the ones to page through. */
  sight = $state.raw<{ list: gamesRepo.GamePhoto[]; at: number } | null>(null);
  /** A game is on: single-key shortcuts belong to it. */
  playing = $state(false);
  shortcutsOpen = $state(false);
  movingPlaceId = $state<string | null>(null);
  toasts = $state<Toast[]>([]);
  /** The flag-tapping dialog, opened from Countries. */
  ticksOpen = $state(false);
  /** A country the hologram should fly to when it opens. */
  holoCountry: string | null = null;
  version = $state(0);

  planned = $derived(plannedPlaceIds(this.trips, this.stops));
  liveTrips = $derived(this.trips.filter((t) => !t.deleted_at));
  stopsByTrip = $derived.by(() => {
    const m = new Map<string, StopRow[]>();
    for (const st of this.stops) {
      if (!m.has(st.trip_id)) m.set(st.trip_id, []);
      m.get(st.trip_id)!.push(st);
    }
    for (const list of m.values()) list.sort((a, b) => a.position - b.position);
    return m;
  });

  completedTrips = $derived.by(() =>
    this.trips
      .filter((t) => !t.deleted_at && t.status === 'completed')
      .map((t) => {
        const pts = (this.stopsByTrip.get(t.id) ?? [])
          .map((st) => this.places.find((p) => p.id === st.place_id))
          .filter((p) => p && p.lat !== null && p.lon !== null)
          .map((p) => ({ lat: p!.lat!, lon: p!.lon! }));
        let km = 0;
        for (let i = 1; i < pts.length; i++) km += haversineKm(pts[i - 1].lat, pts[i - 1].lon, pts[i].lat, pts[i].lon);
        return { id: t.id, km, first: pts[0] ?? null, last: pts[pts.length - 1] ?? null };
      }),
  );

  status: StatusResult = $derived(
    computeStatus({
      places: this.places, visits: this.visits, overrides: this.overrides, admin1: this.ref.admin1, countries: this.ref.countries,
      plannedPlaceIds: this.planned,
    }),
  );

  districts = $derived(tallyDistricts(this.districtOf, this.status.places));

  stats: Stats = $derived(
    computeStats({
      status: this.status, countries: this.ref.countries, admin1: this.ref.admin1, places: this.places, visits: this.visits,
      denominator: this.settings.denominator, home: this.settings.home, trips: this.completedTrips,
    }),
  );

  livePlaces = $derived(this.places.filter((p) => !p.deleted_at));
  countryByIso = $derived(new Map(this.ref.countries.map((c) => [c.iso2, c])));
  regionByCode = $derived(new Map(this.ref.admin1.map((r) => [r.code, r])));
  placeById = $derived(new Map(this.places.map((p) => [p.id, p])));
  visitsByPlace = $derived.by(() => {
    const m = new Map<string, VisitRow[]>();
    for (const v of this.visits) {
      if (v.deleted_at) continue;
      if (!m.has(v.place_id)) m.set(v.place_id, []);
      m.get(v.place_id)!.push(v);
    }
    return m;
  });

  private toastSeq = 0;

  async init(): Promise<void> {
    try {
      this.info = await bridge.appInfo();
      this.ref = await repo.loadRef();
      if ((this.info as { demo?: boolean }).demo) await repo.seedDemo(this.locatedWith());
      const s = await repo.loadSettings();
      this.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(s as Partial<Settings>), filters: { ...DEFAULT_SETTINGS.filters, ...((s.filters as Partial<Filters>) ?? {}) }, backup: { ...DEFAULT_SETTINGS.backup, ...((s.backup as Partial<Settings['backup']>) ?? {}) }, speeds: { ...DEFAULT_SPEEDS, ...((s.speeds as Partial<Record<LegMode, number>>) ?? {}) } };
      await this.reload(new Set<Table>(['places', 'visits', 'region_overrides', 'trips', 'treks', 'peaks', 'photos', 'goals', 'games']));
      void this.autoBackup();
      this.unlocked = await achievementsRepo.loadUnlocked();
      this.listMembership = await achievementsRepo.loadListMembership();
      this.districtTotals = await districtRepo.loadTotals(this.ref.meta).catch(() => null);
      this.syncDistricts(0);
      onChange((t) => this.queueReload(t));
      this.ready = true;
    } catch (e) {
      this.error = String(e);
      console.error(e);
    }
  }

  private queued = new Set<Table>();
  private draining = false;
  private changes = 0;
  /** Changes that arrive while a reload is running are merged into the next one, so bursts of edits cost two reloads, not hundreds. */
  private queueReload(tables: Set<Table>): void {
    this.changes++;
    for (const x of tables) this.queued.add(x);
    if (this.draining) return;
    this.draining = true;
    void (async () => {
      try {
        while (this.queued.size) {
          // Wait for a short pause in the edits, but never more than half a second.
          for (let waited = 0, n = -1; n !== this.changes && waited < 500; waited += 25) {
            n = this.changes;
            await new Promise((r) => setTimeout(r, 25));
          }
          const next = this.queued;
          this.queued = new Set();
          const t0 = performance.now();
          await this.reload(next);
          // With a very large history a reload is slow, and would hold up the next edit: leave room
          // between reloads in proportion to what they cost. Only while more edits are waiting, so a single one still shows at once.
          const cost = performance.now() - t0;
          if (cost > 150 && this.queued.size && this.visits.length + this.places.length > 3000) await new Promise((r) => setTimeout(r, Math.min(2000, cost * 2)));
        }
      } catch (e) {
        this.toast(String(e), { kind: 'error' });
      } finally {
        this.draining = false;
      }
    })();
  }

  async reload(tables: Set<Table>): Promise<void> {
    const jobs: Promise<void>[] = [];
    if (tables.has('places')) jobs.push(repo.loadPlaces().then((r) => void (this.places = r)));
    if (tables.has('visits')) jobs.push(repo.loadVisits().then((r) => void (this.visits = r)));
    if (tables.has('region_overrides')) jobs.push(repo.loadOverrides().then((r) => void (this.overrides = r)));
    if (tables.has('photos')) jobs.push(planRepo.loadPhotos().then((r) => void (this.photos = r)));
    if (tables.has('games')) jobs.push(gamesRepo.loadResults().then((r) => void (this.gameResults = r)));
    if (tables.has('goals')) jobs.push(planRepo.loadGoals().then((r) => void (this.goals = r)));
    if (tables.has('peaks'))
      jobs.push(
        peaksRepo.loadAscents().then(async (r) => {
          this.ascentPeaks = await peaksRepo.peaksByIds([...new Set(r.map((a) => a.peak_id))]);
          this.ascents = r;
        }),
      );
    if (tables.has('treks'))
      jobs.push(
        treksRepo.loadTreks().then((r) => {
          this.treks = r.treks;
          this.trekStops = r.stops;
        }),
      );
    if (tables.has('trips'))
      jobs.push(
        tripsRepo.loadTrips().then((r) => {
          this.trips = r.trips;
          this.stops = r.stops;
          this.legs = r.legs;
        }),
      );
    await Promise.all(jobs);
    if (tables.has('peaks')) this.listMembership = await achievementsRepo.loadListMembership();
    this.version++;
    if (this.ready && tables.has('places')) this.syncDistricts();
  }

  private districtTimer: ReturnType<typeof setTimeout> | undefined;
  private districtBusy = false;
  private districtAgain = false;
  districtsPending = $state(false);
  /** Looks up the district of each new or moved place once the edits pause; never two runs at a time. */
  syncDistricts(wait = 400): void {
    if (!this.districtTotals) return;
    clearTimeout(this.districtTimer);
    this.districtTimer = setTimeout(() => void this.runDistricts(), wait);
  }
  private async runDistricts(): Promise<void> {
    if (this.districtBusy) {
      this.districtAgain = true;
      return;
    }
    this.districtBusy = true;
    const refresh = async () => void (this.districtOf = await districtRepo.loadPlaceDistricts());
    try {
      if (!this.districtOf.size) await refresh();
      let shown = Date.now();
      const n = await districtRepo.syncCache(this.districtTotals!.dataset, async () => {
        this.districtsPending = true;
        // Showing progress redraws the map, so not after every batch.
        if (Date.now() - shown < 3000) return;
        await refresh();
        shown = Date.now();
      });
      if (n) await refresh();
    } catch (e) {
      console.warn('district lookup failed', e);
    } finally {
      this.districtBusy = false;
      this.districtsPending = false;
      if (this.districtAgain) {
        this.districtAgain = false;
        this.syncDistricts();
      }
    }
  }

  async setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    this.settings[key] = value;
    await repo.saveSetting(key, $state.snapshot(value));
  }

  toast(text: string, opts: Omit<Toast, 'id' | 'text'> = {}): void {
    const id = ++this.toastSeq;
    this.toasts = [...this.toasts, { id, text, ...opts }];
    setTimeout(() => this.dismiss(id), opts.undo || opts.action ? 7000 : 3500);
  }

  dismiss(id: number): void {
    this.toasts = this.toasts.filter((x) => x.id !== id);
  }

  /** Scheduled rolling backup: runs at startup when the last one is older than the interval. */
  async autoBackup(): Promise<void> {
    const b = this.settings.backup;
    if (!b?.auto || !bridge.isTauri) return;
    try {
      const last = await bridge.backupLast(b.dir);
      const lastMs = last ? Date.UTC(+last.slice(0, 4), +last.slice(4, 6) - 1, +last.slice(6, 8), +last.slice(9, 11), +last.slice(11, 13)) : 0;
      if (Date.now() - lastMs >= b.everyDays * 86_400_000) await bridge.backupRolling(b.dir, b.keep, b.pass);
    } catch (e) {
      console.warn('automatic backup failed', e);
    }
  }

  private syncing = false;
  /** Records unlocks and revocations; called (debounced) after data changes. */
  async syncAchievements(): Promise<void> {
    if (this.syncing || !this.ready) return;
    this.syncing = true;
    try {
      const { added } = await achievementsRepo.sync(this.achievementResults, this.unlocked);
      void this.autoBackup();
      this.unlocked = await achievementsRepo.loadUnlocked();
      const names = new Map(DEFINITIONS.map((d) => [d.id, d.name]));
      // The first sync after install would announce everything at once: stay quiet then.
      if (this.version > 1 && added.length)
        this.toast(tn('toast.badge', added.length, { names: added.slice(0, 3).map((id) => names.get(id)).join(', ') }), this.screen === 'achievements' ? { icon: 'trophy' } : { icon: 'trophy', action: { label: t('toast.seeBadges'), run: () => void (this.screen = 'achievements') } });
    } finally {
      this.syncing = false;
    }
  }

  get demo(): boolean {
    return !!(this.info as { demo?: boolean }).demo;
  }

  async setDemo(on: boolean): Promise<void> {
    if (bridge.isWeb) {
      // The sample trip lives in its own file, chosen by the page address.
      location.search = on ? '?demo' : '';
      return;
    }
    if (!bridge.isTauri) return;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_demo', { on });
  }

  locatedWith(): string {
    return `ne:${this.ref.meta.dataset_version ?? '0'}:${this.ref.meta.worldview ?? 'iso'}`;
  }

  countryName(iso2: string | null | undefined): string {
    return (iso2 && this.countryByIso.get(iso2)?.name) || iso2 || '';
  }

  regionName(code: string | null | undefined): string {
    return (code && this.regionByCode.get(code)?.name) || '';
  }
}

export const store = new AppStore();
