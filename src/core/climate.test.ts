import { describe, expect, it } from 'vitest';
import { climateAt, encodeClimate, monthSpans, notable, parseClimate, pleasantMonths, bestTripMonths, type MonthlyClimate } from './climate';

const flat = (v: number) => Array(12).fill(v) as number[];
const cell = (index: number, elevation: number, hi: number[], lo: number[], rain: number[]) => ({ index, elevation, hi, lo, rain });
const DELHI: MonthlyClimate = { hi: [20, 24, 30, 37, 40, 39, 35, 34, 34, 33, 28, 23], lo: [7, 10, 15, 21, 26, 28, 27, 26, 24, 19, 13, 8], rain: [19, 20, 15, 21, 25, 70, 237, 235, 113, 17, 9, 9], elevation: 216, adjusted: 0 };

describe('climate grid', () => {
  const grid = { rows: 576, cols: 1440, step: 0.25, north: 84 };
  const at = (lat: number, lon: number) => Math.floor((84 - lat) / 0.25) * 1440 + Math.floor((lon + 180) / 0.25);
  const buf = encodeClimate(grid, [cell(at(28.6, 77.2), 216, DELHI.hi, DELHI.lo, DELHI.rain), cell(at(-33.8, 151), 50, flat(20), flat(10), flat(100)), cell(at(0, 179.9), 0, flat(30), flat(24), flat(300))]);
  const c = parseClimate(buf);

  it('reads back what was written, within the stored precision', () => {
    const r = climateAt(c, 28.61, 77.21)!;
    expect(r.hi[4]).toBeCloseTo(40, 0);
    expect(Math.abs(r.rain[6] - 237)).toBeLessThan(6);
    expect(r.elevation).toBe(216);
  });
  it('finds the nearest land cell for a place on the coast, and nothing far out at sea', () => {
    expect(climateAt(c, -33.8, 151.3)).not.toBeNull();
    expect(climateAt(c, -40, 170)).toBeNull();
  });
  it('looks across the date line', () => expect(climateAt(c, 0, -179.95)).not.toBeNull());
  it('cools the air with height and never warms a valley by more than the drop explains', () => {
    const r = climateAt(c, 28.61, 77.21, 2216)!;
    expect(r.adjusted).toBeCloseTo(-13, 0);
    expect(r.hi[4]).toBeCloseTo(27, 0);
  });
  it('rejects a damaged file', () => {
    expect(() => parseClimate(new ArrayBuffer(4))).toThrow();
    expect(() => parseClimate(buf.slice(0, buf.byteLength - 10))).toThrow();
  });
  it('gives nothing for impossible coordinates', () => {
    for (const [a, b] of [[95, 0], [-90, 0], [NaN, 0], [0, Infinity]]) expect(climateAt(c, a, b)).toBeNull();
  });
});

describe('good months', () => {
  it('avoids the heat and the monsoon in Delhi', () => expect(pleasantMonths(DELHI)).toEqual({ months: [1, 2, 3, 9, 10, 11, 12], ideal: true }));
  it('offers the closest months where none is both mild and dry', () => {
    const singapore = { ...DELHI, hi: flat(31), lo: flat(24), rain: [240, 160, 185, 180, 170, 160, 150, 175, 170, 195, 255, 290] };
    const r = pleasantMonths(singapore);
    expect(r.ideal).toBe(false);
    expect(r.months.length).toBeGreaterThan(0);
    expect(r.months.length).toBeLessThanOrEqual(4);
    expect(r.months).toContain(7);
  });
  it('picks summer in the Arctic', () => {
    const r = pleasantMonths({ ...DELHI, hi: [-10, -10, -7, -1, 5, 10, 13, 12, 7, 0, -5, -8], lo: flat(-5), rain: flat(30) });
    expect(r.months).toEqual(expect.arrayContaining([7]));
    expect(r.months).not.toContain(1);
  });
  it('groups months into spans that can wrap the new year', () => {
    expect(monthSpans([1, 2, 3, 10, 11, 12])).toEqual([[10, 3]]);
    expect(monthSpans([5, 6, 9])).toEqual([[5, 6], [9, 9]]);
    expect(monthSpans(Array.from({ length: 12 }, (_, i) => i + 1))).toEqual([[1, 12]]);
    expect(monthSpans([])).toEqual([]);
  });
  it('warns only about real extremes', () => {
    expect(notable(DELHI, 5)).toBe('hot');
    expect(notable(DELHI, 7)).toBe('wet');
    expect(notable(DELHI, 11)).toBeNull();
    expect(notable({ ...DELHI, hi: flat(-3) }, 1)).toBe('cold');
  });
});

describe('best months for a whole trip', () => {
  const flat = (hi: number[], rain: number[]) => ({ hi, lo: hi.map((x) => x - 8), rain });
  const north = flat([2, 4, 10, 16, 21, 25, 27, 26, 21, 15, 8, 3], Array(12).fill(40)); // good from April to October
  const monsoon = flat(Array(12).fill(30), [10, 10, 10, 20, 40, 400, 600, 500, 300, 60, 20, 10]); // good from October to May
  it('takes the months that suit every stop', () => {
    const r = bestTripMonths([north, monsoon]);
    expect(r.months).toEqual([4, 5, 10]);
    expect(r.ideal).toBe(true);
  });
  it('falls back to the least bad months when nothing suits all', () => {
    const cold = flat(Array(12).fill(-5), Array(12).fill(10));
    const r = bestTripMonths([cold, monsoon]);
    expect(r.ideal).toBe(false);
    expect(r.months.length).toBeGreaterThan(0);
    expect(r.months).not.toContain(7);
  });
  it('has nothing to say without stops', () => expect(bestTripMonths([])).toEqual({ months: [], ideal: false, score: [] }));
});
