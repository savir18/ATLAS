/** Everything the hologram works out without drawing: grids, colours, the sun, and what is good in a month. */
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { climateAt, comfort, type ClimateGrid } from './climate';

export type Vec3 = [number, number, number];
const RAD = Math.PI / 180;

/** Unit sphere: longitude 0 faces +z, the north pole is +y. */
export function toVec(lat: number, lon: number, r = 1): Vec3 {
  const c = Math.cos(lat * RAD) * r;
  return [c * Math.sin(lon * RAD), Math.sin(lat * RAD) * r, c * Math.cos(lon * RAD)];
}
export function toLatLon([x, y, z]: Vec3): { lat: number; lon: number } {
  return { lat: Math.asin(Math.max(-1, Math.min(1, y / Math.hypot(x, y, z)))) / RAD, lon: Math.atan2(x, z) / RAD };
}

/** Which area covers each cell of a world grid (row 0 is the south): 0 for none, else the value given for it. */
export function rasterize(features: Feature<Polygon | MultiPolygon>[], value: (f: Feature<Polygon | MultiPolygon>, i: number) => number, cols: number, rows: number): Uint16Array {
  const out = new Uint16Array(cols * rows);
  const hits: number[][] = Array.from({ length: rows }, () => []);
  const x = (lon: number) => ((lon + 180) / 360) * cols - 0.5;
  const y = (lat: number) => ((lat + 90) / 180) * rows - 0.5;
  features.forEach((f, i) => {
    const v = value(f, i);
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      let lo = rows;
      let hi = -1;
      for (const ring of poly as Position[][])
        for (let k = 1; k < ring.length; k++) {
          const y0 = y(ring[k - 1][1]);
          const y1 = y(ring[k][1]);
          if (y0 === y1) continue;
          const x0 = x(ring[k - 1][0]);
          const slope = (x(ring[k][0]) - x0) / (y1 - y0);
          const from = Math.max(0, Math.ceil(Math.min(y0, y1)));
          const to = Math.min(rows - 1, Math.ceil(Math.max(y0, y1)) - 1);
          for (let r = from; r <= to; r++) hits[r].push(x0 + (r - y0) * slope);
          if (from <= to) {
            lo = Math.min(lo, from);
            hi = Math.max(hi, to);
          }
        }
      for (let r = lo; r <= hi; r++) {
        const h = hits[r].sort((a, b) => a - b);
        for (let k = 1; k < h.length; k += 2) out.fill(v, r * cols + Math.max(0, Math.ceil(h[k - 1])), r * cols + Math.min(cols, Math.floor(h[k]) + 1));
        hits[r] = [];
      }
    }
  });
  return out;
}

export function cellAt(cols: number, rows: number, lat: number, lon: number): number {
  const c = Math.floor((((lon + 180) / 360) % 1 + 1) % 1 * cols);
  return Math.max(0, Math.min(rows - 1, Math.floor(((lat + 90) / 180) * rows))) * cols + Math.min(cols - 1, c);
}

/** 1 inside the area, 0 outside, with a soft edge: the shape of a country that rises from the globe. */
export function softMask(ids: Uint16Array, wanted: number, cols: number, rows: number, passes = 2): Uint8Array {
  let a = Float32Array.from(ids, (v) => (v === wanted ? 1 : 0));
  for (let p = 0; p < passes; p++) {
    const b = new Float32Array(a.length);
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        let s = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) s += a[Math.max(0, Math.min(rows - 1, r + dr)) * cols + ((c + dc + cols) % cols)];
        b[r * cols + c] = s / 9;
      }
    a = b;
  }
  return Uint8Array.from(a, (v) => Math.round(v * 255));
}

/** The climate file's cells spread over a full grid with row 0 in the south; height in kilometres. */
export function heightGrid(c: ClimateGrid): { cols: number; rows: number; km: Float32Array; cell: Int32Array } {
  const cols = c.cols;
  const rows = Math.round(180 / c.step);
  const top = Math.round((90 - c.north) / c.step);
  const km = new Float32Array(cols * rows);
  const cell = new Int32Array(cols * rows).fill(-1);
  for (let i = 0; i < c.index.length; i++) {
    const at = (rows - 1 - top - Math.floor(c.index[i] / cols)) * cols + (c.index[i] % cols);
    if (at < 0 || at >= km.length) continue;
    cell[at] = i;
    km[at] = Math.max(0, c.elevation[i]) / 1000;
  }
  return { cols, rows, km, cell };
}

