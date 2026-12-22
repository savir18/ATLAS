/**
 * Fuzzy dates: a padded ISO date string plus a precision.
 * "2019" is stored as 2019-01-01 with precision 'year' and shown as "2019".
 * Unknown dates are null and sort last.
 */
export type Precision = 'day' | 'month' | 'year' | 'unknown';

export interface FuzzyDate {
  iso: string | null; // YYYY-MM-DD, padded
  precision: Precision;
}

const DAY_MS = 86_400_000;

function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}

function validDay(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Accepts "2019", "2019-03", "2019-03-14" (also with / separators). */
export function parseFuzzy(input: string | null | undefined): FuzzyDate {
  const s = (input ?? '').trim().replace(/\//g, '-');
  if (!s) return { iso: null, precision: 'unknown' };
  let m = /^(\d{4})$/.exec(s);
  if (m) return { iso: `${m[1]}-01-01`, precision: 'year' };
  m = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (m) {
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return { iso: null, precision: 'unknown' };
    return { iso: `${m[1]}-${pad(mo)}-01`, precision: 'month' };
  }
  m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (!validDay(y, mo, d)) return { iso: null, precision: 'unknown' };
    return { iso: `${y}-${pad(mo)}-${pad(d)}`, precision: 'day' };
  }
  return { iso: null, precision: 'unknown' };
}

/** Normalise a stored value with an explicit precision. */
export function fuzzy(iso: string | null | undefined, precision: Precision): FuzzyDate {
  if (!iso || precision === 'unknown') return { iso: null, precision: 'unknown' };
  const y = iso.slice(0, 4);
  if (precision === 'year') return { iso: `${y}-01-01`, precision };
  if (precision === 'month') return { iso: `${iso.slice(0, 7)}-01`, precision };
  return { iso: iso.slice(0, 10), precision };
}

/** Sort key: unknown dates sort after every real date. */
export function sortKey(d: FuzzyDate): string {
  return d.iso ?? '9999-99-99';
}

export function compareFuzzy(a: FuzzyDate, b: FuzzyDate): number {
  const ka = sortKey(a);
  const kb = sortKey(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Shows only what the precision allows. Locale-aware when Intl is given a locale. */
export function formatFuzzy(d: FuzzyDate, locale?: string): string {
  if (!d.iso) return '';
  const [y, m, day] = d.iso.split('-').map(Number);
  if (d.precision === 'year') return String(y);
  const date = new Date(Date.UTC(y, m - 1, day));
  if (locale) {
    try {
      if (d.precision === 'month') return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', timeZone: 'UTC' }).format(date);
      return new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(date);
    } catch {
      /* fall through */
    }
  }
  if (d.precision === 'month') return `${MONTHS_EN[m - 1]} ${y}`;
  return `${day} ${MONTHS_EN[m - 1]} ${y}`;
}

export function formatRange(start: FuzzyDate, end: FuzzyDate | null, locale?: string): string {
  const a = formatFuzzy(start, locale);
  if (!end || !end.iso || end.iso === start.iso) return a;
  return `${a} – ${formatFuzzy(end, locale)}`;
}

function toUtc(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Inclusive day count of a range. Only day-precision ranges count:
 * fuzzy dates cannot give real durations. Returns null otherwise.
 */
export function dayCount(start: FuzzyDate, end: FuzzyDate | null): number | null {
  if (start.precision !== 'day' || !start.iso) return null;
  if (!end || !end.iso) return 1;
  if (end.precision !== 'day') return null;
  const n = Math.round((toUtc(end.iso) - toUtc(start.iso)) / DAY_MS) + 1;
  return n >= 1 ? n : null;
}

/** Last day covered by a fuzzy date (end of its month or year). */
export function lastDay(d: FuzzyDate): string | null {
  if (!d.iso) return null;
  const [y, m] = d.iso.split('-').map(Number);
  if (d.precision === 'year') return `${y}-12-31`;
  if (d.precision === 'month') return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
  return d.iso;
}

/** Do two date ranges overlap (by the widest reading of fuzzy dates)? */
export function overlaps(aStart: FuzzyDate, aEnd: FuzzyDate | null, bStart: FuzzyDate, bEnd: FuzzyDate | null): boolean {
  if (!aStart.iso || !bStart.iso) return false;
  const a0 = aStart.iso;
  const a1 = lastDay(aEnd && aEnd.iso ? aEnd : aStart)!;
  const b0 = bStart.iso;
  const b1 = lastDay(bEnd && bEnd.iso ? bEnd : bStart)!;
  return a0 <= b1 && b0 <= a1;
}

export function yearOf(d: FuzzyDate): number | null {
  return d.iso ? Number(d.iso.slice(0, 4)) : null;
}

/** Value for an <input> of the matching type. */
export function inputValue(d: FuzzyDate): string {
  if (!d.iso) return '';
  if (d.precision === 'year') return d.iso.slice(0, 4);
  if (d.precision === 'month') return d.iso.slice(0, 7);
  return d.iso;
}
