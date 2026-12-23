/**
 * GPX pipeline as pure steps: parse -> clean -> smooth -> stats -> simplify.
 * No DOM: a small tolerant XML scanner, so it runs in tests and workers alike.
 */
import { haversineKm } from '../geo/distance';
import { PARAMS } from './params';

export interface TrackPoint {
  lat: number;
  lon: number;
  ele: number | null;
  time: number | null; // epoch ms
}

export interface Waypoint {
  lat: number;
  lon: number;
  ele: number | null;
  name: string | null;
  type: string | null;
}

export interface ParsedGpx {
  name: string | null;
  segments: TrackPoint[][];
  waypoints: Waypoint[];
}

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`).exec(tag);
  return m ? m[1] : null;
}

function child(body: string, name: string): string | null {
  const m = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${name}>`).exec(body);
  return m ? decode(m[1].trim()) : null;
}

function decode(s: string): string {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

function point(tag: string, body: string): TrackPoint | null {
  const lat = Number(attr(tag, 'lat'));
  const lon = Number(attr(tag, 'lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const e = child(body, 'ele');
  const t = child(body, 'time');
  const ele = e !== null && e !== '' && Number.isFinite(Number(e)) ? Number(e) : null;
  const time = t ? Date.parse(t) : NaN;
  return { lat, lon, ele, time: Number.isFinite(time) ? time : null };
}

/** Parses tracks (each trkseg is a segment), routes (one segment each) and waypoints. */
export function parseGpx(xml: string): ParsedGpx {
  if (!/<gpx[\s>]/i.test(xml)) throw new Error('not a GPX file');
  const segments: TrackPoint[][] = [];
  const ptRe = /<(trkpt|rtept)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
  const segRe = /<trkseg\b[^>]*>([\s\S]*?)<\/trkseg>/g;
  for (const seg of xml.matchAll(segRe)) {
    const pts: TrackPoint[] = [];
    for (const m of seg[1].matchAll(ptRe)) {
      const p = point(m[2], m[3] ?? '');
      if (p) pts.push(p);
    }
    if (pts.length) segments.push(pts);
  }
  for (const rte of xml.matchAll(/<rte\b[^>]*>([\s\S]*?)<\/rte>/g)) {
    const pts: TrackPoint[] = [];
    for (const m of rte[1].matchAll(ptRe)) {
      const p = point(m[2], m[3] ?? '');
      if (p) pts.push(p);
    }
    if (pts.length) segments.push(pts);
  }
  const waypoints: Waypoint[] = [];
  for (const m of xml.matchAll(/<wpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wpt>)/g)) {
    const p = point(m[1], m[2] ?? '');
    if (p) waypoints.push({ lat: p.lat, lon: p.lon, ele: p.ele, name: child(m[2] ?? '', 'name'), type: child(m[2] ?? '', 'type') });
  }
  const trk = /<trk\b[^>]*>([\s\S]*?)<\/trk>/.exec(xml);
  const meta = /<metadata\b[^>]*>([\s\S]*?)<\/metadata>/.exec(xml);
  const name = (trk && child(trk[1].split(/<trkseg/)[0], 'name')) || (meta && child(meta[1], 'name')) || null;
  return { name, segments, waypoints };
}

const metres = (a: TrackPoint, b: TrackPoint) => haversineKm(a.lat, a.lon, b.lat, b.lon) * 1000;

/** Drops duplicates and GPS spikes. */
export function clean(seg: TrackPoint[], p = PARAMS): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (let i = 0; i < seg.length; i++) {
    const cur = seg[i];
    const prev = out[out.length - 1];
    if (prev) {
      const d = metres(prev, cur);
      if (d < p.minStepM && (cur.time === null || prev.time === null || cur.time - prev.time < 60_000)) continue;
      if (cur.time !== null && prev.time !== null && cur.time > prev.time) {
        const kmh = d / 1000 / ((cur.time - prev.time) / 3_600_000);
        if (kmh > p.spikeKmh) continue;
      } else if (cur.time === null) {
        // Out-and-back jump: far from the previous point while the next point is close to the previous.
        const next = seg[i + 1];
        if (next && d > p.spikeJumpM && metres(prev, next) < d / 4) continue;
      }
    }
    out.push(cur);
  }
  return out;
}

/** Centred moving average of elevation; points without elevation stay null. */
export function smoothElevation(seg: TrackPoint[], window = PARAMS.smoothWindow): TrackPoint[] {
  const half = Math.floor(window / 2);
  return seg.map((pt, i) => {
    if (pt.ele === null) return pt;
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(seg.length - 1, i + half); j++) {
      if (seg[j].ele !== null) {
        sum += seg[j].ele!;
        n++;
      }
    }
    return { ...pt, ele: sum / n };
  });
}

