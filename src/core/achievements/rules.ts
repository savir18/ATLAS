/**
 * Achievement rules: each a pure function from a data snapshot to progress,
 * target and, when met, the date of the qualifying event. Adding an
 * achievement is a line in definitions.json (and a rule here if it needs a new key).
 */
import { dayCount, fuzzy, parseFuzzy, sortKey } from '../dates';
import type { StatusResult } from '../status';
import { INHABITED_CONTINENTS } from '../stats';
import type { CountryRef, PlaceRow, VisitRow } from '../types';

export interface Definition {
  id: string;
  name: string;
  description: string;
  tier: 'bronze' | 'silver' | 'gold';
  rule: string;
  params: Record<string, number | string>;
  icon: string;
}

export interface Snapshot {
  places: PlaceRow[];
  visits: VisitRow[];
  status: StatusResult;
  countries: Map<string, CountryRef>;
  trips: { id: string; status: string; start_date: string | null; end_date: string | null; date_precision: string; deleted_at: string | null }[];
  treks: { id: string; distance_km: number | null; ascent_m: number | null; max_elev_m: number | null; start_date: string | null; deleted_at: string | null; track?: [number, number][] }[];
  ascents: { peak_id: string; date: string | null; deleted_at: string | null }[];
  peakElevation: Map<string, number | null>;
  lists: Map<string, string[]>; // list id -> peak ids
  distanceKm: number | null;
  today: string;
}

export interface Result {
  met: boolean;
  progress: number;
  target: number;
  date: string | null; // ISO day of the qualifying event
  approximate: boolean;
}

interface Event {
  date: string | null;
  precision: string;
}

/** The date of the k-th event (1-based) in time order; undated events sort last. */
function nth(events: Event[], k: number): { date: string | null; approximate: boolean } {
  const keyed = events.map((e) => ({ e, key: sortKey({ iso: e.date, precision: e.precision as 'day' }) }));
  const e = keyed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))[k - 1]?.e;
  if (!e || !e.date) return { date: null, approximate: true };
  return { date: e.date, approximate: e.precision !== 'day' && e.precision !== 'month' };
}

function result(progress: number, target: number, ev?: { date: string | null; approximate: boolean }): Result {
  const met = progress >= target;
  return { met, progress: Math.min(progress, target), target, date: met ? (ev?.date ?? null) : null, approximate: met ? (ev ? ev.approximate || !ev.date : true) : false };
}

interface LiveVisit { v: VisitRow; p: PlaceRow; iso: string | null }
const prepared = new WeakMap<Snapshot, LiveVisit[]>();
/** Visits that count, with their place and normalised date. All badges share one list per snapshot. */
function liveVisits(s: Snapshot): LiveVisit[] {
  let list = prepared.get(s);
  if (!list) {
    const placeOk = new Map(s.places.filter((p) => !p.deleted_at).map((p) => [p.id, p]));
    list = [];
    for (const v of s.visits) {
      const p = v.deleted_at ? undefined : placeOk.get(v.place_id);
      if (p) list.push({ v, p, iso: fuzzy(v.start_date, v.date_precision).iso });
    }
    prepared.set(s, list);
  }
  return list;
}

/** First visit per key (country, continent...) in time order. */
function firsts(s: Snapshot, key: (p: PlaceRow) => string | null): Event[] {
  const best = new Map<string, Event>();
  for (const { v, p, iso } of liveVisits(s)) {
    const k = key(p);
    if (!k) continue;
    const cur = best.get(k);
    // Undated visits come last.
    if (!cur || (iso !== null && (cur.date === null || iso < cur.date))) best.set(k, { date: iso, precision: v.date_precision });
  }
  return [...best.values()];
}

