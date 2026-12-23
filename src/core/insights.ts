/** Looks back and ahead over the travel record: anniversaries, yearly review, goals, companions, gaps, nearby wishes. Pure. */
import { fuzzy, yearOf } from './dates';
import { haversineKm } from './geo/distance';
import { unionDays } from './stats';
import type { StatusResult } from './status';
import type { PlaceRow, VisitRow } from './types';

const epochDay = (iso: string) => Math.round(Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000);

export interface Memory {
  visit: VisitRow;
  place: PlaceRow;
  yearsAgo: number;
}

/** Visits of earlier years whose exact dates include today's day and month. */
export function onThisDay(visits: VisitRow[], places: Map<string, PlaceRow>, today: string): Memory[] {
  const ty = Number(today.slice(0, 4));
  const md = today.slice(5, 10);
  const out: Memory[] = [];
  for (const v of visits) {
    if (v.deleted_at || v.date_precision !== 'day' || !v.start_date) continue;
    const place = places.get(v.place_id);
    if (!place || place.deleted_at) continue;
    const end = v.end_date && v.end_date >= v.start_date ? v.end_date : v.start_date;
    // A stay over New Year touches two calendar years; take the latest match before this year.
    for (let y = Number(end.slice(0, 4)); y >= Number(v.start_date.slice(0, 4)); y--) {
      const d = `${y}-${md}`;
      if (y < ty && d >= v.start_date && d <= end) {
        out.push({ visit: v, place, yearsAgo: ty - y });
        break;
      }
    }
  }
  return out.sort((a, b) => a.yearsAgo - b.yearsAgo);
}

export interface TrekLite {
  start_date: string | null;
  distance_km: number | null;
  ascent_m: number | null;
  deleted_at: string | null;
}
export interface AscentLite {
  peak_id: string;
  date: string | null;
  deleted_at: string | null;
}

export interface YearReview {
  year: number;
  visits: number;
  places: number;
  daysAway: number;
  countries: string[];
  newCountries: string[];
  newRegions: string[];
  newPlaces: string[];
  trekKm: number;
  ascentM: number;
  peaks: number;
  byMonth: number[];
  busiestMonth: number | null;
  companions: { name: string; visits: number }[];
  farthest: { placeId: string; km: number } | null;
  topRated: { visitId: string; placeId: string; rating: number }[];
}

export interface ReviewInput {
  visits: VisitRow[];
  places: Map<string, PlaceRow>;
  treks: TrekLite[];
  ascents: AscentLite[];
  home: { lat: number; lon: number } | null;
}

