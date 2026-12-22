/**
 * App state. User rows are loaded whole (thousands of rows is small) and
 * reloaded on each change event; derived status and stats recompute from them.
 */
import { computeStats, type Denominator, type Stats } from '../core/stats';
import { computeStatus, type StatusResult } from '../core/status';
import type { OverrideRow, PlaceRow, VisitRow } from '../core/types';
import { onChange, type Table } from './events';
import * as repo from './repo';
import { bridge } from './bridge';

export type Theme = 'system' | 'light' | 'dark';
export type Units = 'metric' | 'imperial';
export type MapMode = 'explore' | 'status';
export type Screen = 'map' | 'places' | 'stats' | 'countries' | 'settings' | 'about' | 'trash';

export interface Filters {
  visited: boolean;
  wishlist: boolean;
  other: boolean;
  yearFrom: number | null;
  yearTo: number | null;
  companion: string | null;
}

export interface Settings {
  theme: Theme;
  denominator: Denominator;
  units: Units;
  mode: MapMode;
  home: { lat: number; lon: number; name: string } | null;
  filters: Filters;
  onboarded: boolean;
  camera: { center: [number, number]; zoom: number } | null;
  shadeRegions: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  denominator: 'un193',
  units: 'metric',
  mode: 'explore',
  home: null,
  filters: { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null },
  onboarded: false,
  camera: null,
  shadeRegions: true,
};

export type Selection =
  | { kind: 'place'; id: string }
  | { kind: 'country'; iso2: string }
  | { kind: 'region'; code: string; lat: number; lon: number }
  | { kind: 'draft'; lat: number; lon: number; name: string; iso2: string | null; admin1: string | null; cityId: number | null; snappedKm: number | null; moveId?: string };

export interface Toast {
  id: number;
  text: string;
  undo?: boolean;
  kind?: 'info' | 'error';
}

class AppStore {
  ready = $state(false);
  error = $state<string | null>(null);
  ref = $state.raw<repo.RefData>({ countries: [], admin1: [], countryFids: new Map(), fidToIso2: new Map(), meta: {} });
  places = $state.raw<PlaceRow[]>([]);
  visits = $state.raw<VisitRow[]>([]);
  overrides = $state.raw<OverrideRow[]>([]);
  settings = $state<Settings>(structuredClone(DEFAULT_SETTINGS));
  info = $state.raw<Record<string, unknown>>({});

  screen = $state<Screen>('map');
  selection = $state<Selection | null>(null);
  paletteOpen = $state(false);
  movingPlaceId = $state<string | null>(null);
  toasts = $state<Toast[]>([]);
  version = $state(0);

  status: StatusResult = $derived(
    computeStatus({ places: this.places, visits: this.visits, overrides: this.overrides, admin1: this.ref.admin1, countries: this.ref.countries }),
  );

  stats: Stats = $derived(
    computeStats({
      status: this.status, countries: this.ref.countries, admin1: this.ref.admin1, places: this.places, visits: this.visits,
      denominator: this.settings.denominator, home: this.settings.home,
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
      const s = await repo.loadSettings();
      this.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(s as Partial<Settings>), filters: { ...DEFAULT_SETTINGS.filters, ...((s.filters as Partial<Filters>) ?? {}) } };
      await this.reload(new Set<Table>(['places', 'visits', 'region_overrides']));
      onChange((t) => void this.reload(t));
      this.ready = true;
    } catch (e) {
      this.error = String(e);
      console.error(e);
    }
  }

  async reload(tables: Set<Table>): Promise<void> {
    const jobs: Promise<void>[] = [];
    if (tables.has('places')) jobs.push(repo.loadPlaces().then((r) => void (this.places = r)));
    if (tables.has('visits')) jobs.push(repo.loadVisits().then((r) => void (this.visits = r)));
    if (tables.has('region_overrides')) jobs.push(repo.loadOverrides().then((r) => void (this.overrides = r)));
    await Promise.all(jobs);
    this.version++;
  }

  async setSetting<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    this.settings[key] = value;
    await repo.saveSetting(key, $state.snapshot(value));
  }

  toast(text: string, opts: { undo?: boolean; kind?: 'info' | 'error' } = {}): void {
    const id = ++this.toastSeq;
    this.toasts = [...this.toasts, { id, text, ...opts }];
    setTimeout(() => this.dismiss(id), opts.undo ? 7000 : 3500);
  }

  dismiss(id: number): void {
    this.toasts = this.toasts.filter((t) => t.id !== id);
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
