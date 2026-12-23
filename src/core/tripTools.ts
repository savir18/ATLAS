/** Trip planning helpers: budget, packing, time zones and exports. Pure. */
import { offsetAt } from './zones';
import type { LegMode } from './trips';

// ---------- budget ----------
export const EXPENSE_CATEGORIES = ['transport', 'stay', 'food', 'activities', 'shopping', 'fees', 'other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];
export interface ExpenseRow {
  id: string;
  trip_id: string;
  date: string | null;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  note: string | null;
}
export interface BudgetSummary {
  total: number;
  byCategory: { category: ExpenseCategory; amount: number; percent: number }[];
  perDay: number | null;
  remaining: number | null;
  /** Currencies with expenses but no rate; those amounts are not in the total. */
  missingRates: string[];
  uncounted: number;
}

/** `rates` says what one unit of a currency is worth in the base currency. */
export function toBase(amount: number, currency: string, base: string, rates: Record<string, number>): number | null {
  if (currency === base) return amount;
  const r = rates[currency];
  return Number.isFinite(r) && r > 0 ? amount * r : null;
}

export function summarizeBudget(expenses: ExpenseRow[], base: string, rates: Record<string, number>, planned: number | null, days: number | null): BudgetSummary {
  const cats = new Map<ExpenseCategory, number>();
  const missing = new Set<string>();
  let total = 0;
  let uncounted = 0;
  for (const e of expenses) {
    const v = toBase(e.amount, e.currency, base, rates);
    if (v === null) {
      missing.add(e.currency);
      uncounted++;
      continue;
    }
    total += v;
    cats.set(e.category, (cats.get(e.category) ?? 0) + v);
  }
  return {
    total,
    byCategory: [...cats].map(([category, amount]) => ({ category, amount, percent: total > 0 ? (amount / total) * 100 : 0 })).sort((a, b) => b.amount - a.amount),
    perDay: days && days > 0 ? total / days : null,
    remaining: planned === null ? null : planned - total,
    missingRates: [...missing].sort(),
    uncounted,
  };
}

export function formatMoney(v: number, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: Math.abs(v) >= 1000 ? 0 : 2 }).format(v);
  } catch {
    return `${v.toFixed(2)} ${currency}`;
  }
}

// ---------- packing ----------
export type PackTemplate = 'city' | 'beach' | 'trek' | 'winter' | 'business';
export const PACK_TEMPLATES: PackTemplate[] = ['city', 'beach', 'trek', 'winter', 'business'];
type Item = [category: string, name: string, perDay?: number, max?: number];
/** Keys are translated by the UI ("pack.item.<name>") when added; the user's list then holds plain text. */
const BASE: Item[] = [
  ['documents', 'passport'], ['documents', 'tickets'], ['documents', 'insurance'], ['documents', 'cards'],
  ['clothes', 'underwear', 1, 8], ['clothes', 'socks', 1, 8], ['clothes', 'tops', 0.7, 6], ['clothes', 'bottoms', 0.35, 3], ['clothes', 'sleepwear'],
  ['toiletries', 'toothbrush'], ['toiletries', 'soap'], ['toiletries', 'sunscreen'],
  ['health', 'medicines'], ['health', 'firstAid'],
  ['electronics', 'charger'], ['electronics', 'adapter'], ['electronics', 'powerBank'],
];
const EXTRA: Record<PackTemplate, Item[]> = {
  city: [['clothes', 'walkingShoes'], ['gear', 'dayBag'], ['gear', 'umbrella']],
  beach: [['clothes', 'swimwear', undefined], ['clothes', 'sandals'], ['clothes', 'sunHat'], ['gear', 'beachTowel'], ['gear', 'sunglasses']],
  trek: [['clothes', 'boots'], ['clothes', 'rainJacket'], ['clothes', 'warmLayer'], ['clothes', 'hikingSocks', 0.4, 4], ['gear', 'backpack'], ['gear', 'waterBottles'], ['gear', 'headlamp'], ['gear', 'sleepingBag'], ['gear', 'poles'], ['gear', 'mapCompass'], ['health', 'blisterKit'], ['health', 'waterTreatment']],
  winter: [['clothes', 'downJacket'], ['clothes', 'thermals', 0.35, 3], ['clothes', 'gloves'], ['clothes', 'beanie'], ['clothes', 'snowBoots'], ['toiletries', 'lipBalm']],
  business: [['clothes', 'formalWear', 0.5, 4], ['clothes', 'formalShoes'], ['electronics', 'laptop'], ['documents', 'businessCards']],
};

export function packingItems(template: PackTemplate, days: number | null): { category: string; key: string; qty: number }[] {
  const d = Math.max(1, days ?? 5);
  return [...BASE, ...EXTRA[template]].map(([category, key, per, max]) => ({ category, key, qty: per ? Math.min(max ?? 99, Math.max(1, Math.ceil(per * d))) : 1 }));
}

// ---------- time zones ----------
export interface ZoneStep {
  from: string;
  to: string;
  /** Minutes the clock moves when going from one stop to the next. */
  shift: number;
  /** Rough days to adjust: about one per hour going east, two thirds of that going west. */
  adjustDays: number;
}

export function zoneStep(from: string, to: string, at: Date): ZoneStep | null {
  const a = offsetAt(from, at);
  const b = offsetAt(to, at);
  if (a === null || b === null) return null;
  let shift = b - a;
  // The body takes the shorter way round the clock.
  const body = shift > 720 ? shift - 1440 : shift < -720 ? shift + 1440 : shift;
  if (Object.is(shift, -0)) shift = 0;
  const h = Math.abs(body) / 60;
  return { from, to, shift, adjustDays: h < 3 ? 0 : Math.round(body > 0 ? h : (h * 2) / 3) };
}

