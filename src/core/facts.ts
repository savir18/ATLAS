/** Country practical facts: decoding the reference row and summarising time zones. Pure, no I/O. */

export interface CountryFacts {
  iso2: string;
  capital: string | null;
  currency_code: string | null;
  currency_name: string | null;
  currency_symbol: string | null;
  languages: string[];
  calling_code: string | null;
  tld: string | null;
  driving_side: 'left' | 'right' | null;
  plug_types: string | null;
  voltage: string | null;
  frequency: string | null;
  timezones: string[];
  flag: string | null;
  landlocked: boolean;
  neighbors: string[];
}

function jsonList(v: unknown): string[] {
  if (typeof v !== 'string') return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

export function parseFactsRow(r: Record<string, unknown>): CountryFacts {
  const side = r.driving_side;
  return {
    iso2: String(r.iso2 ?? ''),
    capital: str(r.capital),
    currency_code: str(r.currency_code),
    currency_name: str(r.currency_name),
    currency_symbol: str(r.currency_symbol),
    languages: jsonList(r.languages),
    calling_code: str(r.calling_code),
    tld: str(r.tld),
    driving_side: side === 'left' || side === 'right' ? side : null,
    plug_types: str(r.plug_types),
    voltage: str(r.voltage),
    frequency: str(r.frequency),
    timezones: jsonList(r.timezones),
    flag: str(r.flag),
    landlocked: r.landlocked === 1 || r.landlocked === true,
    neighbors: jsonList(r.neighbors),
  };
}

/** Offset of an IANA zone from UTC, in minutes, at the given instant; null if the zone is unknown. */
export function utcOffsetMinutes(zone: string, at: Date): number | null {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
    }).formatToParts(at);
    const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const local = Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'));
    const utc = Math.floor(at.getTime() / 60000) * 60000;
    return Math.round((local - utc) / 60000);
  } catch {
    return null;
  }
}

export function formatOffset(min: number): string {
  if (min === 0) return 'UTC';
  const sign = min > 0 ? '+' : '−';
  const a = Math.abs(min);
  const h = Math.floor(a / 60);
  const m = a % 60;
  return `UTC${sign}${h}${m ? `:${String(m).padStart(2, '0')}` : ''}`;
}

/** Smallest and largest offset across the zones, and how many distinct offsets there are. */
export function offsetRange(zones: string[], at: Date): { min: number; max: number; count: number } | null {
  const offs = new Set<number>();
  for (const z of zones) {
    const o = utcOffsetMinutes(z, at);
    if (o !== null) offs.add(o);
  }
  if (!offs.size) return null;
  const v = [...offs];
  return { min: Math.min(...v), max: Math.max(...v), count: v.length };
}
