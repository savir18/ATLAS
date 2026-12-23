/** Draws a travel poster as a standalone SVG string. Pure: geometry, statuses and colours in, markup out. */
import type { Geometry, Position } from 'geojson';

export type PosterFormat = 'landscape' | 'portrait' | 'square';
export const POSTER_SIZE: Record<PosterFormat, [number, number]> = { landscape: [1684, 1191], portrait: [1191, 1684], square: [1400, 1400] };

export interface PosterColors {
  bg: string;
  water: string;
  land: string;
  border: string;
  visited: string;
  partial: string;
  wishlist: string;
  text: string;
  muted: string;
  accent: string;
}
export interface PosterShape {
  geometry: Geometry;
  status: 'none' | 'visited' | 'partial' | 'wishlist';
}
export interface PosterInput {
  format: PosterFormat;
  title: string;
  subtitle: string;
  stats: { value: string; label: string }[];
  colors: PosterColors;
  /** Drawn first to last: countries, then regions on top. */
  countries: PosterShape[];
  regions: PosterShape[];
  routes: Position[][];
  pins: { lon: number; lat: number; visited: boolean }[];
  /** Null draws the whole world. */
  bbox: [number, number, number, number] | null;
}

const RAD = Math.PI / 180;

/** Natural Earth projection (Šavrič et al. polynomial). Returns unit-sphere x, y with y up. */
export function naturalEarth(lon: number, lat: number): [number, number] {
  const l = lon * RAD;
  const p = lat * RAD;
  const p2 = p * p;
  const p4 = p2 * p2;
  return [l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4))), p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))];
}

function mercator(lon: number, lat: number): [number, number] {
  const p = Math.max(-85, Math.min(85, lat)) * RAD;
  return [lon * RAD, Math.log(Math.tan(Math.PI / 4 + p / 2))];
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const r1 = (n: number) => Math.round(n * 10) / 10;

export function renderPoster(inp: PosterInput): string {
  const [W, H] = POSTER_SIZE[inp.format];
  const c = inp.colors;
  const m = Math.round(Math.min(W, H) * 0.055);
  const titleSize = Math.min(W * 0.055, (W - 2 * m) / Math.max(8, inp.title.length * 0.56));
  const top = m + titleSize * 1.15 + (inp.subtitle ? W * 0.026 : 0) + m * 0.5;
  const statsH = inp.stats.length ? Math.min(W, H) * 0.17 : 0;
  const box = { x: m, y: top, w: W - 2 * m, h: H - top - m - statsH };

  const world = !inp.bbox;
  const proj = world ? naturalEarth : mercator;
  const south = -58; // Antarctica is left out of the world view
  let x0: number, x1: number, y0: number, y1: number;
  if (world) {
    x0 = naturalEarth(-180, 0)[0];
    x1 = -x0;
    y0 = naturalEarth(0, south)[1];
    y1 = naturalEarth(0, 85)[1];
  } else {
    const [a, b, d, e] = inp.bbox!;
    [x0, y0] = mercator(a, b);
    [x1, y1] = mercator(d, e);
    const pad = Math.max(x1 - x0, y1 - y0, 0.001) * 0.05;
    x0 -= pad;
    x1 += pad;
    y0 -= pad;
    y1 += pad;
  }
  const k = Math.min(box.w / (x1 - x0), box.h / (y1 - y0));
  const mw = (x1 - x0) * k;
  const mh = (y1 - y0) * k;
  const ox = box.x + (box.w - mw) / 2;
  const oy = box.y + (box.h - mh) / 2;
  const pt = (lon: number, lat: number): [number, number] => {
    const [x, y] = proj(lon, lat);
    return [ox + (x - x0) * k, oy + mh - (y - y0) * k];
  };

  const ring = (pts: Position[], close: boolean): string => {
    let d = '';
    let px = NaN;
    let py = NaN;
    let n = 0;
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pt(pts[i][0], pts[i][1]);
      minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y);
      // Drop points closer than half a pixel: invisible, and most of the file size.
      if (n && i < pts.length - 1 && Math.abs(x - px) < 0.5 && Math.abs(y - py) < 0.5) continue;
      d += `${n ? 'L' : 'M'}${r1(x)} ${r1(y)}`;
      px = x;
      py = y;
      n++;
    }
    if (maxx < ox || minx > ox + mw || maxy < oy || miny > oy + mh) return '';
    if (close && maxx - minx < 0.6 && maxy - miny < 0.6) return '';
    return d + (close ? 'Z' : '');
  };
  const path = (g: Geometry): string => {
    if (g.type === 'Polygon') return g.coordinates.map((q) => ring(q, true)).join('');
    if (g.type === 'MultiPolygon') return g.coordinates.map((p) => p.map((q) => ring(q, true)).join('')).join('');
    return '';
  };
  const layer = (shapes: PosterShape[], skipNone: boolean, stroke: number): string => {
    const groups: Record<PosterShape['status'], string> = { none: '', wishlist: '', partial: '', visited: '' };
    for (const s of shapes) if (!(skipNone && s.status === 'none')) groups[s.status] += path(s.geometry);
    const fill = { none: c.land, wishlist: c.wishlist, partial: c.partial, visited: c.visited };
    return (['none', 'wishlist', 'partial', 'visited'] as const).filter((s) => groups[s]).map((s) => `<path d="${groups[s]}" fill="${fill[s]}" stroke="${c.border}" stroke-width="${stroke}" stroke-linejoin="round" fill-rule="evenodd"/>`).join('\n');
  };

  const clip = world ? worldOutline(pt, south) : `<rect x="${r1(ox)}" y="${r1(oy)}" width="${r1(mw)}" height="${r1(mh)}"/>`;
  const pinR = Math.min(W, H) * 0.0035;
  const font = `font-family="system-ui, 'Segoe UI', 'Noto Sans', 'Noto Sans Devanagari', sans-serif"`;
  const statW = (W - 2 * m) / Math.max(1, inp.stats.length);
  const statY = H - m - statsH * 0.36;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><clipPath id="m">${clip}</clipPath></defs>
