/** The map used in games: the app's own style without your places, coloured by right and wrong answers. */
import * as maplibregl from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import type { LayerSpecification } from 'maplibre-gl';
import { arcGeometry } from '../core/geo/arc';
import type { ThemeDef } from '../themes';
import { buildStyle, enlarge } from './style';

export type Mark = 'right' | 'wrong' | 'near' | 'missed';
export interface Pick {
  lat: number;
  lon: number;
  iso2: string | null;
  region: string | null;
}
export interface GameMapOptions {
  container: HTMLElement;
  env: { base: string; basemap: { maxzoom: number } | null; transformRequest?: maplibregl.RequestTransformFunction };
  theme: ThemeDef;
  globe: boolean;
  /** Place names on the map: a help for guessing, a giveaway for finding. */
  labels: boolean;
  /** Small countries get a ring to click on. */
  tiny: { fid: number; iso2: string; lat: number; lon: number }[];
  view: { center: [number, number]; zoom: number };
  textScale?: number;
  onPick: (p: Pick) => void;
}

const COLOURS: Record<Mark, string> = { right: '#1f9d61', wrong: '#d1495b', near: '#e3a02b', missed: '#7a6ff0' };
const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };

export class GameMap {
  readonly map: maplibregl.Map;
  private marks = new Map<string, Mark>();
  private ready = false;
  private queue: (() => void)[] = [];