export interface TrackStats {
  distanceKm: number;
  ascentM: number | null;
  descentM: number | null;
  minEleM: number | null;
  maxEleM: number | null;
  durationS: number | null;
  movingTimeS: number | null;
  avgSpeedKmh: number | null;
  start: number | null;
  end: number | null;
  points: number;
}

/** Stats over all segments. Gaps between segments add no distance. */
export function computeStats(segments: TrackPoint[][], p = PARAMS): TrackStats {
  let dist = 0;
  let asc = 0;
  let desc = 0;
  let hasEle = false;
  let minE = Infinity;
  let maxE = -Infinity;
  let moving = 0;
  let hasTime = false;
  let start: number | null = null;
  let end: number | null = null;
  let points = 0;
  for (const seg of segments) {
    let anchor: number | null = null;
    for (let i = 0; i < seg.length; i++) {
      const pt = seg[i];
      points++;
      if (pt.ele !== null) {
        hasEle = true;
        minE = Math.min(minE, pt.ele);
        maxE = Math.max(maxE, pt.ele);
        if (anchor === null) anchor = pt.ele;
        else if (pt.ele - anchor >= p.climbThresholdM) {
          asc += pt.ele - anchor;
          anchor = pt.ele;
        } else if (anchor - pt.ele >= p.climbThresholdM) {
          desc += anchor - pt.ele;
          anchor = pt.ele;
        }
      }
      if (pt.time !== null) {
        hasTime = true;
        if (start === null || pt.time < start) start = pt.time;
        if (end === null || pt.time > end) end = pt.time;
      }
      if (i > 0) {
        const d = metres(seg[i - 1], pt);
        dist += d;
        const a = seg[i - 1].time;
        if (a !== null && pt.time !== null && pt.time > a) {
          const kmh = d / 1000 / ((pt.time - a) / 3_600_000);
          if (kmh >= p.movingKmh) moving += (pt.time - a) / 1000;
        }
      }
    }
  }
  const km = dist / 1000;
  return {
    distanceKm: Math.round(km * 1000) / 1000,
    ascentM: hasEle ? Math.round(asc) : null,
    descentM: hasEle ? Math.round(desc) : null,
    minEleM: hasEle ? Math.round(minE) : null,
    maxEleM: hasEle ? Math.round(maxE) : null,
    durationS: hasTime && start !== null && end !== null ? (end - start) / 1000 : null,
    movingTimeS: hasTime ? Math.round(moving) : null,
    avgSpeedKmh: hasTime && moving > 0 ? Math.round((km / (moving / 3600)) * 10) / 10 : null,
    start, end, points,
  };
}

