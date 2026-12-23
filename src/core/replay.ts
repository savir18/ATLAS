/**
 * Replay: travels in time order. buildTimeline() places every visit on a time
 * axis (fuzzy dates spread evenly inside their month or year); frameAt(t) is a
 * pure, deterministic function so frames can be rendered one by one later.
 */
import { fuzzy, lastDay } from './dates';
import { haversineKm } from './geo/distance';
import type { PlaceRow, VisitRow } from './types';

export interface TimelineEvent {
  t: number; // epoch ms
  visitId: string;
  placeId: string;
  lat: number | null;
  lon: number | null;
  country: string | null;
  region: string | null;
}

export interface Timeline {
  events: TimelineEvent[];
  undated: string[]; // visit ids with unknown dates
  start: number;
  end: number;
  /** Prefix data: index i holds totals after events[0..i]. */
  cumCountries: number[];
  cumRegions: number[];
  cumKm: number[];
  newCountryAt: (string | null)[];
  newRegionAt: (string | null)[];
  newPlaceAt: (string | null)[];
}

const DAY = 86_400_000;
const utc = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

export function buildTimeline(visits: VisitRow[], places: PlaceRow[]): Timeline {
  const byId = new Map(places.filter((p) => !p.deleted_at).map((p) => [p.id, p]));
  const live = visits.filter((v) => !v.deleted_at && byId.has(v.place_id));
  const undated: string[] = [];
  // Group fuzzy visits by their period so several can be spread evenly.
  const groups = new Map<string, VisitRow[]>();
  const placed: { t: number; v: VisitRow }[] = [];
  for (const v of live) {
    const d = fuzzy(v.start_date, v.date_precision);
    if (!d.iso) {
      undated.push(v.id);
      continue;
    }
    if (d.precision === 'day') placed.push({ t: utc(d.iso) + DAY / 2, v });
    else {
      const key = `${d.precision}:${d.iso}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(v);
    }
  }
  for (const [key, list] of groups) {
    const [precision, iso] = key.split(':');
    const a = utc(iso);
    const b = utc(lastDay({ iso, precision: precision as 'month' | 'year' })!) + DAY;
    // Stable order inside the period: by creation then id.
    list.sort((x, y) => x.created_at.localeCompare(y.created_at) || x.id.localeCompare(y.id));
    list.forEach((v, i) => placed.push({ t: a + ((b - a) * (i + 0.5)) / list.length, v }));
  }
  placed.sort((x, y) => x.t - y.t || x.v.id.localeCompare(y.v.id));

  const events: TimelineEvent[] = placed.map(({ t, v }) => {
    const p = byId.get(v.place_id)!;
    return { t, visitId: v.id, placeId: p.id, lat: p.lat, lon: p.lon, country: p.country_iso2, region: p.admin1_code };
  });
  const seenC = new Set<string>();
  const seenR = new Set<string>();
  const seenP = new Set<string>();
  const cumCountries: number[] = [];
  const cumRegions: number[] = [];
  const cumKm: number[] = [];
  const newCountryAt: (string | null)[] = [];
  const newRegionAt: (string | null)[] = [];
  const newPlaceAt: (string | null)[] = [];
  let km = 0;
  let prev: TimelineEvent | null = null;
  for (const e of events) {
    if (prev && prev.lat !== null && prev.lon !== null && e.lat !== null && e.lon !== null) km += haversineKm(prev.lat, prev.lon, e.lat, e.lon);
    if (e.lat !== null) prev = e;
    const nc = e.country && !seenC.has(e.country) ? e.country : null;
    const nr = e.region && !seenR.has(e.region) ? e.region : null;
    const np = !seenP.has(e.placeId) ? e.placeId : null;
    if (nc) seenC.add(nc);
    if (nr) seenR.add(nr);
    if (np) seenP.add(np);
    newCountryAt.push(nc);
    newRegionAt.push(nr);
    newPlaceAt.push(np);
    cumCountries.push(seenC.size);
    cumRegions.push(seenR.size);
    cumKm.push(km);
  }
  return {
    events, undated, cumCountries, cumRegions, cumKm, newCountryAt, newRegionAt, newPlaceAt,
    start: events.length ? events[0].t - 15 * DAY : 0,
    end: events.length ? events[events.length - 1].t + 15 * DAY : 0,
  };
}

/** Number of events with time <= t (binary search). */
export function countAt(tl: Timeline, t: number): number {
  let lo = 0;
  let hi = tl.events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tl.events[mid].t <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export interface Frame {
  t: number;
  shown: number; // events shown
  places: string[];
  countries: string[];
  regions: string[];
  /** Completed arcs are events[i-1] -> events[i] for i in [1, shown). The arc toward the next event is `nextProgress` done. */
  nextProgress: number;
  counters: { countries: number; regions: number; km: number; visits: number };
}

/** Time the travelling arc takes, as a fraction of the gap between events (arrives at the event). */
const TRAVEL_SHARE = 0.35;

export function frameAt(tl: Timeline, t: number): Frame {
  const n = countAt(tl, t);
  const pick = (arr: (string | null)[]) => {
    const out: string[] = [];
    for (let i = 0; i < n; i++) if (arr[i]) out.push(arr[i]!);
    return out;
  };
  let nextProgress = 0;
  if (n > 0 && n < tl.events.length) {
    const a = tl.events[n - 1].t;
    const b = tl.events[n].t;
    const travelStart = b - (b - a) * TRAVEL_SHARE;
    nextProgress = t <= travelStart ? 0 : Math.min(1, (t - travelStart) / (b - travelStart));
  }
  return {
    t, shown: n, places: pick(tl.newPlaceAt), countries: pick(tl.newCountryAt), regions: pick(tl.newRegionAt), nextProgress,
    counters: n ? { countries: tl.cumCountries[n - 1], regions: tl.cumRegions[n - 1], km: Math.round(tl.cumKm[n - 1]), visits: n } : { countries: 0, regions: 0, km: 0, visits: 0 },
  };
}

/** Event times to step through: one per distinct event time. */
export function stepTimes(tl: Timeline): number[] {
  const out: number[] = [];
  for (const e of tl.events) if (out[out.length - 1] !== e.t) out.push(e.t);
  return out;
}

export function yearStart(year: number): number {
  return Date.UTC(year, 0, 1);
}