export type WeatherLayer = 'good' | 'temp' | 'rain';
type Stop = [number, number, number, number];
/** Colours on black: value, then red, green, blue. */
export const RAMPS: Record<WeatherLayer, Stop[]> = {
  good: [[0, 26, 40, 74], [0.45, 60, 70, 110], [0.75, 40, 190, 120], [1, 150, 255, 90]],
  temp: [[-35, 150, 90, 255], [-12, 60, 110, 255], [4, 40, 200, 255], [17, 60, 240, 130], [28, 255, 205, 50], [36, 255, 110, 30], [44, 255, 30, 60]],
  rain: [[0, 120, 78, 30], [25, 120, 120, 50], [70, 30, 170, 130], [160, 20, 140, 255], [320, 110, 90, 255], [600, 245, 190, 255]],
};
export function ramp(stops: Stop[], v: number): Vec3 {
  if (v <= stops[0][0]) return [stops[0][1], stops[0][2], stops[0][3]];
  for (let i = 1; i < stops.length; i++) {
    const [v1, ...b] = stops[i];
    if (v > v1) continue;
    const [v0, ...a] = stops[i - 1];
    const f = (v - v0) / (v1 - v0);
    return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * f) as Vec3;
  }
  const l = stops[stops.length - 1];
  return [l[1], l[2], l[3]];
}

/** RGBA for the whole grid in a month (1-12); sea stays empty. */
export function weatherPixels(c: ClimateGrid, cell: Int32Array, layer: WeatherLayer, month: number): Uint8Array<ArrayBuffer> {
  const px = new Uint8Array(cell.length * 4);
  for (let i = 0; i < cell.length; i++) {
    if (cell[i] < 0) continue;
    const k = cell[i] * 12 + month - 1;
    const hi = c.hi[k] / 2;
    const rain = (c.rain[k] / 6) ** 2;
    const [r, g, b] = ramp(RAMPS[layer], layer === 'temp' ? (hi + c.lo[k] / 2) / 2 : layer === 'rain' ? rain : comfort(hi, rain));
    px[i * 4] = r;
    px[i * 4 + 1] = g;
    px[i * 4 + 2] = b;
    px[i * 4 + 3] = 255;
  }
  return px;
}

/** Fills empty cells next to coloured ones with their average, `steps` cells deep. Wraps round the date line. */
export function bleed(px: Uint8Array<ArrayBuffer>, cols: number, rows: number, steps = 3): Uint8Array<ArrayBuffer> {
  let from = px;
  for (let s = 0; s < steps; s++) {
    const to = from.slice();
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const i = (r * cols + c) * 4;
        if (from[i + 3]) continue;
        let n = 0, red = 0, green = 0, blue = 0;
        for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++)
          for (let d = -1; d <= 1; d++) {
            const j = (y * cols + ((c + d + cols) % cols)) * 4;
            if (!from[j + 3]) continue;
            n++; red += from[j]; green += from[j + 1]; blue += from[j + 2];
          }
        if (n) to.set([red / n, green / n, blue / n, 255], i);
      }
    from = to;
  }
  return from;
}

export interface Spot {
  id: string;
  name: string;
  iso2: string | null;
  lat: number;
  lon: number;
  wish: boolean;
}
export interface GoodSpot extends Spot {
  score: number;
  hi: number;
  rain: number;
}
/** Places with easy weather in a month: wished-for ones first, then the best, at most `perCountry` from one country. */
export function goodIn(spots: Spot[], c: ClimateGrid, month: number, limit = 12, perCountry = 2): GoodSpot[] {
  const rated: GoodSpot[] = [];
  for (const s of spots) {
    const w = climateAt(c, s.lat, s.lon);
    if (!w) continue;
    const hi = w.hi[month - 1];
    const rain = w.rain[month - 1];
    const score = comfort(hi, rain);
    if (score >= 0.9) rated.push({ ...s, score, hi, rain });
  }
  // Among equally easy places, prefer days near 24 degrees and little rain.
  const fine = (s: GoodSpot) => Math.abs(s.hi - 24) + s.rain / 15;
  rated.sort((a, b) => Number(b.wish) - Number(a.wish) || fine(a) - fine(b) || a.name.localeCompare(b.name));
  const used = new Map<string, number>();
  const out: GoodSpot[] = [];
  for (const s of rated) {
    const n = used.get(s.iso2 ?? '') ?? 0;
    if (!s.wish && n >= perCountry) continue;
    used.set(s.iso2 ?? '', n + 1);
    out.push(s);
    if (out.length === limit) break;
  }
  return out;
}

/** Where the sun is overhead (good to about half a degree). */
export function sunAt(when: Date): { lat: number; lon: number } {
  const d = when.getTime() / 86_400_000 - 10957.5; // days since noon, 1 January 2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)) / RAD;
  const sidereal = 280.46061837 + 360.98564736629 * d;
  const wrap = (x: number) => ((((x + 180) % 360) + 360) % 360) - 180;
  return { lat: Math.asin(Math.sin(e) * Math.sin(l)) / RAD, lon: wrap(ra - sidereal) };
}
