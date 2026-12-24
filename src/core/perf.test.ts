/** Performance budgets on the benchmark dataset: 5,000 places, 30,000 visits (docs/PLAN.md). */
import { describe, expect, it } from 'vitest';
import { DEFINITIONS, evaluate } from './achievements';
import { buildTimeline, frameAt } from './replay';
import { computeStats } from './stats';
import { computeStatus } from './status';
import { place, visit } from './testkit';
import type { CountryRef } from './types';

const CONT = ['Asia', 'Europe', 'Africa', 'North America', 'South America', 'Oceania'];
const countries: CountryRef[] = Array.from({ length: 240 }, (_, i) => ({ iso2: `C${i}`, name: `C${i}`, continent: CONT[i % 6], area_km2: 1000 + i, region_count: 15, un_member: i < 193 ? 1 : 0, un_observer: 0, lat: (i % 140) - 70, lon: (i * 1.5) - 180 }));
const admin1 = countries.flatMap((c) => Array.from({ length: 15 }, (_, k) => ({ code: `${c.iso2}-${k}`, fid: 0, iso2: c.iso2, name: '', area_km2: 70 })));
let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const places = Array.from({ length: 5000 }, (_, i) => {
  const c = countries[Math.floor(rnd() * 240)];
  return place({ id: `p${i}`, lat: rnd() * 140 - 70, lon: rnd() * 360 - 180, country_iso2: c.iso2, admin1_code: `${c.iso2}-${Math.floor(rnd() * 15)}`, wishlist: rnd() < 0.2 ? 1 : 0, wishlist_added_at: i % 3 ? null : '2015-06-01T00:00:00Z' });
});
const visits = Array.from({ length: 30000 }, (_, i) => {
  const y = 1990 + Math.floor(rnd() * 36);
  const m = 1 + Math.floor(rnd() * 12);
  const prec = rnd() < 0.7 ? 'day' : rnd() < 0.5 ? 'month' : 'year';
  return visit({ id: `v${i}`, place_id: `p${Math.floor(rnd() * 5000)}`, start_date: `${y}-${String(m).padStart(2, '0')}-10`, end_date: prec === 'day' ? `${y}-${String(m).padStart(2, '0')}-14` : null, date_precision: prec as 'day' });
});

/** The fastest of five runs: shared build machines stall now and then, which says nothing about this code. */
function time(f: () => void): number {
  let best = Infinity;
  for (let i = 0; i < 5; i++) {
    const t = performance.now();
    f();
    best = Math.min(best, performance.now() - t);
  }
  return best;
}

describe('performance budgets', () => {
  it('status + stats recompute under 300 ms', () => {
    const ms = time(() => {
      const status = computeStatus({ places, visits, overrides: [], admin1, countries });
      computeStats({ status, countries, admin1, places, visits, denominator: 'un193', home: { lat: 12.97, lon: 77.59 } });
    });
    console.log(`status+stats: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(300);
  });
  it('all 39 achievements evaluate under 300 ms', () => {
    const status = computeStatus({ places, visits, overrides: [], admin1, countries });
    const snap = { places, visits, status, countries: new Map(countries.map((c) => [c.iso2, c])), trips: [], treks: [], ascents: [], peakElevation: new Map(), lists: new Map(), distanceKm: 1e6, today: '2026-12-22' };
    const ms = time(() => {
      const fresh = { ...snap }; // the app makes a new snapshot for every change
      for (const d of DEFINITIONS) evaluate(d, fresh);
    });
    console.log(`achievements: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(300);
  });
  it('replay frames stay under 4 ms on 30,000 visits', () => {
    const tl = buildTimeline(visits, places);
    const ms = time(() => {
      for (let k = 0; k < 20; k++) frameAt(tl, tl.start + ((tl.end - tl.start) * k) / 20);
    }) / 20;
    console.log(`replay frame: ${ms.toFixed(2)} ms`);
    expect(ms).toBeLessThan(4);
  });
});
