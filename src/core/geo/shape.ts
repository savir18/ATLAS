/**
 * Compact text for outlines: each point is the step from the one before it, in 1/10,000 degree,
 * written like an "encoded polyline" (longitude first). Rings end with a space, polygons with a newline.
 * data-build/build_districts.mjs writes the same format.
 */
import type { MultiPolygon } from 'geojson';

const STEP = 1e4;

export function encodeShape(g: { coordinates: number[][][][] }): string {
  let out = '';
  const put = (v: number) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 32) {
      out += String.fromCharCode((32 | (n & 31)) + 63);
      n >>= 5;
    }
    out += String.fromCharCode(n + 63);
  };
  for (const poly of g.coordinates) {
    for (const ring of poly) {
      let [px, py] = [0, 0];
      for (const [lon, lat] of ring) {
        const [x, y] = [Math.round(lon * STEP), Math.round(lat * STEP)];
        put(x - px);
        put(y - py);
        [px, py] = [x, y];
      }
      out += ' ';
    }
    out += '\n';
  }
  return out;
}

export function decodeShape(s: string): MultiPolygon {
  const coordinates: [number, number][][][] = [];
  for (const poly of s.split('\n')) {
    if (!poly) continue;
    const rings: [number, number][][] = [];
    for (const text of poly.split(' ')) {
      if (!text) continue;
      const ring: [number, number][] = [];
      let i = 0;
      const get = () => {
        let v = 0;
        let shift = 0;
        let b: number;
        do {
          b = text.charCodeAt(i++) - 63;
          v |= (b & 31) << shift;
          shift += 5;
        } while (b >= 32 && i < text.length);
        return v & 1 ? ~(v >> 1) : v >> 1;
      };
      let [x, y] = [0, 0];
      while (i < text.length) {
        x += get();
        y += get();
        ring.push([x / STEP, y / STEP]);
      }
      rings.push(ring);
    }
    coordinates.push(rings);
  }
  return { type: 'MultiPolygon', coordinates };
}
