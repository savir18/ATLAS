/**
 * CSV import of places and visits: parse, guess the column mapping, preview,
 * and flag duplicates (same name within 2 km of an existing place). Pure.
 *
 * Documented columns (any order, header row required):
 *   name, lat, lon, country (ISO2 or name), date / start_date, end_date,
 *   precision (day|month|year|unknown), rating (1-5), notes, companions (; separated),
 *   wishlist (yes/no), type (town|custom|...)
 */
import { parseFuzzy, type Precision } from './dates';
import { haversineKm } from './geo/distance';
import { normalize } from './search/normalize';

export const FIELDS = ['name', 'lat', 'lon', 'country', 'start_date', 'end_date', 'precision', 'rating', 'notes', 'companions', 'wishlist', 'type'] as const;
export type Field = (typeof FIELDS)[number];
export type Mapping = Partial<Record<Field, number>>;

/** RFC 4180 CSV parser: quotes, escaped quotes, newlines inside quotes, CRLF. Detects ; and tab delimiters. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const ALIASES: Record<Field, string[]> = {
  name: ['name', 'place', 'place name', 'city', 'title', 'location'],
  lat: ['lat', 'latitude', 'y'],
  lon: ['lon', 'lng', 'long', 'longitude', 'x'],
  country: ['country', 'country code', 'iso2', 'country_iso2', 'nation'],
  start_date: ['date', 'start', 'start date', 'start_date', 'from', 'visited', 'visit date', 'arrival'],
  end_date: ['end', 'end date', 'end_date', 'to', 'until', 'departure'],
  precision: ['precision', 'date precision', 'date_precision'],
  rating: ['rating', 'stars', 'score'],
  notes: ['notes', 'note', 'description', 'comment', 'comments'],
  companions: ['companions', 'with', 'people', 'travelled with', 'traveled with'],
  wishlist: ['wishlist', 'wish', 'want to go', 'bucket list'],
  type: ['type', 'kind', 'category'],
};

export function guessMapping(header: string[]): Mapping {
  const m: Mapping = {};
  const h = header.map((x) => normalize(x).replace(/_/g, ' '));
  for (const f of FIELDS) {
    const i = h.findIndex((x) => ALIASES[f].includes(x));
    if (i >= 0 && !Object.values(m).includes(i)) m[f] = i;
  }
  return m;
}

export interface ImportRow {
  line: number;
  name: string;
  lat: number | null;
  lon: number | null;
  country: string | null;
  start: string | null;
  end: string | null;
  precision: Precision;
  rating: number | null;
  notes: string | null;
  companions: string[];
  wishlist: boolean;
  type: 'town' | 'custom' | 'country' | 'peak';
  errors: string[];
  duplicateOf: string | null;
}

const YES = new Set(['yes', 'y', 'true', '1', 'x', 'wishlist']);

export function buildRows(
  rows: string[][],
  m: Mapping,
  countries: { iso2: string; name: string }[],
  existing: { id: string; name: string; lat: number | null; lon: number | null }[],
): ImportRow[] {
  const byName = new Map(countries.map((c) => [normalize(c.name), c.iso2]));
  const isos = new Set(countries.map((c) => c.iso2));
  const get = (r: string[], f: Field) => (m[f] === undefined ? '' : (r[m[f]!] ?? '').trim());
  const seen: { name: string; lat: number | null; lon: number | null }[] = [];
  return rows.slice(1).map((r, i) => {
    const errors: string[] = [];
    const name = get(r, 'name');
    if (!name) errors.push('missing name');
    const latS = get(r, 'lat');
    const lonS = get(r, 'lon');
    let lat: number | null = latS ? Number(latS.replace(',', '.')) : null;
    let lon: number | null = lonS ? Number(lonS.replace(',', '.')) : null;
    if ((lat !== null && (!Number.isFinite(lat) || Math.abs(lat) > 90)) || (lon !== null && (!Number.isFinite(lon) || Math.abs(lon) > 180))) {
      errors.push('bad coordinates');
      lat = lon = null;
    }
    const cRaw = get(r, 'country');
    const country = cRaw ? (isos.has(cRaw.toUpperCase()) ? cRaw.toUpperCase() : (byName.get(normalize(cRaw)) ?? null)) : null;
    if (cRaw && !country) errors.push(`unknown country "${cRaw}"`);
    const s = parseFuzzy(get(r, 'start_date'));
    const e = parseFuzzy(get(r, 'end_date'));
    if (get(r, 'start_date') && !s.iso) errors.push('bad date');
    const pRaw = get(r, 'precision').toLowerCase();
    const precision = (['day', 'month', 'year', 'unknown'].includes(pRaw) ? pRaw : s.precision) as Precision;
    const ratingN = Number(get(r, 'rating'));
    const rating = ratingN >= 1 && ratingN <= 5 ? Math.round(ratingN) : null;
    const tRaw = get(r, 'type').toLowerCase();
    const type = (['town', 'custom', 'country', 'peak'].includes(tRaw) ? tRaw : lat === null && country ? 'country' : 'town') as ImportRow['type'];
    if (type !== 'country' && lat === null) errors.push('needs coordinates (or a country)');
    // Duplicates: same normalised name within 2 km, against existing places and earlier rows.
    const nn = normalize(name);
    const near = (p: { name: string; lat: number | null; lon: number | null }) =>
      normalize(p.name) === nn && (lat === null || p.lat === null || haversineKm(lat, lon!, p.lat, p.lon!) < 2);
    const dupExisting = existing.find(near);
    const dupFile = seen.find(near);
    seen.push({ name, lat, lon });
    return {
      line: i + 2, name, lat, lon, country, start: s.iso, end: e.iso && e.iso !== s.iso ? e.iso : null, precision: s.iso ? precision : 'unknown',
      rating, notes: get(r, 'notes') || null, companions: get(r, 'companions').split(/[;|]/).map((x) => x.trim()).filter(Boolean),
      wishlist: YES.has(get(r, 'wishlist').toLowerCase()), type, errors,
      duplicateOf: dupExisting ? dupExisting.id : dupFile ? 'earlier row' : null,
    };
  });
}

export const CSV_TEMPLATE = 'name,lat,lon,country,date,end_date,rating,companions,notes,wishlist\r\nKochi,9.9312,76.2673,IN,2023-12-24,2023-12-28,5,Asha;Ravi,Fort Kochi walks,\r\nLisbon,38.7223,-9.1393,PT,2019-05,,4,,,\r\nIceland,,,IS,,,,,,yes\r\n';
