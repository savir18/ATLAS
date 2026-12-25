/**
 * Trip logic: leg distances by great circle, durations from per-mode speeds,
 * trip summaries, and the visits a "Complete trip" would create. Pure.
 */
import { dayCount, parseFuzzy } from './dates';
import { haversineKm } from './geo/distance';

export type LegMode = 'flight' | 'train' | 'road' | 'bus' | 'ferry' | 'trek' | 'other';
export const LEG_MODES: LegMode[] = ['flight', 'train', 'road', 'bus', 'ferry', 'trek', 'other'];
export type TripStatus = 'idea' | 'planned' | 'ongoing' | 'completed';

/** Average door-to-door speeds in km/h, editable in Settings. Flights add 2 h of overhead. */
export const DEFAULT_SPEEDS: Record<LegMode, number> = { flight: 750, train: 80, road: 60, bus: 45, ferry: 30, trek: 3.5, other: 50 };
export const FLIGHT_OVERHEAD_H = 2;

export interface TripRow {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  date_precision: 'day' | 'month' | 'year' | 'unknown';
  status: TripStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface StopRow {
  id: string;
  trip_id: string;
  position: number;
  place_id: string;
  arrive_date: string | null;
  depart_date: string | null;
  notes: string | null;
  links: string | null;
  deleted_at: string | null;
}

export interface LegRow {
  id: string;
  trip_id: string;
  from_stop_id: string;
  to_stop_id: string;
  mode: LegMode;
  notes: string | null;
  deleted_at: string | null;
}

export interface StopPoint {
  stopId: string;
  placeId: string;
  lat: number | null;
  lon: number | null;
  country: string | null;
  region: string | null;
}

export function legDistanceKm(a: StopPoint, b: StopPoint): number | null {
  if (a.lat === null || a.lon === null || b.lat === null || b.lon === null) return null;
  return haversineKm(a.lat, a.lon, b.lat, b.lon);
}

export function legDurationH(km: number, mode: LegMode, speeds: Record<LegMode, number> = DEFAULT_SPEEDS): number {
  const base = km / Math.max(0.1, speeds[mode] ?? DEFAULT_SPEEDS.other);
  return mode === 'flight' ? base + FLIGHT_OVERHEAD_H : base;
}

export function formatDuration(h: number): string {
  if (h < 1) return `${Math.max(1, Math.round(h * 60))} min`;
  if (h < 48) return `${Math.floor(h)} h ${Math.round((h % 1) * 60)} min`.replace(' 0 min', '');
  return `${Math.round(h / 24)} days`;
}

/** Mode for the leg between two consecutive stops (missing legs default by distance). */
export function legModeFor(legs: LegRow[], fromStop: string, toStop: string, km: number | null): LegMode {
  const leg = legs.find((l) => !l.deleted_at && l.from_stop_id === fromStop && l.to_stop_id === toStop);
  if (leg) return leg.mode;
  return km !== null && km > 700 ? 'flight' : 'road';
}

export interface TripSummary {
  stops: number;
  legs: { from: StopPoint; to: StopPoint; km: number | null; hours: number | null; mode: LegMode }[];
  totalKm: number;
  totalHours: number;
  countries: string[];
  regions: string[];
  days: number | null;
}

export function summarize(stops: StopPoint[], legs: LegRow[], trip: Pick<TripRow, 'start_date' | 'end_date' | 'date_precision'>, speeds = DEFAULT_SPEEDS): TripSummary {
  const out: TripSummary['legs'] = [];
  let totalKm = 0;
  let totalHours = 0;
  for (let i = 1; i < stops.length; i++) {
    const km = legDistanceKm(stops[i - 1], stops[i]);
    const mode = legModeFor(legs, stops[i - 1].stopId, stops[i].stopId, km);
    const hours = km === null ? null : legDurationH(km, mode, speeds);
    if (km !== null) totalKm += km;
    if (hours !== null) totalHours += hours;
    out.push({ from: stops[i - 1], to: stops[i], km, hours, mode });
  }
  const countries = [...new Set(stops.map((s) => s.country).filter(Boolean) as string[])];
  const regions = [...new Set(stops.map((s) => s.region).filter(Boolean) as string[])];
  const days = trip.start_date ? dayCount(parseFuzzy(trip.start_date), trip.end_date ? parseFuzzy(trip.end_date) : null) : null;
  return { stops: stops.length, legs: out, totalKm: Math.round(totalKm), totalHours, countries, regions, days };
}

export interface PlannedVisit {
  stopId: string;
  placeId: string;
  start_date: string | null;
  end_date: string | null;
  date_precision: 'day' | 'month' | 'year' | 'unknown';
}

/**
 * Visits that "Complete trip" will create: one per stop, dated from the stop's
 * arrive/depart dates, else the trip's dates, else undated.
 */
export function visitsForCompletion(stops: Pick<StopRow, 'id' | 'place_id' | 'arrive_date' | 'depart_date'>[], trip: Pick<TripRow, 'start_date' | 'end_date' | 'date_precision'>): PlannedVisit[] {
  return stops.map((s) => {
    if (s.arrive_date) {
      const a = parseFuzzy(s.arrive_date);
      const d = s.depart_date ? parseFuzzy(s.depart_date) : null;
      return { stopId: s.id, placeId: s.place_id, start_date: a.iso, end_date: d?.iso && d.iso !== a.iso ? d.iso : null, date_precision: a.precision };
    }
    if (trip.start_date && trip.date_precision !== 'unknown') {
      return { stopId: s.id, placeId: s.place_id, start_date: trip.start_date, end_date: trip.end_date, date_precision: trip.date_precision };
    }
    return { stopId: s.id, placeId: s.place_id, start_date: null, end_date: null, date_precision: 'unknown' };
  });
}

/** Places that count as "planned": stops of trips that are planned or ongoing. */
export function plannedPlaceIds(trips: TripRow[], stops: StopRow[]): Set<string> {
  const active = new Set(trips.filter((t) => !t.deleted_at && (t.status === 'planned' || t.status === 'ongoing')).map((t) => t.id));
  return new Set(stops.filter((s) => !s.deleted_at && active.has(s.trip_id)).map((s) => s.place_id));
}

/**
 * A shorter way round the same stops, or null when there is none worth mentioning. The first stop stays
 * first, and a trip that ends where it began still does. Straight lines, so it is a hint, not a timetable.
 */
export function shorterOrder(stops: { lat: number; lon: number }[]): { order: number[]; savedKm: number } | null {
  const n = stops.length;
  if (n < 3 || n > 60) return null;
  const km = stops.map((a) => stops.map((b) => haversineKm(a.lat, a.lon, b.lat, b.lon)));
  const end = km[0][n - 1] < 1 ? n - 1 : n; // positions from here on stay where they are
  const length = (o: number[]) => o.slice(1).reduce((s, j, i) => s + km[o[i]][j], 0);

  const improve = (start: number[]): number[] => {
    let o = start;
    let best = length(o);
    for (let better = true; better; ) {
      better = false;
      const attempt = (next: number[]) => {
        const l = length(next);
        if (l < best - 1e-6) {
          o = next;
          best = l;
          better = true;
        }
      };
      for (let i = 1; i < end - 1; i++) for (let j = i + 1; j < end; j++) attempt([...o.slice(0, i), ...o.slice(i, j + 1).reverse(), ...o.slice(j + 1)]);
      for (let i = 1; i < end; i++)
        for (let j = 1; j < end; j++) {
          if (i === j) continue;
          const next = o.filter((_, k) => k !== i);
          next.splice(j, 0, o[i]);
          attempt(next);
        }
    }
    return o;
  };

  const asIs = stops.map((_, i) => i);
  const greedy = [0];
  const left = new Set(asIs.slice(1, end));
  while (left.size) {
    const at = greedy[greedy.length - 1];
    const next = [...left].reduce((a, b) => (km[at][b] < km[at][a] ? b : a));
    greedy.push(next);
    left.delete(next);
  }
  if (end < n) greedy.push(n - 1);

  const [a, b] = [improve(asIs), improve(greedy)];
  const order = length(b) < length(a) - 1e-6 ? b : a;
  const now = length(asIs);
  const savedKm = now - length(order);
  return savedKm > 50 && savedKm > now * 0.05 ? { order, savedKm } : null;
}

/** The smallest [west, south, east, north] around some points. West is greater than east when it crosses the date line. */
export function tripBox(points: readonly { lat: number; lon: number }[]): [number, number, number, number] | null {
  if (!points.length) return null;
  const lats = points.map((p) => p.lat);
  const lons = points.map((p) => p.lon).sort((a, b) => a - b);
  // The widest stretch without a point is what the box leaves out; at first, the one over the date line.
  let gap = lons[0] + 360 - lons[lons.length - 1];
  let [west, east] = [lons[0], lons[lons.length - 1]];
  for (let i = 1; i < lons.length; i++)
    if (lons[i] - lons[i - 1] > gap) {
      gap = lons[i] - lons[i - 1];
      [west, east] = [lons[i], lons[i - 1]];
    }
  return [west, Math.min(...lats), east, Math.max(...lats)];
}
