/** Lays out a trip itinerary on canvas pages and turns them into a PDF. */
import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { buildPdf, type PdfPage, type PdfText } from '../core/pdf';
import type { Itinerary } from '../core/tripTools';
import { assetBase } from '../data/bridge';

export interface PdfLabels {
  packing: string;
  made: string;
  page: (n: number, total: number) => string;
}
export interface PackGroup {
  category: string;
  items: { name: string; qty: number; packed: boolean }[];
}

const SCALE = 200 / 72;
const MARGIN = 48;
const INK = '#1f2a30';
const SOFT = '#5a666c';
const ACCENT = '#12708f';
const FONT = "system-ui, 'Segoe UI', 'Noto Sans', 'Noto Sans Devanagari', 'Nirmala UI', sans-serif";

/** Breaks at spaces, and inside words only when a single word is wider than the line. */
export function wrap(text: string, width: number, measure: (s: string) => number): string[] {
  const out: string[] = [];
  const graphemes = (s: string) => ('Segmenter' in Intl ? [...new Intl.Segmenter().segment(s)].map((x) => x.segment) : [...s]);
  for (const para of text.split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (measure(next) <= width) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = '';
      if (measure(word) <= width) line = word;
      else
        for (const g of graphemes(word)) {
          if (line && measure(line + g) > width) {
            out.push(line);
            line = '';
          }
          line += g;
        }
    }
    out.push(line);
  }
  return out;
}

class Sheets {
  pages: { canvas: HTMLCanvasElement; text: PdfText[] }[] = [];
  g!: CanvasRenderingContext2D;
  y = 0;
  constructor(readonly w: number, readonly h: number) {
    this.add();
  }
  add(): void {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(this.w * SCALE);
    canvas.height = Math.round(this.h * SCALE);
    this.g = canvas.getContext('2d')!;
    this.g.scale(SCALE, SCALE);
    this.g.fillStyle = '#fff';
    this.g.fillRect(0, 0, this.w, this.h);
    this.pages.push({ canvas, text: [] });
    this.y = MARGIN;
  }
  /** Starts a new page unless `height` still fits above the footer. */
  room(height: number): void {
    if (this.y + height > this.h - MARGIN - 18 && this.y > MARGIN) this.add();
  }
  font(size: number, weight = 400): void {
    this.g.font = `${weight} ${size}px ${FONT}`;
  }
  text(str: string, x: number, y: number, size: number, color = INK, weight = 400, page = this.pages.length - 1): void {
    if (!str) return;
    const g = this.pages[page].canvas.getContext('2d')!;
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.fillText(str, x, y);
    this.pages[page].text.push({ x, y, size, width: g.measureText(str).width, str });
  }
  lines(str: string, size: number, width: number, weight = 400): string[] {
    this.font(size, weight);
    return wrap(str, width, (s) => this.g.measureText(s).width);
  }
  block(str: string, x: number, size: number, width: number, color = INK, weight = 400): void {
    for (const l of this.lines(str, size, width, weight)) {
      this.room(size * 1.45);
      this.y += size * 1.05;
      this.text(l, x, this.y, size, color, weight);
      this.y += size * 0.4;
    }
  }
}

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-80, Math.min(84, lat)) * Math.PI) / 360)) * (180 / Math.PI);

