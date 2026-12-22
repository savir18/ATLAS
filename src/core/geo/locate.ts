import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { MultiPolygon, Polygon } from 'geojson';

export interface Candidate {
  fid: number;
  level: string;
  code: string;
  iso2: string | null;
  geometry: Polygon | MultiPolygon;
}

/**
 * Picks the region containing the point among bbox candidates.
 * Returns null in open sea. Holes (enclaves such as Lesotho) are respected
 * by the polygon test, so the enclosing region is not returned for them.
 */
export function locateIn(lon: number, lat: number, candidates: Candidate[]): Candidate | null {
  const pt: [number, number] = [lon, lat];
  for (const c of candidates) {
    if (booleanPointInPolygon(pt, c.geometry)) return c;
  }
  // Points exactly on a shared border or a few metres offshore: try the
  // same point nudged slightly, which resolves coast and border cases.
  const eps = 0.0005;
  for (const [dx, dy] of [[eps, 0], [-eps, 0], [0, eps], [0, -eps]]) {
    for (const c of candidates) {
      if (booleanPointInPolygon([lon + dx, lat + dy], c.geometry)) return c;
    }
  }
  return null;
}