  constructor(private o: GameMapOptions) {
    const style = buildStyle({ theme: o.theme, base: o.env.base, basemap: o.env.basemap, mode: 'explore', globe: o.globe, dem: null, textScale: o.textScale });
    const state = ['coalesce', ['feature-state', 'g'], 'none'];
    const fill = ['match', state, ...Object.entries(COLOURS).flat(), 'rgba(0,0,0,0)'];
    const drop = /^(pins|trip|trek|peaks|scratch|heat|admin\d-selected)/;
    const layers = (style.layers as LayerSpecification[])
      .filter((l) => !drop.test(l.id) && (o.labels || l.type !== 'symbol') && (o.labels || !l.id.startsWith('roads')))
      .map((l) => (l.id === 'admin0-fill' || l.id === 'admin1-fill' ? ({ ...l, paint: { 'fill-color': fill, 'fill-opacity': 0.72 } } as LayerSpecification) : l));
    for (const id of ['pins', 'trip-lines', 'treks', 'peaks', 'trek-hover', 'trip-stops']) delete style.sources[id];
    style.sources['g-line'] = { type: 'geojson', data: empty };
    style.sources['g-points'] = { type: 'geojson', data: empty };
    style.sources['g-tiny'] = {
      type: 'geojson', promoteId: 'fid',
      data: { type: 'FeatureCollection', features: o.tiny.map((c) => ({ type: 'Feature', properties: { fid: c.fid, iso2: c.iso2 }, geometry: { type: 'Point', coordinates: [c.lon, c.lat] } })) },
    };
    const dark = o.theme.map.label;
    layers.push(
      { id: 'g-tiny', type: 'circle', source: 'g-tiny', maxzoom: 7, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4.5, 6, 11], 'circle-color': ['match', state, ...Object.entries(COLOURS).flat(), 'rgba(127,127,127,0.12)'] as never, 'circle-stroke-color': dark, 'circle-stroke-width': 1.1, 'circle-stroke-opacity': 0.75 } },
      { id: 'g-line-casing', type: 'line', source: 'g-line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#fff', 'line-width': 5, 'line-opacity': 0.85 } },
      { id: 'g-line', type: 'line', source: 'g-line', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#1b1f27', 'line-width': 2.2, 'line-dasharray': [1.5, 2] } },
      { id: 'g-points', type: 'circle', source: 'g-points', paint: { 'circle-radius': 9, 'circle-color': ['get', 'color'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
      { id: 'g-names', type: 'symbol', source: 'g-points', filter: ['has', 'name'], layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 15, 'text-offset': [0, 1.2], 'text-anchor': 'top', 'text-allow-overlap': true, 'text-max-width': 12 }, paint: { 'text-color': o.theme.map.label, 'text-halo-color': o.theme.map.labelHalo, 'text-halo-width': 2 } },
    );
    // buildStyle has already enlarged its own layers.
    style.layers = layers.map((l) => (l.id.startsWith('g-') ? enlarge(l, o.textScale ?? 1) : l));
    this.map = new maplibregl.Map({
      container: o.container, style, center: o.view.center, zoom: o.view.zoom, minZoom: 0.4, maxZoom: 12, attributionControl: { compact: true }, transformRequest: o.env.transformRequest,
      dragRotate: false, pitchWithRotate: false, maxPitch: 0,
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    this.map.on('style.load', () => {
      this.ready = true;
      this.repaint();
      for (const f of this.queue.splice(0)) f();
    });
    this.map.on('webglcontextlost', () => (this.ready = false));
    this.map.on('error', (e) => console.error(e.error));
    this.map.on('click', (e) => {
      const r = 9;
      const tiny = this.map.queryRenderedFeatures([[e.point.x - r, e.point.y - r], [e.point.x + r, e.point.y + r]], { layers: ['g-tiny'] })[0];
      const at = this.map.queryRenderedFeatures(e.point, { layers: ['admin0-fill', 'admin1-fill'] });
      const country = at.find((f) => f.layer.id === 'admin0-fill');
      const region = at.find((f) => f.layer.id === 'admin1-fill');
      const p = e.lngLat.wrap();
      o.onPick({ lat: p.lat, lon: p.lng, iso2: (tiny?.properties.iso2 ?? country?.properties.iso2 ?? null) as string | null, region: (region?.properties.code ?? null) as string | null });
    });
    this.map.getCanvas().style.cursor = 'crosshair';
  }

  private when(f: () => void): void {
    if (this.ready) f();
    else this.queue.push(f);
  }

  private shown: Parameters<GameMap['show']> = [null, null];
  /** Puts marks and pins back on a style that was rebuilt after the graphics driver dropped it. */
  private repaint(): void {
    for (const source of ['admin0', 'admin1'] as const) {
      const m = new Map([...this.marks].filter(([k]) => k.startsWith(source)).map(([k, g]) => [Number(k.split(':')[1]), g]));
      if (m.size) this.mark(source, m);
    }
    if (this.shown[0] || this.shown[1]) this.show(...this.shown);
  }

  /** Colours areas; anything left out loses its colour. */
  mark(source: 'admin0' | 'admin1', next: Map<number, Mark>): void {
    this.when(() => {
      const set = (id: number, g: Mark | 'none') => {
        this.map.setFeatureState({ source, id }, { g });
        if (source === 'admin0') this.map.setFeatureState({ source: 'g-tiny', id }, { g });
      };
      for (const k of this.marks.keys()) if (k.startsWith(source) && !next.has(Number(k.split(':')[1]))) set(Number(k.split(':')[1]), 'none');
      for (const k of [...this.marks.keys()]) if (k.startsWith(source)) this.marks.delete(k);
      for (const [id, g] of next) {
        set(id, g);
        this.marks.set(`${source}:${id}`, g);
      }
    });
  }

  show(guess: { lat: number; lon: number } | null, answer: { lat: number; lon: number; name: string } | null): void {
    this.shown = [guess, answer];
    this.when(() => {
      const point = (p: { lat: number; lon: number }, color: string, name?: string) => ({ type: 'Feature' as const, properties: { color, ...(name ? { name } : {}) }, geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] } });
      const features = [...(guess ? [point(guess, answer ? COLOURS.near : '#1277a0')] : []), ...(answer ? [point(answer, COLOURS.right, answer.name)] : [])];
      (this.map.getSource('g-points') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features });
      const line = guess && answer ? [{ type: 'Feature' as const, properties: {}, geometry: arcGeometry([guess.lon, guess.lat], [answer.lon, answer.lat]) }] : [];
      (this.map.getSource('g-line') as maplibregl.GeoJSONSource).setData({ type: 'FeatureCollection', features: line });
    });
  }

  /** Brings points into view, going the short way round the world. */
  fit(points: { lat: number; lon: number }[], still: boolean, covered = 0): void {
    if (!points.length) return;
    this.map.resize(); // the small map beside a photo has just grown
    const lon0 = points[0].lon;
    const lons = points.map((p) => lon0 + ((((p.lon - lon0) % 360) + 540) % 360) - 180);
    const lats = points.map((p) => p.lat);
    const box = this.map.getContainer().getBoundingClientRect();
    const pad = Math.min(box.width, box.height) * 0.2;
    this.map.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: { top: pad, left: pad, right: pad, bottom: Math.min(box.height * 0.6, covered + pad * 0.5) }, maxZoom: 6, duration: still ? 0 : 900 });
  }
  home(still: boolean): void {
    this.map.easeTo({ ...this.o.view, duration: still ? 0 : 600 });
  }
  /** For tests in the browser build. */
  raw(): maplibregl.Map {
    return this.map;
  }
  resize(): void {
    this.map.resize();
  }
  destroy(): void {
    this.map.remove();
  }
}