function routeMap(s: Sheets, land: FeatureCollection<Polygon | MultiPolygon>, t: Itinerary): void {
  const stops = t.stops.map((x, i) => ({ ...x, n: i + 1 })).filter((x) => x.lat !== null && x.lon !== null);
  if (!stops.length) return;
  // Follow the short way round, so a Pacific trip is not drawn across the whole world.
  const lons = [stops[0].lon!];
  for (let i = 1; i < stops.length; i++) lons.push(lons[i - 1] + ((((stops[i].lon! - lons[i - 1]) % 360) + 540) % 360) - 180);
  const ys = stops.map((x) => mercY(x.lat!));
  const w = s.w - 2 * MARGIN;
  const h = 190;
  const cx = (Math.min(...lons) + Math.max(...lons)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const k = Math.min((w - 70) / Math.max(4, Math.max(...lons) - Math.min(...lons)), (h - 56) / Math.max(2, Math.max(...ys) - Math.min(...ys)));
  const px = (lon: number) => MARGIN + w / 2 + (lon - cx) * k;
  const py = (y: number) => top + h / 2 - (y - cy) * k;
  const top = s.y;
  const g = s.g;
  g.save();
  g.beginPath();
  g.roundRect(MARGIN, top, w, h, 8);
  g.clip();
  g.fillStyle = '#d5e6ee';
  g.fillRect(MARGIN, top, w, h);
  g.fillStyle = '#f6f3ea';
  g.strokeStyle = '#b3aa98';
  g.lineWidth = 0.6;
  for (const f of land.features)
    for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
      for (const off of [-360, 0, 360]) {
        const x0 = px(Math.min(...poly[0].map((p) => p[0])) + off);
        const x1 = px(Math.max(...poly[0].map((p) => p[0])) + off);
        if (x1 < MARGIN || x0 > MARGIN + w) continue;
        g.beginPath();
        for (const ring of poly) {
          ring.forEach(([lon, lat], i) => (i ? g.lineTo(px(lon + off), py(mercY(lat))) : g.moveTo(px(lon + off), py(mercY(lat)))));
          g.closePath();
        }
        g.fill('evenodd');
        g.stroke();
      }
  g.strokeStyle = ACCENT;
  g.lineWidth = 1.8;
  g.beginPath();
  stops.forEach((_, i) => (i ? g.lineTo(px(lons[i]), py(ys[i])) : g.moveTo(px(lons[i]), py(ys[i]))));
  g.stroke();
  g.textAlign = 'center';
  // Last to first, so that the first stop stays on top where numbers overlap.
  [...stops.keys()].reverse().forEach((i) => {
    g.beginPath();
    g.arc(px(lons[i]), py(ys[i]), 8, 0, 7);
    g.fillStyle = ACCENT;
    g.fill();
    g.strokeStyle = '#fff';
    g.lineWidth = 1.5;
    g.stroke();
    s.font(9, 700);
    g.fillStyle = '#fff';
    g.fillText(String(stops[i].n), px(lons[i]), py(ys[i]) + 3.2);
  });
  g.restore();
  s.y += h + 20;
}

export async function itineraryPdf(t: Itinerary, packing: PackGroup[], labels: PdfLabels, letter: boolean): Promise<Blob> {
  const s = letter ? new Sheets(612, 792) : new Sheets(595, 842);
  const w = s.w - 2 * MARGIN;
  s.block(t.name, MARGIN, 24, w, INK, 700);
  if (t.dates) s.block(t.dates, MARGIN, 12, w, SOFT);
  s.y += 8;
  if (t.notes) {
    s.block(t.notes, MARGIN, 11, w);
    s.y += 8;
  }
  try {
    const land = (await (await fetch(`${assetBase()}/data/admin0.geojson`)).json()) as FeatureCollection<Polygon | MultiPolygon>;
    s.room(210);
    routeMap(s, land, t);
  } catch {
    /* the list is still complete without the little map */
  }
  const x = MARGIN + 34;
  t.stops.forEach((stop, i) => {
    s.room(64);
    const y0 = s.y;
    s.g.beginPath();
    s.g.arc(MARGIN + 11, y0 + 10, 11, 0, 7);
    s.g.fillStyle = ACCENT;
    s.g.fill();
    s.font(10, 700);
    s.g.fillStyle = '#fff';
    s.g.textAlign = 'center';
    s.g.fillText(String(i + 1), MARGIN + 11, y0 + 13.6);
    s.g.textAlign = 'left';
    s.block(stop.name, x, 14, w - 34, INK, 700);
    if (stop.country) s.block(stop.country, x, 10, w - 34, SOFT);
    if (stop.arrive) s.block(stop.depart && stop.depart !== stop.arrive ? `${stop.arrive} – ${stop.depart}` : stop.arrive, x, 11, w - 34, INK, 600);
    if (stop.notes) s.block(stop.notes, x, 11, w - 34);
    if (stop.leg && i < t.stops.length - 1) {
      s.y += 3;
      s.block(`↓ ${stop.leg.label} · ${stop.leg.distance} · ${stop.leg.duration}`, x, 10, w - 34, SOFT);
    }
    s.y += 12;
  });
  if (packing.length) {
    s.room(80);
    s.block(labels.packing, MARGIN, 15, w, INK, 700);
    s.y += 4;
    for (const group of packing) {
      s.room(44);
      s.block(group.category, MARGIN, 11, w, SOFT, 700);
      const col = w / 2;
      for (let i = 0; i < group.items.length; i += 2) {
        const pair = group.items.slice(i, i + 2).map((it) => ({ it, lines: s.lines(`${it.name}${it.qty > 1 ? ` × ${it.qty}` : ''}`, 11, col - 26) }));
        const rows = Math.max(...pair.map((p) => p.lines.length));
        s.room(rows * 16);
        pair.forEach(({ it, lines }, c) => {
          const bx = MARGIN + c * col;
          s.g.strokeStyle = SOFT;
          s.g.lineWidth = 1;
          s.g.strokeRect(bx + 0.5, s.y + 3, 9, 9);
          if (it.packed) {
            s.g.strokeStyle = ACCENT;
            s.g.lineWidth = 1.8;
            s.g.beginPath();
            s.g.moveTo(bx + 2.2, s.y + 7.6);
            s.g.lineTo(bx + 4.4, s.y + 10);
            s.g.lineTo(bx + 8.4, s.y + 4.6);
            s.g.stroke();
          }
          lines.forEach((l, k) => s.text(l, bx + 17, s.y + 11.5 + k * 16, 11));
        });
        s.y += rows * 16;
      }
      s.y += 8;
    }
  }
  const total = s.pages.length;
  const foot = s.lines(labels.made, 8.5, w - 60)[0];
  for (let p = 0; p < total; p++) {
    s.text(foot, MARGIN, s.h - MARGIN + 14, 8.5, SOFT, 400, p);
    s.text(labels.page(p + 1, total), s.w - MARGIN - 46, s.h - MARGIN + 14, 8.5, SOFT, 400, p);
  }
  const pages: PdfPage[] = [];
  for (const p of s.pages) {
    const blob = await new Promise<Blob>((ok, no) => p.canvas.toBlob((b) => (b ? ok(b) : no(new Error('could not draw the page'))), 'image/jpeg', 0.9));
    pages.push({ width: s.w, height: s.h, jpeg: new Uint8Array(await blob.arrayBuffer()), pxWidth: p.canvas.width, pxHeight: p.canvas.height, text: p.text });
  }
  return new Blob([buildPdf({ title: t.name, pages })], { type: 'application/pdf' });
}