<rect width="${W}" height="${H}" fill="${c.bg}"/>
<text x="${W / 2}" y="${r1(m + titleSize * 0.85)}" text-anchor="middle" ${font} font-size="${r1(titleSize)}" font-weight="700" fill="${c.text}">${esc(inp.title)}</text>
${inp.subtitle ? `<text x="${W / 2}" y="${r1(m + titleSize * 1.1 + W * 0.02)}" text-anchor="middle" ${font} font-size="${r1(W * 0.018)}" fill="${c.muted}">${esc(inp.subtitle)}</text>` : ''}
<g clip-path="url(#m)">
<rect x="${r1(ox)}" y="${r1(oy)}" width="${r1(mw)}" height="${r1(mh)}" fill="${c.water}"/>
${layer(inp.countries, false, 0.6)}
${layer(inp.regions, true, 0.35)}
${inp.routes.length ? `<path d="${inp.routes.map((q) => ring(q, false)).join('')}" fill="none" stroke="${c.accent}" stroke-width="${r1(pinR * 0.55)}" stroke-opacity="0.75" stroke-linecap="round"/>` : ''}
${inp.pins
  .map((p) => {
    const [x, y] = pt(p.lon, p.lat);
    return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r1(pinR)}" fill="${p.visited ? c.accent : c.wishlist}" stroke="${c.bg}" stroke-width="${r1(pinR * 0.35)}"/>`;
  })
  .join('')}
</g>
${inp.stats
  .map((s, i) => {
    const x = r1(m + statW * (i + 0.5));
    return `<text x="${x}" y="${r1(statY)}" text-anchor="middle" ${font} font-size="${r1(Math.min(statsH * 0.42, (statW * 1.55) / Math.max(4, s.value.length)))}" font-weight="700" fill="${c.text}">${esc(s.value)}</text><text x="${x}" y="${r1(statY + statsH * 0.29)}" text-anchor="middle" ${font} font-size="${r1(statsH * 0.21)}" fill="${c.muted}">${esc(s.label)}</text>`;
  })
  .join('\n')}
</svg>
`;
}

function worldOutline(pt: (lon: number, lat: number) => [number, number], south: number): string {
  const p: string[] = [];
  for (let lat = south; lat <= 85; lat += 2) p.push(pt(-180, lat).map(r1).join(' '));
  for (let lat = 85; lat >= south; lat -= 2) p.push(pt(180, lat).map(r1).join(' '));
  return `<path d="M${p.join('L')}Z"/>`;
}
