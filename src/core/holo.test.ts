import type { Feature, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { encodeClimate, parseClimate } from './climate';
import { bleed, cellAt, goodIn, heightGrid, ramp, RAMPS, rasterize, softMask, sunAt, toLatLon, toVec, weatherPixels, type Spot } from './holo';

const box = (w: number, s: number, e: number, n: number, hole?: [number, number, number, number]): Feature<Polygon> => {
  const ring = (a: number, b: number, c: number, d: number) => [[a, b], [c, b], [c, d], [a, d], [a, b]];
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(w, s, e, n), ...(hole ? [ring(...hole)] : [])] } };
};

describe('sphere', () => {
  it('goes there and back', () => {
    for (const [lat, lon] of [[0, 0], [28.6, 77.2], [-33.9, 151.2], [64, -21], [-89, 170]]) {
      const b = toLatLon(toVec(lat, lon));
      expect(b.lat).toBeCloseTo(lat);
      expect(b.lon).toBeCloseTo(lon);
    }
  });
});

describe('rasterize', () => {
  const g = rasterize([box(0, 0, 40, 40, [10, 10, 20, 20]), box(170, -20, 180, 0)], (_, i) => i + 1, 360, 180);
  const at = (lat: number, lon: number) => g[cellAt(360, 180, lat, lon)];
  it('fills areas, leaves holes and sea empty', () => {
    expect([at(5.5, 5.5), at(15.5, 15.5), at(30.5, 30.5), at(50.5, 5.5)]).toEqual([1, 0, 1, 0]);
    expect(at(-10.5, 179.5)).toBe(2);
    expect(g.filter((v) => v === 1).length).toBe(40 * 40 - 100);
  });
  it('gives a soft mask of one area', () => {
    const m = softMask(g, 1, 360, 180);
    expect(m[cellAt(360, 180, 30.5, 30.5)]).toBe(255);
    expect(m[cellAt(360, 180, 39.5, 30.5)]).toBeLessThan(255);
    expect(m[cellAt(360, 180, -10.5, 179.5)]).toBe(0);
  });
});

const months = (v: number) => Array<number>(12).fill(v);
// 10 degree cells from 90 north: a mild one, a mountain and a desert.
const grid = parseClimate(encodeClimate({ rows: 18, cols: 36, step: 10, north: 90 }, [
  { index: 5 * 36 + 20, elevation: 100, hi: [24, ...months(24).slice(1)], lo: months(12), rain: months(20) },
  { index: 5 * 36 + 25, elevation: 5000, hi: months(-10), lo: months(-20), rain: months(10) },
  { index: 7 * 36 + 20, elevation: 300, hi: [25, ...months(46).slice(1)], lo: months(20), rain: months(0) },
]));
describe('weather on the globe', () => {
  const h = heightGrid(grid);
  it('puts heights the right way up', () => {
    expect([h.cols, h.rows]).toEqual([36, 18]);
    expect(h.km[cellAt(36, 18, 35, 75)]).toBeCloseTo(5);
    expect(h.cell[cellAt(36, 18, -35, 75)]).toBe(-1);
  });
  it('colours land only', () => {
    const px = weatherPixels(grid, h.cell, 'good', 1);
    const a = (lat: number, lon: number) => [...px.slice(cellAt(36, 18, lat, lon) * 4, cellAt(36, 18, lat, lon) * 4 + 4)];
    expect(a(35, 25)).toEqual([150, 255, 90, 255]);
    expect(a(-35, 25)).toEqual([0, 0, 0, 0]);
  });
  it('carries colours a little way over the sea, so a sharper coastline can cut them', () => {
    const px = new Uint8Array(6 * 3 * 4);
    px.set([10, 20, 30, 255], (1 * 6 + 0) * 4); // column 0: its neighbour to the west is column 5
    const out = bleed(px, 6, 3, 1);
    const at = (c: number, r: number) => [...out.slice((r * 6 + c) * 4, (r * 6 + c) * 4 + 4)];
    expect(at(5, 1)).toEqual([10, 20, 30, 255]);
    expect(at(1, 2)).toEqual([10, 20, 30, 255]);
    expect(at(2, 1)).toEqual([0, 0, 0, 0]);
    expect(at(0, 1)).toEqual([10, 20, 30, 255]);
    expect(px[5 * 4 + 6 * 4]).toBe(0); // the original is left alone
  });
  it('blends ramp colours and holds the ends', () => {
    expect(ramp(RAMPS.temp, -99)).toEqual([150, 90, 255]);
    expect(ramp(RAMPS.temp, 99)).toEqual([255, 30, 60]);
    expect(ramp([[0, 0, 0, 0], [10, 100, 50, 200]], 5)).toEqual([50, 25, 100]);
  });
  const spot = (id: string, lat: number, lon: number, wish = false, iso2 = id): Spot => ({ id, name: id, iso2, lat, lon, wish });
  it('lists what is good in a month, wishes first', () => {
    const all = [spot('mild', 35, 25), spot('peak', 35, 75), spot('desert', 15, 25, true), spot('sea', -50, 0)];
    expect(goodIn(all, grid, 1).map((s) => s.id)).toEqual(['desert', 'mild']);
    expect(goodIn(all, grid, 7).map((s) => s.id)).toEqual(['mild']);
  });
  it('does not let one country fill the list', () => {
    const many = ['a', 'b', 'c', 'd'].map((n) => spot(n, 35, 25, false, 'IN'));
    expect(goodIn(many, grid, 1).map((s) => s.id)).toEqual(['a', 'b']);
  });
});

describe('sun', () => {
  it('stands over the tropics at the solstices and the equator at an equinox', () => {
    expect(sunAt(new Date('2026-06-21T12:00:00Z')).lat).toBeCloseTo(23.4, 0);
    expect(sunAt(new Date('2026-12-21T12:00:00Z')).lat).toBeCloseTo(-23.4, 0);
    expect(Math.abs(sunAt(new Date('2026-03-20T14:46:00Z')).lat)).toBeLessThan(0.2);
  });
  it('is near Greenwich at noon and opposite at midnight', () => {
    expect(Math.abs(sunAt(new Date('2026-04-15T12:00:00Z')).lon)).toBeLessThan(1);
    expect(Math.abs(sunAt(new Date('2026-04-15T00:00:00Z')).lon)).toBeGreaterThan(179);
    expect(sunAt(new Date('2026-04-15T06:00:00Z')).lon).toBeCloseTo(90, 0);
  });
});
