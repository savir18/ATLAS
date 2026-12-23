import type { Position } from 'geojson';
import { describe, expect, it } from 'vitest';
import { bboxAround, haversineKm, wrapLon } from './distance';
import { locateIn, type Candidate } from './locate';

const square = (x0: number, y0: number, x1: number, y1: number, hole?: number[]): Candidate['geometry'] => ({
  type: 'Polygon',
  coordinates: [
    [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]],
    ...(hole ? [[[hole[0], hole[1]], [hole[2], hole[1]], [hole[2], hole[3]], [hole[0], hole[3]], [hole[0], hole[1]]]] : []),
  ],
});

describe('distance', () => {
  it('Delhi to London is about 6,700 km', () => {
    const d = haversineKm(28.6139, 77.209, 51.5074, -0.1278);
    expect(Math.abs(d - 6716) / 6716).toBeLessThan(0.01);
  });
  it('wraps longitude', () => {
    expect(wrapLon(190)).toBe(-170);
    expect(wrapLon(-181)).toBe(179);
  });
  it('widens bbox at high latitude', () => {
    const [x0, , x1] = bboxAround(70, 0, 25);
    expect(x1 - x0).toBeGreaterThan(1);
  });
});

describe('locate', () => {
  // South Africa with Lesotho as a hole, and Lesotho itself.
  const za: Candidate = { fid: 1, level: 'admin1', code: 'ZA', iso2: 'ZA', geometry: square(16, -35, 33, -22, [27, -30.7, 29.5, -28.5]) };
  const ls: Candidate = { fid: 2, level: 'admin1', code: 'LS', iso2: 'LS', geometry: square(27, -30.7, 29.5, -28.5) };
  const fiji: Candidate = {
    fid: 3, level: 'admin1', code: 'FJ', iso2: 'FJ',
    geometry: { type: 'MultiPolygon', coordinates: [square(177, -19, 180, -16).coordinates as Position[][], square(-180, -19, -178, -16).coordinates as Position[][]] },
  };
  it('finds an inland point', () => {
    expect(locateIn(25, -25, [za, ls])?.code).toBe('ZA');
  });
  it('respects enclaves', () => {
    expect(locateIn(28, -29.5, [za, ls])?.code).toBe('LS');
  });
  it('returns null in open ocean so the place still saves', () => {
    expect(locateIn(0, -40, [za, ls])).toBeNull();
  });
  it('handles both sides of the antimeridian', () => {
    expect(locateIn(179, -17, [fiji])?.code).toBe('FJ');
    expect(locateIn(-179, -17, [fiji])?.code).toBe('FJ');
  });
  it('resolves a point a few metres offshore', () => {
    expect(locateIn(33.0002, -25, [za])?.code).toBe('ZA');
  });
});