/** "New" means the first dated visit fell in this year. Something with an undated visit is never called new. */
export function yearReview(year: number, inp: ReviewInput): YearReview {
  const first = { country: new Map<string, number>(), region: new Map<string, number>(), place: new Map<string, number>() };
  const note = (m: Map<string, number>, k: string | null, y: number) => {
    if (k) m.set(k, Math.min(m.get(k) ?? Infinity, y));
  };
  const mine: { v: VisitRow; p: PlaceRow }[] = [];
  for (const v of inp.visits) {
    if (v.deleted_at) continue;
    const p = inp.places.get(v.place_id);
    if (!p || p.deleted_at) continue;
    const y0 = yearOf(fuzzy(v.start_date, v.date_precision));
    const y = y0 ?? -Infinity;
    note(first.country, p.country_iso2, y);
    note(first.region, p.admin1_code, y);
    note(first.place, p.id, y);
    const y1 = y0 !== null && v.end_date && v.end_date > v.start_date! ? Number(v.end_date.slice(0, 4)) : y0;
    if (y0 !== null && y1 !== null && y0 <= year && y1 >= year) mine.push({ v, p });
  }
  const byMonth = Array<number>(12).fill(0);
  const ranges: [number, number][] = [];
  const comp = new Map<string, number>();
  const lo = epochDay(`${year}-01-01`);
  const hi = epochDay(`${year}-12-31`);
  let farthest: YearReview['farthest'] = null;
  for (const { v, p } of mine) {
    if (v.date_precision === 'day') {
      const a = Math.max(lo, epochDay(v.start_date!));
      const b = Math.min(hi, Math.max(a, epochDay(v.end_date ?? v.start_date!)));
      ranges.push([a, b]);
    }
    if ((v.date_precision === 'day' || v.date_precision === 'month') && v.start_date!.startsWith(String(year))) byMonth[Number(v.start_date!.slice(5, 7)) - 1]++;
    for (const c of v.companions ?? []) comp.set(c, (comp.get(c) ?? 0) + 1);
    if (inp.home && p.lat !== null && p.lon !== null) {
      const km = haversineKm(inp.home.lat, inp.home.lon, p.lat, p.lon);
      if (!farthest || km > farthest.km) farthest = { placeId: p.id, km };
    }
  }
  const news = (m: Map<string, number>) => [...m].filter(([, y]) => y === year).map(([k]) => k);
  const inYear = (d: string | null) => d !== null && d.startsWith(String(year));
  const treks = inp.treks.filter((x) => !x.deleted_at && inYear(x.start_date));
  const max = Math.max(...byMonth);
  return {
    year,
    visits: mine.length,
    places: new Set(mine.map((x) => x.p.id)).size,
    daysAway: unionDays(ranges),
    countries: [...new Set(mine.map((x) => x.p.country_iso2).filter(Boolean) as string[])],
    newCountries: news(first.country),
    newRegions: news(first.region),
    newPlaces: news(first.place),
    trekKm: treks.reduce((a, x) => a + (x.distance_km ?? 0), 0),
    ascentM: treks.reduce((a, x) => a + (x.ascent_m ?? 0), 0),
    peaks: new Set(inp.ascents.filter((a) => !a.deleted_at && inYear(a.date)).map((a) => a.peak_id)).size,
    byMonth,
    busiestMonth: max > 0 ? byMonth.indexOf(max) : null,
    companions: [...comp].map(([name, visits]) => ({ name, visits })).sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)),
    farthest,
    topRated: mine.filter((x) => (x.v.rating ?? 0) >= 4).sort((a, b) => b.v.rating! - a.v.rating!).slice(0, 5).map((x) => ({ visitId: x.v.id, placeId: x.p.id, rating: x.v.rating! })),
  };
}

export function yearsWithVisits(visits: VisitRow[]): number[] {
  const ys = new Set<number>();
  for (const v of visits) {
    if (v.deleted_at) continue;
    const y = yearOf(fuzzy(v.start_date, v.date_precision));
    if (y !== null) ys.add(y);
  }
  return [...ys].sort((a, b) => b - a);
}

export const GOAL_METRICS = ['newCountries', 'newRegions', 'newPlaces', 'visits', 'daysAway', 'trekKm', 'ascentM', 'peaks'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];
export interface GoalRow {
  id: string;
  year: number;
  metric: GoalMetric;
  target: number;
}

export function goalValue(r: YearReview, m: GoalMetric): number {
  const v = r[m];
  return Array.isArray(v) ? v.length : v;
}

/** Progress, plus whether the pace so far reaches the target by 31 December. */
export function goalProgress(g: GoalRow, r: YearReview, today: string): { value: number; percent: number; done: boolean; onTrack: boolean } {
  const value = goalValue(r, g.metric);
  const y = Number(today.slice(0, 4));
  const start = epochDay(`${g.year}-01-01`);
  const share = g.year < y ? 1 : g.year > y ? 0 : (epochDay(today) - start + 1) / (epochDay(`${g.year}-12-31`) - start + 1);
  return { value, percent: Math.min(100, (value / g.target) * 100), done: value >= g.target, onTrack: value >= g.target * share };
}

export interface CompanionStat {
  name: string;
  visits: number;
  places: number;
  countries: number;
  days: number;
  first: string | null;
  last: string | null;
}

