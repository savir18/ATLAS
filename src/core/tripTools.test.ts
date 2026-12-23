import { describe, expect, it } from 'vitest';
import { foldLine, formatShift, packingItems, PACK_TEMPLATES, summarizeBudget, tripHtml, tripIcs, zoneStep, type ExpenseRow, type Itinerary } from './tripTools';

const ex = (amount: number, currency: string, category: ExpenseRow['category'] = 'food'): ExpenseRow => ({ id: String(amount), trip_id: 't', date: null, category, amount, currency, note: null });

describe('budget', () => {
  it('converts with manual rates and reports what it could not count', () => {
    const r = summarizeBudget([ex(1000, 'INR'), ex(10, 'USD', 'stay'), ex(5, 'EUR')], 'INR', { USD: 85 }, 5000, 2);
    expect(r.total).toBe(1850);
    expect(r.perDay).toBe(925);
    expect(r.remaining).toBe(3150);
    expect(r.missingRates).toEqual(['EUR']);
    expect(r.uncounted).toBe(1);
    expect(r.byCategory.reduce((a, c) => a + c.percent, 0)).toBeCloseTo(100);
  });
  it('ignores zero, negative and broken rates', () => {
    for (const bad of [0, -1, NaN, Infinity]) expect(summarizeBudget([ex(1, 'USD')], 'INR', { USD: bad }, null, null).missingRates).toEqual(['USD']);
  });
});

describe('packing', () => {
  it('scales clothes with days but caps them', () => {
    const q = (days: number | null) => packingItems('city', days).find((x) => x.key === 'socks')!.qty;
    expect([q(1), q(4), q(30), q(null)]).toEqual([1, 4, 8, 5]);
  });
  it('has no duplicate items in any template', () => {
    for (const t of PACK_TEMPLATES) {
      const keys = packingItems(t, 5).map((x) => x.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});

describe('time zones', () => {
  const jan = new Date(Date.UTC(2026, 0, 15));
  it('gives the clock change and a gentler estimate going west', () => {
    expect(zoneStep('Asia/Kolkata', 'Asia/Tokyo', jan)).toMatchObject({ shift: 210, adjustDays: 4 });
    expect(zoneStep('Asia/Tokyo', 'Asia/Kolkata', jan)).toMatchObject({ shift: -210, adjustDays: 2 });
    expect(zoneStep('Asia/Kolkata', 'Asia/Colombo', jan)).toMatchObject({ shift: 0, adjustDays: 0 });
  });
  it('takes the short way round across the date line', () => {
    expect(zoneStep('Pacific/Auckland', 'Pacific/Honolulu', jan)).toMatchObject({ shift: -1380, adjustDays: 0 });
  });
  it('formats and tolerates unknown zones', () => {
    expect(formatShift(-210)).toBe('−3:30 h');
    expect(formatShift(0)).toBe('+0 h');
    expect(zoneStep('Nope/Nope', 'Asia/Tokyo', jan)).toBeNull();
  });
});

const it1: Itinerary = {
  id: 'abc', name: 'Goa; beaches, food', dates: 'x', start: '2026-02-27', end: '2026-03-01', notes: 'line 1\nline 2',
  stops: [{ name: '<b>Panaji</b>', country: 'India', arrive: '2026-02-27', depart: null, notes: 'पणजी '.repeat(20), lat: 15.5, lon: 73.8, leg: { mode: 'bus', label: 'Bus', distance: '10 km', duration: '1 h' } }, { name: 'Undated', country: '', arrive: null, depart: null, notes: null, lat: null, lon: null, leg: null }],
};
describe('calendar export', () => {
  const ics = tripIcs(it1, '2026-01-01T00:00:00.000Z');
  it('uses exclusive end dates across month ends', () => {
    expect(ics).toContain('DTSTART;VALUE=DATE:20260227\r\nDTEND;VALUE=DATE:20260302');
    expect(ics).toContain('DTEND;VALUE=DATE:20260228');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
  });
  it('escapes text and keeps every line within 75 octets', () => {
    expect(ics).toContain('SUMMARY:Goa\\; beaches\\, food');
    expect(ics).toContain('line 1\\nline 2');
    for (const l of ics.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75);
  });
  it('folding is reversible', () => {
    const s = 'DESCRIPTION:' + 'पणजी🙂é'.repeat(40);
    expect(foldLine(s).replace(/\r\n /g, '')).toBe(s);
  });
});
describe('printable itinerary', () => {
  it('escapes user text and loads nothing from outside', () => {
    const h = tripHtml(it1, { packing: 'Packing', notes: 'Notes', made: 'Made' }, [{ category: 'Docs', items: [{ name: '"><script>', qty: 2, packed: true }] }]);
    expect(h).toContain('&lt;b&gt;Panaji');
    expect(h).not.toContain('<script');
    expect(h).not.toMatch(/https?:/);
  });
});