/** Douglas-Peucker on a local equirectangular projection (iterative, no recursion limits). */
export function simplify(seg: TrackPoint[], toleranceM = PARAMS.simplifyM): TrackPoint[] {
  if (seg.length < 3) return seg;
  const lat0 = (seg[0].lat * Math.PI) / 180;
  const kx = 111_320 * Math.cos(lat0);
  const ky = 110_540;
  const xs = seg.map((p) => p.lon * kx);
  const ys = seg.map((p) => p.lat * ky);
  const keep = new Uint8Array(seg.length);
  keep[0] = keep[seg.length - 1] = 1;
  const stack: [number, number][] = [[0, seg.length - 1]];
  const tol2 = toleranceM * toleranceM;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let maxD = 0;
    let idx = -1;
    const dx = xs[b] - xs[a];
    const dy = ys[b] - ys[a];
    const len2 = dx * dx + dy * dy || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((xs[i] - xs[a]) * dx + (ys[i] - ys[a]) * dy) / len2));
      const ex = xs[a] + t * dx - xs[i];
      const ey = ys[a] + t * dy - ys[i];
      const d2 = ex * ex + ey * ey;
      if (d2 > maxD) {
        maxD = d2;
        idx = i;
      }
    }
    if (idx >= 0 && maxD > tol2) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return seg.filter((_, i) => keep[i]);
}

export interface ProcessedTrack {
  name: string | null;
  segments: TrackPoint[][]; // cleaned and smoothed, full detail
  display: TrackPoint[][]; // simplified
  stats: TrackStats;
  waypoints: Waypoint[];
}

export function processGpx(xml: string, p = PARAMS): ProcessedTrack {
  const parsed = parseGpx(xml);
  const segments = parsed.segments.map((s) => smoothElevation(clean(s, p), p.smoothWindow)).filter((s) => s.length > 0);
  if (!segments.length && !parsed.waypoints.length) throw new Error('the file has no track points');
  return { name: parsed.name, segments, display: segments.map((s) => simplify(s, p.simplifyM)), stats: computeStats(segments, p), waypoints: parsed.waypoints };
}

/** Distance-vs-elevation series for the profile chart, over all segments. */
export function profile(segments: TrackPoint[][], maxPoints = 1500): { km: number[]; ele: (number | null)[]; lat: number[]; lon: number[] } {
  const km: number[] = [];
  const ele: (number | null)[] = [];
  const lat: number[] = [];
  const lon: number[] = [];
  let d = 0;
  const total = segments.reduce((n, s) => n + s.length, 0);
  const every = Math.max(1, Math.ceil(total / maxPoints));
  let k = 0;
  for (const seg of segments) {
    for (let i = 0; i < seg.length; i++) {
      if (i > 0) d += metres(seg[i - 1], seg[i]) / 1000;
      if (k++ % every === 0 || i === seg.length - 1) {
        km.push(d);
        ele.push(seg[i].ele);
        lat.push(seg[i].lat);
        lon.push(seg[i].lon);
      }
    }
  }
  return { km, ele, lat, lon };
}

/** Peaks the track passes: within radiusM horizontally and verticalM of the track's elevation there. */
export function detectPeaks<T extends { lat: number; lon: number; elevation_m: number | null }>(segments: TrackPoint[][], peaks: T[], p = PARAMS): { peak: T; distanceM: number; trackEleM: number | null }[] {
  const out: { peak: T; distanceM: number; trackEleM: number | null }[] = [];
  for (const pk of peaks) {
    let best = Infinity;
    let bestEle: number | null = null;
    for (const seg of segments) {
      for (const pt of seg) {
        const d = haversineKm(pt.lat, pt.lon, pk.lat, pk.lon) * 1000;
        if (d < best) {
          best = d;
          bestEle = pt.ele;
        }
      }
    }
    if (best > p.peakRadiusM) continue;
    if (pk.elevation_m !== null && bestEle !== null && Math.abs(pk.elevation_m - bestEle) > p.peakVerticalM) continue;
    out.push({ peak: pk, distanceM: Math.round(best), trackEleM: bestEle === null ? null : Math.round(bestEle) });
  }
  return out.sort((a, b) => a.distanceM - b.distanceM);
}

export function trackBbox(segments: TrackPoint[][]): [number, number, number, number] | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of segments) for (const p of s) {
    x0 = Math.min(x0, p.lon); y0 = Math.min(y0, p.lat); x1 = Math.max(x1, p.lon); y1 = Math.max(y1, p.lat);
  }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : null;
}
