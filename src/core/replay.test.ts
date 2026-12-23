import { describe, expect, it } from 'vitest';
import { buildTimeline, frameAt, stepTimes } from './replay';
import { place, visit } from './testkit';

const a = place({ lat: 0, lon: 0, country_iso2: 'AA', admin1_code: 'A1' });
const b = place({ lat: 0, lon: 1, country_iso2: 'BB', admin1_code: 'B1' });
const c = place({ lat: 1, lon: 1, country_iso2: 'AA', admin1_code: 'A2' });
const visits = [
  visit({ place_id: a.id, start_date: '2019-03-14', date_precision: 'day', created_at: '1' }),
  visit({ place_id: b.id, start_date: '2019-06-01', date_precision: 'month', created_at: '2' }),
  visit({ place_id: c.id, start_date: '2019-06-01', date_precision: 'month', created_at: '3' }),
  visit({ place_id: a.id, start_date: '2020', date_precision: 'year', created_at: '4' }),
  visit({ place_id: b.id, created_at: '5' }),
];

describe('replay', () => {
  const tl = buildTimeline(visits, [a, b, c]);
  it('puts unknown dates in the undated bucket', () => {
    expect(tl.events).toHaveLength(4);
    expect(tl.undated).toHaveLength(1);
  });
  it('spreads month-precision visits evenly inside their month', () => {
    const [e1, e2] = tl.events.slice(1, 3);
    expect(new Date(e1.t).getUTCMonth()).toBe(5);
    expect(new Date(e2.t).getUTCMonth()).toBe(5);
    expect(e2.t).toBeGreaterThan(e1.t);
    expect(new Date(tl.events[3].t).getUTCFullYear()).toBe(2020);
    expect(new Date(tl.events[3].t).getUTCMonth()).toBe(6); // middle of the year
  });
  it('is deterministic', () => {
    const t = tl.events[2].t + 1000;
    expect(frameAt(tl, t)).toEqual(frameAt(buildTimeline(visits, [a, b, c]), t));
  });
  it('counters never decrease as time grows', () => {
    let prev = { countries: 0, regions: 0, km: 0, visits: 0 };
    for (let t = tl.start; t <= tl.end; t += 86_400_000 * 5) {
      const f = frameAt(tl, t).counters;
      expect(f.countries).toBeGreaterThanOrEqual(prev.countries);
      expect(f.regions).toBeGreaterThanOrEqual(prev.regions);
      expect(f.km).toBeGreaterThanOrEqual(prev.km);
      prev = f;
    }
    expect(prev).toMatchObject({ countries: 2, regions: 3, visits: 4 });
  });
  it('stepping forward then back returns the same frame', () => {
    const steps = stepTimes(tl);
    const f1 = frameAt(tl, steps[1]);
    frameAt(tl, steps[2]);
    expect(frameAt(tl, steps[1])).toEqual(f1);
    expect(f1.places).toEqual([a.id, b.id]);
    expect(f1.countries).toEqual(['AA', 'BB']);
  });
  it('evaluates 10,000 events in under 4 ms per frame', () => {
    const ps = Array.from({ length: 200 }, (_, i) => place({ lat: i % 80, lon: i, country_iso2: `C${i % 50}`, admin1_code: `R${i}` }));
    const vs = Array.from({ length: 10_000 }, (_, i) => visit({ place_id: ps[i % 200].id, start_date: `${2000 + (i % 25)}-${String((i % 12) + 1).padStart(2, '0')}-10`, date_precision: 'day' }));
    const big = buildTimeline(vs, ps);
    const t0 = performance.now();
    for (let k = 0; k < 50; k++) frameAt(big, big.start + ((big.end - big.start) * k) / 50);
    expect((performance.now() - t0) / 50).toBeLessThan(4);
  });
});
