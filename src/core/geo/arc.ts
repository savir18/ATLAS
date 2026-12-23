/**
 * Great-circle arcs sampled to N points and split at the antimeridian, so the
 * same geometry is right in Mercator and on the globe.
 */
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export type LonLat = [number, number];

/** Points along the great circle from a to b, inclusive. */
export function greatCirclePoints(a: LonLat, b: LonLat, n = 64): LonLat[] {
  const [lon1, lat1] = [rad(a[0]), rad(a[1])];
  const [lon2, lat2] = [rad(b[0]), rad(b[1])];
  // Rounding can push the value a hair past 1 for opposite points, and asin would give NaN.
  const d = 2 * Math.asin(Math.min(1, Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2)));
  if (d < 1e-9) return [a, b];
  // Exactly opposite points have no single shortest path: lean very slightly to pick one.
  if (Math.PI - d < 1e-6) return [...greatCirclePoints(a, [b[0] > 0 ? b[0] - 0.01 : b[0] + 0.01, b[1] > 0 ? b[1] - 0.01 : b[1] + 0.01], n).slice(0, -1), b];
  const out: LonLat[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const A = Math.sin((1 - f) * d) / Math.sin(d);
    const B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
    const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);
    out.push([deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))]);
  }
  return out;
}

/** Splits a polyline wherever it jumps across ±180°, interpolating the crossing. */
export function splitAntimeridian(points: LonLat[]): LonLat[][] {
  const parts: LonLat[][] = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (Math.abs(x1 - x0) > 180) {
      const east = x0 > 0;
      const x1u = east ? x1 + 360 : x1 - 360;
      const edge = east ? 180 : -180;
      const t = x1u === x0 ? 0 : (edge - x0) / (x1u - x0); // 180 to -180 is the same meridian
      const yc = y0 + t * (y1 - y0);
      parts[parts.length - 1].push([edge, yc]);
      parts.push([[-edge, yc], points[i]]);
    } else parts[parts.length - 1].push(points[i]);
  }
  return parts;
}

export function arcGeometry(a: LonLat, b: LonLat, n = 64): { type: 'MultiLineString'; coordinates: LonLat[][] } {
  return { type: 'MultiLineString', coordinates: splitAntimeridian(greatCirclePoints(a, b, n)) };
}

/** A gently curved line for surface modes (train, road...): offset midpoint, then a quadratic curve. */
export function curvedLine(a: LonLat, b: LonLat, bend = 0.12, n = 24): { type: 'MultiLineString'; coordinates: LonLat[][] } {
  let [bx] = b;
  if (Math.abs(bx - a[0]) > 180) bx += bx < a[0] ? 360 : -360;
  const mx = (a[0] + bx) / 2;
  const my = (a[1] + b[1]) / 2;
  const dx = bx - a[0];
  const dy = b[1] - a[1];
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  const pts: LonLat[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = (1 - t) ** 2 * a[0] + 2 * (1 - t) * t * cx + t * t * bx;
    const y = (1 - t) ** 2 * a[1] + 2 * (1 - t) * t * cy + t * t * b[1];
    pts.push([((((x + 180) % 360) + 360) % 360) - 180, y]);
  }
  return { type: 'MultiLineString', coordinates: splitAntimeridian(pts) };
}
