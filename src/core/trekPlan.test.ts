import { describe, expect, it } from 'vitest';
import { altitudeWarnings, overlay, planStages, walkingHours } from './trekPlan';

const ramp = (km: number, from: number, to: number, n = 200) => ({ km: Array.from({ length: n }, (_, i) => (km * i) / (n - 1)), ele: Array.from({ length: n }, (_, i) => from + ((to - from) * i) / (n - 1)) });

describe('walking time', () => {
  it("follows Naismith's rule", () => {
    expect(walkingHours(10, 600)).toBeCloseTo(3);
  });
});

describe('planStages', () => {
  it('covers the whole walk without gaps and respects the daily limit', () => {
    for (const [km, up, max] of [[60, 3000, 6], [5, 100, 8], [120, 6000, 4.5]]) {
      const p = ramp(km, 1000, 1000 + up, 2000);
      const s = planStages(p, max);
      expect(s[0].from).toBe(0);
      expect(s[s.length - 1].to).toBe(1999);
      for (let i = 1; i < s.length; i++) expect(s[i].from).toBe(s[i - 1].to);
      expect(s.reduce((a, x) => a + x.km, 0)).toBeCloseTo(km, 6);
      for (const x of s) expect(x.hours).toBeLessThanOrEqual(max + 0.1);
    }
  });
  it('works without elevation and with tiny tracks', () => {
    expect(planStages({ km: [0, 10, 20], ele: [null, null, null] }, 2)).toHaveLength(2);
    expect(planStages({ km: [0], ele: [1] }, 6)).toEqual([]);
    expect(planStages({ km: [], ele: [] }, 6)).toEqual([]);
  });
});

describe('altitudeWarnings', () => {
  it('flags big jumps above 3,000 m only', () => {
    expect(altitudeWarnings([1500, 2900], 200)).toEqual([]);
    expect(altitudeWarnings([2800, 3400, 4100], 1400)).toEqual([{ day: 3, kind: 'gain', gain: 700, sleepM: 4100 }]);
  });
  it('asks for a rest day after four nights of climbing, not after a flat night', () => {
    expect(altitudeWarnings([3300, 3600, 3900, 4200], 2900).map((w) => w.kind)).toEqual(['rest']);
    expect(altitudeWarnings([3300, 3600, 3600, 3900, 4200], 2900)).toEqual([]);
  });
});

describe('overlay', () => {
  it('ends the shorter profile early and interpolates', () => {
    const r = overlay([ramp(10, 0, 100), ramp(20, 0, 200)], 21);
    expect(r.series[0][10]).toBeCloseTo(100);
    expect(r.series[0][11]).toBeNull();
    expect(r.series[1][20]).toBeCloseTo(200);
  });
});