const RULES: Record<string, (s: Snapshot, p: Record<string, number | string>) => Result> = {
  places_count: (s, p) => {
    const live = s.places.filter((x) => !x.deleted_at);
    return result(live.length, +p.n, nth(live.map((x) => ({ date: x.created_at.slice(0, 10), precision: 'day' })), +p.n));
  },
  visits_count: (s, p) => {
    const vs = liveVisits(s);
    return result(vs.length, +p.n, nth(vs.map(({ v, iso }) => ({ date: iso, precision: v.date_precision })), +p.n));
  },
  wishlist_count: (s, p) => {
    const w = s.places.filter((x) => !x.deleted_at && x.wishlist_added_at);
    return result(w.length, +p.n, nth(w.map((x) => ({ date: x.wishlist_added_at!.slice(0, 10), precision: 'day' })), +p.n));
  },
  trips_planned: (s, p) => {
    const t = s.trips.filter((x) => !x.deleted_at && x.status !== 'idea');
    return result(t.length, +p.n, { date: s.today, approximate: true });
  },
  trips_completed: (s, p) => {
    const t = s.trips.filter((x) => !x.deleted_at && x.status === 'completed');
    return result(t.length, +p.n, nth(t.map((x) => ({ date: x.end_date ?? x.start_date, precision: x.date_precision })), +p.n));
  },
  countries_visited: (s, p) => {
    let n = 0;
    for (const st of s.status.countries.values()) if (st.status === 'visited' || st.status === 'partial') n++;
    return result(n, +p.n, nth(firsts(s, (x) => x.country_iso2), +p.n));
  },
  continents: (s, p) => {
    const covered = new Set<string>();
    for (const [iso, st] of s.status.countries) {
      const c = s.countries.get(iso)?.continent;
      if ((st.status === 'visited' || st.status === 'partial') && c && INHABITED_CONTINENTS.includes(c)) covered.add(c);
    }
    return result(covered.size, +p.n, nth(firsts(s, (x) => { const c = s.countries.get(x.country_iso2 ?? '')?.continent; return c && INHABITED_CONTINENTS.includes(c) ? c : null; }), +p.n));
  },
  countries_complete: (s, p) => {
    let n = 0;
    for (const st of s.status.countries.values()) if (st.regionsTotal > 0 && st.regionsVisited >= st.regionsTotal) n++;
    return result(n, +p.n);
  },
  treks_count: (s, p) => {
    const t = s.treks.filter((x) => !x.deleted_at);
    return result(t.length, +p.n, nth(t.map((x) => ({ date: x.start_date, precision: 'day' })), +p.n));
  },
  trek_km: (s, p) => {
    const t = s.treks.filter((x) => !x.deleted_at).sort((a, b) => (a.start_date ?? '9').localeCompare(b.start_date ?? '9'));
    let km = 0;
    let date: string | null = null;
    for (const x of t) {
      km += x.distance_km ?? 0;
      if (km >= +p.km && !date) date = x.start_date;
    }
    return result(Math.round(km), +p.km, { date, approximate: !date });
  },
  trek_ascent: (s, p) => {
    const t = s.treks.filter((x) => !x.deleted_at).sort((a, b) => (a.start_date ?? '9').localeCompare(b.start_date ?? '9'));
    let m = 0;
    let date: string | null = null;
    for (const x of t) {
      m += x.ascent_m ?? 0;
      if (m >= +p.m && !date) date = x.start_date;
    }
    return result(Math.round(m), +p.m, { date, approximate: !date });
  },
  altitude_reached: (s, p) => {
    const events: { ele: number; date: string | null }[] = [];
    for (const t of s.treks) if (!t.deleted_at && t.max_elev_m !== null) events.push({ ele: t.max_elev_m, date: t.start_date });
    for (const a of s.ascents) if (!a.deleted_at) events.push({ ele: s.peakElevation.get(a.peak_id) ?? 0, date: a.date });
    const max = Math.max(0, ...events.map((e) => e.ele));
    const first = events.filter((e) => e.ele >= +p.m).sort((a, b) => (a.date ?? '9').localeCompare(b.date ?? '9'))[0];
    return result(Math.round(max), +p.m, { date: first?.date ?? null, approximate: !first?.date });
  },
  peaks_bagged: (s, p) => {
    const a = s.ascents.filter((x) => !x.deleted_at);
    const ids = new Set(a.map((x) => x.peak_id));
    return result(ids.size, +p.n, nth(a.map((x) => ({ date: x.date, precision: 'day' })), +p.n));
  },
  list_finished: (s, p) => {
    const bagged = new Map<string, string | null>();
    for (const a of s.ascents) if (!a.deleted_at && (!bagged.has(a.peak_id) || (a.date ?? '9') < (bagged.get(a.peak_id) ?? '9'))) bagged.set(a.peak_id, a.date);
    const wanted = String(p.list) === '*' ? [...s.lists.keys()] : String(p.list).split('|');
    let best = { done: 0, total: 1, date: null as string | null };
    for (const id of wanted) {
      const peaks = s.lists.get(id);
      if (!peaks?.length) continue;
      const done = peaks.filter((x) => bagged.has(x)).length;
      const last = done === peaks.length ? peaks.map((x) => bagged.get(x) ?? '').sort().at(-1) || null : null;
      if (done / peaks.length > best.done / best.total || (done === peaks.length && best.done < best.total)) best = { done, total: peaks.length, date: last };
    }
    return result(best.done, best.total, { date: best.date, approximate: !best.date });
  },
  crossed_latitude: (s, p) => {
    const deg = +p.deg;
    let north: string | null = null;
    let south: string | null = null;
    for (const { p: pl, iso } of liveVisits(s)) {
      if (pl.lat === null) continue;
      const d = iso ?? '9999';
      if (pl.lat > deg && (north === null || d < north)) north = d;
      if (pl.lat < deg && (south === null || d < south)) south = d;
    }
    let crossed = north !== null && south !== null;
    let date = crossed ? [north!, south!].sort()[1] : null;
    for (const t of s.treks) {
      if (t.deleted_at || !t.track) continue;
      if (t.track.some(([, lat]) => lat > deg) && t.track.some(([, lat]) => lat < deg)) {
        crossed = true;
        date = date && t.start_date && t.start_date > date ? date : (t.start_date ?? date);
      }
    }
    return result(crossed ? 1 : 0, 1, { date: date === '9999' ? null : date, approximate: !date || date === '9999' });
  },
  same_place: (s, p) => {
    const count = new Map<string, Event[]>();
    for (const { v, iso } of liveVisits(s)) {
      if (!count.has(v.place_id)) count.set(v.place_id, []);
      count.get(v.place_id)!.push({ date: iso, precision: v.date_precision });
    }
    let best: Event[] = [];
    for (const evs of count.values()) if (evs.length > best.length) best = evs;
    return result(best.length, +p.n, nth(best, +p.n));
  },
  distance_km: (s, p) => result(Math.round(s.distanceKm ?? 0), +p.km, { date: s.today, approximate: true }),
  continents_in_year: (s, p) => {
    const byYear = new Map<number, Set<string>>();
    for (const { p: pl, iso } of liveVisits(s)) {
      const c = s.countries.get(pl.country_iso2 ?? '')?.continent;
      if (!iso || !c || !INHABITED_CONTINENTS.includes(c)) continue;
      const y = Number(iso.slice(0, 4));
      if (!byYear.has(y)) byYear.set(y, new Set());
      byYear.get(y)!.add(c);
    }
    let best = 0;
    let year: number | null = null;
    for (const [y, set] of byYear) if (set.size > best || (set.size === best && year !== null && y < year)) [best, year] = [set.size, y];
    return result(best, +p.n, { date: best >= +p.n && year ? `${year}-12-31` : null, approximate: true });
  },
  long_trip: (s, p) => {
    let best = 0;
    let date: string | null = null;
    const spans = [
      ...s.trips.filter((t) => !t.deleted_at && t.status === 'completed').map((t) => ({ a: t.start_date, b: t.end_date })),
      ...liveVisits(s).filter(({ v }) => v.date_precision === 'day').map(({ v }) => ({ a: v.start_date, b: v.end_date })),
    ];
    for (const sp of spans) {
      if (!sp.a) continue;
      const n = dayCount(parseFuzzy(sp.a), sp.b ? parseFuzzy(sp.b) : null) ?? 0;
      if (n > best) [best, date] = [n, sp.b ?? sp.a];
    }
    return result(best, +p.days, { date, approximate: false });
  },
  short_trip: (s, p) => {
    const ok = s.trips
      .filter((t) => !t.deleted_at && t.status === 'completed' && t.start_date && t.end_date)
      .map((t) => ({ n: dayCount(parseFuzzy(t.start_date!), parseFuzzy(t.end_date!)) ?? 0, d: t.end_date }))
      .filter((x) => x.n >= +p.min && x.n <= +p.max)
      .sort((a, b) => (a.d ?? '').localeCompare(b.d ?? ''));
    return result(ok.length ? 1 : 0, 1, { date: ok[0]?.d ?? null, approximate: false });
  },
  wishlist_converted: (s, p) => {
    const byPlace = new Map<string, string[]>();
    for (const { v, iso } of liveVisits(s)) {
      if (!iso) continue;
      const l = byPlace.get(v.place_id);
      if (l) l.push(iso);
      else byPlace.set(v.place_id, [iso]);
    }
    const evs: Event[] = [];
    for (const pl of s.places) {
      if (pl.deleted_at || !pl.wishlist_added_at || s.status.places.get(pl.id) !== 'visited') continue;
      const added = pl.wishlist_added_at.slice(0, 10);
      const after = (byPlace.get(pl.id) ?? []).filter((d) => d >= added).sort();
      evs.push({ date: after[0] ?? pl.updated_at.slice(0, 10), precision: 'day' });
    }
    return result(evs.length, +p.n, nth(evs, +p.n));
  },
};

export function evaluate(def: Definition, s: Snapshot): Result {
  const rule = RULES[def.rule];
  if (!rule) throw new Error(`unknown rule ${def.rule}`);
  return rule(s, def.params);
}

export function ruleKeys(): string[] {
  return Object.keys(RULES);
}