export function formatShift(min: number): string {
  const a = Math.abs(min);
  return `${min >= 0 ? '+' : '−'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''} h`;
}

// ---------- exports ----------
export interface ItineraryStop {
  name: string;
  country: string;
  arrive: string | null;
  depart: string | null;
  notes: string | null;
  lat: number | null;
  lon: number | null;
  /** The journey onwards from this stop. */
  leg: { mode: LegMode; label: string; distance: string; duration: string } | null;
}
export interface Itinerary {
  id: string;
  name: string;
  dates: string;
  start: string | null;
  end: string | null;
  notes: string | null;
  stops: ItineraryStop[];
}

const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** RFC 5545 folds lines at 75 octets, never inside a character. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  let out = '';
  let n = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (n + b > 75) {
      out += '\r\n ';
      n = 1;
    }
    out += ch;
    n += b;
  }
  return out;
}

function nextDay(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** All-day calendar events: the whole trip, and one per dated stop. */
export function tripIcs(t: Itinerary, stamp: string): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Atlas//Travel atlas//EN', 'CALSCALE:GREGORIAN'];
  const compact = (d: string) => d.replace(/-/g, '');
  const event = (uid: string, title: string, a: string, b: string, extra: string[]) => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@atlas`, `DTSTAMP:${stamp.replace(/[-:]/g, '').replace(/\.\d+/, '')}`, `DTSTART;VALUE=DATE:${compact(a)}`, `DTEND;VALUE=DATE:${compact(nextDay(b < a ? a : b))}`, `SUMMARY:${icsText(title)}`, ...extra, 'TRANSP:TRANSPARENT', 'END:VEVENT');
  };
  if (t.start) event(t.id, t.name, t.start, t.end ?? t.start, t.notes ? [`DESCRIPTION:${icsText(t.notes)}`] : []);
  t.stops.forEach((s, i) => {
    if (!s.arrive) return;
    const extra = [`LOCATION:${icsText([s.name, s.country].filter(Boolean).join(', '))}`];
    if (s.lat !== null && s.lon !== null) extra.push(`GEO:${s.lat.toFixed(5)};${s.lon.toFixed(5)}`);
    if (s.notes) extra.push(`DESCRIPTION:${icsText(s.notes)}`);
    event(`${t.id}-${i}`, s.name, s.arrive, s.depart ?? s.arrive, extra);
  });
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** A self-contained page for printing or saving as PDF. `labels` are already translated. */
export function tripHtml(t: Itinerary, labels: { packing: string; notes: string; made: string }, packing: { category: string; items: { name: string; qty: number; packed: boolean }[] }[], lang = 'en'): string {
  const stops = t.stops
    .map((s, i) => `<li><div class="n">${i + 1}</div><div><h2>${esc(s.name)}${s.country ? ` <small>${esc(s.country)}</small>` : ''}</h2>${s.arrive ? `<p class="d">${esc(s.arrive)}${s.depart && s.depart !== s.arrive ? ` – ${esc(s.depart)}` : ''}</p>` : ''}${s.notes ? `<p>${esc(s.notes).replace(/\n/g, '<br>')}</p>` : ''}${s.leg ? `<p class="leg">${esc(s.leg.label)} · ${esc(s.leg.distance)} · ${esc(s.leg.duration)}</p>` : ''}</div></li>`)
    .join('\n');
  const pack = packing.length
    ? `<section class="pack"><h3>${esc(labels.packing)}</h3><div class="cols">${packing.map((g) => `<div><h4>${esc(g.category)}</h4><ul>${g.items.map((x) => `<li>${x.packed ? '☑' : '☐'} ${esc(x.name)}${x.qty > 1 ? ` × ${x.qty}` : ''}</li>`).join('')}</ul></div>`).join('')}</div></section>`
    : '';
  return `<!DOCTYPE html>
<html lang="${esc(lang)}"><head><meta charset="utf-8"><title>${esc(t.name)}</title>
<style>
body{font:15px/1.5 system-ui,'Segoe UI','Noto Sans',sans-serif;color:#1f2a30;max-width:720px;margin:32px auto;padding:0 20px}
h1{margin:0;font-size:30px}.dates{color:#5f6b70;margin:4px 0 20px}ol{list-style:none;padding:0;margin:0}
ol>li{display:flex;gap:14px;break-inside:avoid;margin-bottom:14px}.n{flex:none;width:28px;height:28px;border-radius:50%;background:#12708f;color:#fff;display:grid;place-items:center;font-weight:700;print-color-adjust:exact;-webkit-print-color-adjust:exact}
h2{font-size:18px;margin:0}h2 small{color:#5f6b70;font-weight:400}p{margin:2px 0}.d{font-weight:600}.leg{color:#5f6b70;border-left:2px dashed #b9c2c5;padding-left:10px;margin-top:8px}
.cols{columns:2}.cols>div{break-inside:avoid}.cols ul{list-style:none;padding:0;margin:0 0 10px}h4{margin:0}footer{color:#5f6b70;font-size:12px;margin-top:28px}
@page{margin:16mm}@media print{body{margin:0;max-width:none}}
</style></head><body>
<h1>${esc(t.name)}</h1><p class="dates">${esc(t.dates)}</p>
${t.notes ? `<p>${esc(t.notes).replace(/\n/g, '<br>')}</p>` : ''}
<ol>
${stops}
</ol>
${pack}
<footer>${esc(labels.made)}</footer>
</body></html>
`;
}
