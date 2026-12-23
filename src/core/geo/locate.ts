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

/**
 * Nearest region edge within maxKm, for towns on islets and quays that the
 * 1:10m coastline leaves in the water (Tromsø, for example).
 */
export function nearestIn(lon: number, lat: number, candidates: Candidate[], maxKm: number): Candidate | null {
  const kx = 111.32 * Math.cos((lat * Math.PI) / 180);
  const ky = 110.57;
  let best: Candidate | null = null;
  let bestKm = maxKm;
  for (const c of candidates) {
    const polys = c.geometry.type === 'Polygon' ? [c.geometry.coordinates] : c.geometry.coordinates;
    for (const poly of polys)
      for (const ring of poly)
        for (let i = 1; i < ring.length; i++) {
          const ax = (ring[i - 1][0] - lon) * kx;
          const ay = (ring[i - 1][1] - lat) * ky;
          const dx = (ring[i][0] - lon) * kx - ax;
          const dy = (ring[i][1] - lat) * ky - ay;
          const len = dx * dx + dy * dy;
          const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
          const km = Math.hypot(ax + t * dx, ay + t * dy);
          if (km < bestKm) {
            bestKm = km;
            best = c;
          }
        }
  }
  return best;
}
