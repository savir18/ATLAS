/**
 * Typical weather by month, read from a bundled land grid (CHELSA averages, 1981-2010).
 * File: 'ATCL', u16 version 2, u16 rows, u16 cols, f32 step, f32 north, u32 n, then for the n land
 * cells: u32 index, i16 elevation, 12 x i8 day high and night low (half degrees), 12 x u8 rain (6 * sqrt(mm)).
 */
export interface Grid {
  rows: number;
  cols: number;
  step: number;
  north: number;
}
export interface ClimateGrid extends Grid {
  index: Uint32Array;
  elevation: Int16Array;
  hi: Int8Array;
  lo: Int8Array;
  rain: Uint8Array;
}
export interface MonthlyClimate {
  /** Average day high and night low in Celsius, and rain in millimetres, January first. */
  hi: number[];
  lo: number[];
  rain: number[];
  elevation: number;
  /** Degrees added because the place is higher or lower than its grid cell. */
  adjusted: number;
}

const HEAD = 22;
const NO_ELEVATION = -32768;
/** Air cools by about 6.5 degrees per kilometre of height. */
const LAPSE = 0.0065;

export function encodeClimate(g: Grid, cells: { index: number; elevation: number; hi: number[]; lo: number[]; rain: number[] }[]): ArrayBuffer {
  const n = cells.length;
  const sorted = [...cells].sort((a, b) => a.index - b.index);
  const buf = new ArrayBuffer(HEAD + n * 42);
  const v = new DataView(buf);
  [65, 84, 67, 76].forEach((b, i) => v.setUint8(i, b));
  v.setUint16(4, 2, true);
  v.setUint16(6, g.rows, true);
  v.setUint16(8, g.cols, true);
  v.setFloat32(10, g.step, true);
  v.setFloat32(14, g.north, true);
  v.setUint32(18, n, true);
  sorted.forEach((c, i) => {
    v.setUint32(HEAD + i * 4, c.index, true);
    v.setInt16(HEAD + n * 4 + i * 2, c.elevation, true);
    for (let m = 0; m < 12; m++) {
      v.setInt8(HEAD + n * 6 + i * 12 + m, Math.round(c.hi[m] * 2));
      v.setInt8(HEAD + n * 18 + i * 12 + m, Math.round(c.lo[m] * 2));
      v.setUint8(HEAD + n * 30 + i * 12 + m, Math.min(255, Math.round(6 * Math.sqrt(c.rain[m]))));
    }
  });
  return buf;
}

export function parseClimate(buf: ArrayBuffer): ClimateGrid {
  const v = new DataView(buf);
  if (buf.byteLength < HEAD || v.getUint32(0) !== 0x4154434c || v.getUint16(4, true) !== 2) throw new Error('not a climate file');
  const n = v.getUint32(18, true);
  if (buf.byteLength !== HEAD + n * 42) throw new Error('damaged climate file');
  // Copies, because the header leaves the numbers unaligned.
  const part = (from: number, len: number) => buf.slice(HEAD + from, HEAD + from + len);
  return {
    rows: v.getUint16(6, true), cols: v.getUint16(8, true), step: v.getFloat32(10, true), north: v.getFloat32(14, true),
    index: new Uint32Array(part(0, n * 4)), elevation: new Int16Array(part(n * 4, n * 2)),
    hi: new Int8Array(part(n * 6, n * 12)), lo: new Int8Array(part(n * 18, n * 12)), rain: new Uint8Array(part(n * 30, n * 12)),
  };
}

function find(a: Uint32Array, x: number): number {
  let lo = 0;
  let hi = a.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (a[m] === x) return m;
    if (a[m] < x) lo = m + 1;
    else hi = m - 1;
  }
  return -1;
}

