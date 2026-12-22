/** Peak lists and ascents. Pure. */
import { haversineKm } from './geo/distance';

export interface PeakRow {
  id: string;
  name: string;
  lat: number;
  lon: number;
  elevation_m: number | null;
  country_iso2: string | null;
  note?: string | null;
  position?: number;
}

export interface AscentRow {
  id: string;
  peak_id: string;
  date: string | null;
  date_precision: 'day' | 'month' | 'year' | 'unknown';
  trek_id: string | null;
  detected_from_gpx: number;
  notes: string | null;
  deleted_at: string | null;
}

export function baggedSet(ascents: AscentRow[]): Set<string> {
  return new Set(ascents.filter((a) => !a.deleted_at).map((a) => a.peak_id));
}

export function progress(items: PeakRow[], bagged: Set<string>): { done: number; total: number; percent: number } {
  const done = items.filter((p) => bagged.has(p.id)).length;
  return { done, total: items.length, percent: items.length ? Math.round((done / items.length) * 1000) / 10 : 0 };
}

/** Closest unbagged peak in the list to a point. */
export function nextUp<T extends PeakRow>(items: T[], bagged: Set<string>, from: { lat: number; lon: number } | null): (T & { km: number }) | null {
  if (!from) return null;
  let best: (T & { km: number }) | null = null;
  for (const p of items) {
    if (bagged.has(p.id)) continue;
    const km = haversineKm(from.lat, from.lon, p.lat, p.lon);
    if (!best || km < best.km) best = { ...p, km };
  }
  return best;
}

export type PeakSort = 'list' | 'elevation' | 'name' | 'date' | 'country';

export function sortPeaks<T extends PeakRow>(items: T[], by: PeakSort, firstAscent: Map<string, string | null>): T[] {
  const out = [...items];
  out.sort((a, b) => {
    if (by === 'elevation') return (b.elevation_m ?? 0) - (a.elevation_m ?? 0);
    if (by === 'name') return a.name.localeCompare(b.name);
    if (by === 'country') return (a.country_iso2 ?? '').localeCompare(b.country_iso2 ?? '') || a.name.localeCompare(b.name);
    if (by === 'date') return (firstAscent.get(b.id) ?? '').localeCompare(firstAscent.get(a.id) ?? '');
    return (a.position ?? 0) - (b.position ?? 0);
  });
  return out;
}

/** Highest bagged summit and count, for stats. */
export function peakStats(ascents: AscentRow[], peaks: Map<string, PeakRow>): { count: number; highest: PeakRow | null } {
  const ids = baggedSet(ascents);
  let highest: PeakRow | null = null;
  for (const id of ids) {
    const p = peaks.get(id);
    if (p && (!highest || (p.elevation_m ?? 0) > (highest.elevation_m ?? 0))) highest = p;
  }
  return { count: ids.size, highest };
}

/** Parses a user list from CSV (name,lat,lon,elevation_m[,country]) or Atlas list JSON. */
export function parseUserList(text: string, fallbackName: string): { name: string; peaks: { name: string; lat: number; lon: number; elevation_m: number | null; country: string | null }[] } {
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    const j = JSON.parse(trimmed) as { name?: string; peaks?: { name: string; lat: number; lon: number; elevation_m?: number; country?: string }[] };
    if (!Array.isArray(j.peaks)) throw new Error('JSON list needs a "peaks" array');
    return { name: j.name ?? fallbackName, peaks: j.peaks.map((p) => ({ name: String(p.name), lat: Number(p.lat), lon: Number(p.lon), elevation_m: p.elevation_m ?? null, country: p.country ?? null })).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)) };
  }
  const lines = trimmed.split(/\r?\n/).filter(Boolean);
  const head = lines[0].toLowerCase().split(',').map((h) => h.trim());
  const col = (n: string) => head.indexOf(n);
  const hasHeader = col('name') >= 0 && col('lat') >= 0;
  const [ni, la, lo, el, co] = hasHeader ? [col('name'), col('lat'), col('lon'), col('elevation_m') >= 0 ? col('elevation_m') : col('elevation'), col('country')] : [0, 1, 2, 3, 4];
  const peaks = (hasHeader ? lines.slice(1) : lines).map((l) => {
    const c = l.split(',').map((x) => x.trim().replace(/^"|"$/g, ''));
    return { name: c[ni], lat: Number(c[la]), lon: Number(c[lo]), elevation_m: el >= 0 && c[el] ? Number(c[el]) : null, country: co >= 0 ? c[co] || null : null };
  }).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
  if (!peaks.length) throw new Error('no peaks found: expected columns name, lat, lon, elevation_m');
  return { name: fallbackName, peaks };
}