export function companionStats(visits: VisitRow[], places: Map<string, PlaceRow>): CompanionStat[] {
  const m = new Map<string, { v: VisitRow; p: PlaceRow }[]>();
  for (const v of visits) {
    const p = places.get(v.place_id);
    if (v.deleted_at || !p || p.deleted_at) continue;
    for (const c of v.companions ?? []) {
      if (!m.has(c)) m.set(c, []);
      m.get(c)!.push({ v, p });
    }
  }
  return [...m]
    .map(([name, list]) => {
      const dated = list.map((x) => x.v.start_date).filter(Boolean).sort() as string[];
      return {
        name,
        visits: list.length,
        places: new Set(list.map((x) => x.p.id)).size,
        countries: new Set(list.map((x) => x.p.country_iso2).filter(Boolean)).size,
        days: unionDays(list.filter((x) => x.v.date_precision === 'day' && x.v.start_date).map((x) => [epochDay(x.v.start_date!), Math.max(epochDay(x.v.start_date!), epochDay(x.v.end_date ?? x.v.start_date!))])),
        first: dated[0] ?? null,
        last: dated[dated.length - 1] ?? null,
      };
    })
    .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name));
}

export interface Gap {
  iso2: string;
  remaining: number;
  total: number;
  nearest: { code: string; km: number | null };
}

/** Countries closest to complete, with the unvisited region nearest to somewhere already visited there. */
export function gapFinder(status: StatusResult, admin1: { code: string; iso2: string; lat: number; lon: number }[], places: PlaceRow[], limit = 10): Gap[] {
  const pts = new Map<string, PlaceRow[]>();
  for (const p of places) {
    if (p.deleted_at || !p.country_iso2 || p.lat === null || p.lon === null || status.places.get(p.id) !== 'visited') continue;
    if (!pts.has(p.country_iso2)) pts.set(p.country_iso2, []);
    pts.get(p.country_iso2)!.push(p);
  }
  const out: Gap[] = [];
  const byCountry = new Map<string, typeof admin1>();
  for (const r of admin1) {
    if (!byCountry.has(r.iso2)) byCountry.set(r.iso2, []);
    byCountry.get(r.iso2)!.push(r);
  }
  for (const [iso2, c] of status.countries) {
    if (c.regionsVisited === 0 || c.regionsTotal < 2) continue;
    const missing = (byCountry.get(iso2) ?? []).filter((r) => status.regions.get(r.code)?.status !== 'visited');
    if (!missing.length) continue;
    const from = pts.get(iso2) ?? [];
    let best: Gap['nearest'] = { code: missing[0].code, km: null };
    for (const r of missing)
      for (const p of from) {
        const km = haversineKm(p.lat!, p.lon!, r.lat, r.lon);
        if (best.km === null || km < best.km) best = { code: r.code, km };
      }
    out.push({ iso2, remaining: missing.length, total: c.regionsTotal, nearest: best });
  }
  return out.sort((a, b) => a.remaining - b.remaining || b.total - a.total || a.iso2.localeCompare(b.iso2)).slice(0, limit);
}

/** Unvisited wishlist places within `km` of any point, nearest first. */
export function nearbyWishes(points: { lat: number; lon: number }[], places: PlaceRow[], isVisited: (id: string) => boolean, exclude: Set<string>, km = 150): { place: PlaceRow; km: number }[] {
  const out: { place: PlaceRow; km: number }[] = [];
  for (const p of places) {
    if (p.deleted_at || !p.wishlist || p.lat === null || p.lon === null || exclude.has(p.id) || isVisited(p.id)) continue;
    let best = Infinity;
    for (const q of points) best = Math.min(best, haversineKm(q.lat, q.lon, p.lat, p.lon));
    if (best <= km) out.push({ place: p, km: best });
  }
  return out.sort((a, b) => a.km - b.km);
}

export function parseMonths(s: string | null | undefined): number[] {
  return [...new Set((s ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
}

/** Does a stop fall outside the months the user marked as best? Null when either side is unknown. */
export function outOfSeason(best: string | null | undefined, date: string | null): boolean | null {
  const m = parseMonths(best);
  if (!m.length || !date) return null;
  return !m.includes(Number(date.slice(5, 7)));
}