/** Averages for a point; coastal points use the nearest land cell, up to two cells away. */
export function climateAt(c: ClimateGrid, lat: number, lon: number, elevation: number | null = null): MonthlyClimate | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const y = (c.north - lat) / c.step;
  const x = (lon + 180) / c.step;
  const row = Math.floor(y);
  const col = Math.floor(x);
  let best = -1;
  let bestD = Infinity;
  for (let dr = -2; dr <= 2; dr++) {
    const r = row + dr;
    if (r < 0 || r >= c.rows) continue;
    for (let dc = -2; dc <= 2; dc++) {
      const d = dr === 0 && dc === 0 ? -1 : (r + 0.5 - y) ** 2 + (col + dc + 0.5 - x) ** 2;
      if (d >= bestD) continue;
      const i = find(c.index, r * c.cols + ((((col + dc) % c.cols) + c.cols) % c.cols));
      if (i >= 0) {
        best = i;
        bestD = d;
      }
    }
  }
  if (best < 0) return null;
  const e = c.elevation[best];
  const adjusted = elevation !== null && e !== NO_ELEVATION ? (e - elevation) * LAPSE : 0;
  const months = <T>(f: (i: number) => T) => Array.from({ length: 12 }, (_, m) => f(best * 12 + m));
  return {
    hi: months((i) => c.hi[i] / 2 + adjusted), lo: months((i) => c.lo[i] / 2 + adjusted), rain: months((i) => (c.rain[i] / 6) ** 2),
    elevation: elevation ?? (e === NO_ELEVATION ? 0 : e), adjusted,
  };
}

// ---------- good months ----------
/** Day highs people usually find easy for walking around, and rain that still leaves most days dry. */
export const MILD = { min: 13, max: 34.5, rain: 140 };

function unease(hi: number, rain: number): number {
  return Math.max(0, hi - MILD.max) / 5 + Math.max(0, MILD.min - hi) / 5 + Math.max(0, rain - MILD.rain) / 60;
}
const penalty = (c: Pick<MonthlyClimate, 'hi' | 'rain'>, m: number): number => unease(c.hi[m], c.rain[m]);
/** 1 for a mild and fairly dry month, falling to 0 as it gets hot, cold or wet. */
export const comfort = (hi: number, rain: number): number => Math.max(0, 1 - unease(hi, rain) / 1.4);

/** Months (1-12) that are mild and fairly dry; if there are none, the up to four that come closest. */
export function pleasantMonths(c: MonthlyClimate): { months: number[]; ideal: boolean } {
  const p = Array.from({ length: 12 }, (_, m) => ({ m: m + 1, p: penalty(c, m) }));
  const good = p.filter((x) => x.p <= 0.05).map((x) => x.m);
  if (good.length) return { months: good, ideal: true };
  const min = Math.min(...p.map((x) => x.p));
  const near = p.filter((x) => x.p <= min + 0.5).sort((a, b) => a.p - b.p).slice(0, 4);
  return { months: near.map((x) => x.m).sort((a, b) => a - b), ideal: false };
}

/** [first, last] month pairs; a pair can run over the new year. */
export function monthSpans(months: number[]): [number, number][] {
  const s = [...new Set(months)].sort((a, b) => a - b);
  if (!s.length) return [];
  const out: [number, number][] = [];
  for (const m of s) {
    const last = out[out.length - 1];
    if (last && last[1] === m - 1) last[1] = m;
    else out.push([m, m]);
  }
  if (out.length > 1 && out[0][0] === 1 && out[out.length - 1][1] === 12) {
    const tail = out.pop()!;
    out[0] = [tail[0], out[0][1]];
  }
  return out;
}

/** Whether a month is extreme enough to mention while planning. */
export function notable(c: MonthlyClimate, month: number): 'hot' | 'cold' | 'wet' | null {
  const i = month - 1;
  if (c.hi[i] >= 38) return 'hot';
  if (c.rain[i] >= 200) return 'wet';
  if (c.hi[i] <= 0) return 'cold';
  return null;
}

/** Months that suit every stop of a trip; if there are none, those where the worst stop is least bad. */
export function bestTripMonths(stops: Pick<MonthlyClimate, 'hi' | 'rain'>[]): { months: number[]; ideal: boolean; score: number[] } {
  if (!stops.length) return { months: [], ideal: false, score: [] };
  const months = Array.from({ length: 12 }, (_, m) => m);
  const worst = months.map((m) => Math.max(...stops.map((c) => penalty(c, m))));
  const score = months.map((m) => Math.min(...stops.map((c) => comfort(c.hi[m], c.rain[m]))));
  const good = months.filter((m) => worst[m] <= 0.05);
  if (good.length) return { months: good.map((m) => m + 1), ideal: true, score };
  const min = Math.min(...worst);
  const near = months.filter((m) => worst[m] <= min + 0.5).sort((a, b) => worst[a] - worst[b]).slice(0, 4);
  return { months: near.map((m) => m + 1).sort((a, b) => a - b), ideal: false, score };
}
