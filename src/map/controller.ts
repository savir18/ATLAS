/**
 * MapController: owns the MapLibre map. Switching theme rebuilds the style;
 * switching mode only changes paint properties, so the camera and sources
 * survive. Shading is feature state keyed by stable fids.
 */
import * as maplibregl from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, Point } from 'geojson';
import type { ThemeDef } from '../themes';
import { buildStyle, fillOpacity, SHADING_LAYERS } from './style';

maplibregl.setWorkerUrl(workerUrl);

export type AreaState = 'none' | 'wishlist' | 'partial' | 'visited';

export interface ClickTarget {
  kind: 'place' | 'region' | 'country' | 'trek' | 'empty';
  id?: string;
  code?: string;
  iso2?: string;
  lngLat: { lat: number; lon: number };
}

export interface ControllerOptions {
  container: HTMLElement;
  base: string;
  basemap: { maxzoom: number } | null;
  theme: ThemeDef;
  mode: 'explore' | 'status';
  camera: { center: [number, number]; zoom: number } | null;
  onClick: (t: ClickTarget) => void;
  onMove: (camera: { center: [number, number]; zoom: number }) => void;
  onReady: () => void;
  onTrackHover?: (trekId: string | null, lngLat: { lat: number; lon: number } | null) => void;
}

export class MapController {
  map: maplibregl.Map;
  private opts: ControllerOptions;
  private theme: ThemeDef;
  private mode: 'explore' | 'status';
  private states0 = new Map<number, AreaState>();
  private states1 = new Map<number, AreaState>();
  private selected: { source: 'admin0' | 'admin1'; ids: number[] } | null = null;
  private pins: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
  private tripLines: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private tripStops: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private dimmed = false;
  private trekLines: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private hoverPt: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private peakPts: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private styleReady = false;
  private hoverPopup: maplibregl.Popup;
  moving = false;

  constructor(opts: ControllerOptions) {
    this.opts = opts;
    this.theme = opts.theme;
    this.mode = opts.mode;
    const style = this.style();
    this.map = new maplibregl.Map({
      container: opts.container,
      style,
      center: opts.camera?.center ?? [20, 20],
      zoom: opts.camera?.zoom ?? 1.6,
      maxZoom: 14,
      minZoom: 0.5,
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      localIdeographFontFamily: "'Noto Sans CJK SC', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans', 'Malgun Gothic', sans-serif",
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    this.map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');
    this.hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'atlas-tooltip' });

    this.map.on('style.load', () => {
      this.styleReady = true;
      this.reapply();
    });
    this.map.once('load', () => opts.onReady());
    this.map.on('moveend', () => {
      const c = this.map.getCenter();
      opts.onMove({ center: [c.lng, c.lat], zoom: this.map.getZoom() });
    });
    this.map.on('click', (e) => this.handleClick(e));
    this.map.on('mousemove', (e) => this.handleHover(e));
    this.map.on('mouseout', () => this.hoverPopup.remove());
  }

  private style() {
    const s = buildStyle({ theme: this.theme, base: this.opts.base, basemap: this.opts.basemap, mode: this.mode });
    if (!s.sprite) delete (s as { sprite?: unknown }).sprite;
    return s;
  }

  setTheme(theme: ThemeDef): void {
    if (theme.name === this.theme.name) return;
    this.theme = theme;
    this.styleReady = false;
    this.map.setStyle(this.style(), { diff: false });
  }

  setMode(mode: 'explore' | 'status'): void {
    this.mode = mode;
    if (!this.styleReady) return;
    for (const id of SHADING_LAYERS) this.map.setPaintProperty(id, 'fill-opacity', fillOpacity(this.theme, mode));
  }

  /** Applies only the states that changed. */
  setShading(countries: Map<number, AreaState>, regions: Map<number, AreaState>): void {
    this.diffStates('admin0', this.states0, countries);
    this.diffStates('admin1', this.states1, regions);
  }

  private diffStates(source: 'admin0' | 'admin1', prev: Map<number, AreaState>, next: Map<number, AreaState>): void {
    const apply = this.styleReady && this.map.getSource(source);
    for (const [id, s] of next) {
      if (prev.get(id) !== s) {
        if (apply) this.map.setFeatureState({ source, id }, { status: s });
        prev.set(id, s);
      }
    }
    for (const id of [...prev.keys()]) {
      if (!next.has(id)) {
        if (apply) this.map.setFeatureState({ source, id }, { status: 'none' });
        prev.delete(id);
      }
    }
  }

  setPins(fc: FeatureCollection<Point>): void {
    this.pins = fc;
    const src = this.styleReady ? (this.map.getSource('pins') as maplibregl.GeoJSONSource | undefined) : undefined;
    src?.setData(fc);
  }

  setTrips(lines: FeatureCollection, stops: FeatureCollection): void {
    this.tripLines = lines;
    this.tripStops = stops;
    if (!this.styleReady) return;
    (this.map.getSource('trip-lines') as maplibregl.GeoJSONSource | undefined)?.setData(lines);
    (this.map.getSource('trip-stops') as maplibregl.GeoJSONSource | undefined)?.setData(stops);
  }

  setTreks(fc: FeatureCollection): void {
    this.trekLines = fc;
    if (this.styleReady) (this.map.getSource('treks') as maplibregl.GeoJSONSource | undefined)?.setData(fc);
  }

  setPeaks(fc: FeatureCollection): void {
    this.peakPts = fc;
    if (this.styleReady) (this.map.getSource('peaks') as maplibregl.GeoJSONSource | undefined)?.setData(fc);
  }

  setTrekHover(p: { lat: number; lon: number } | null): void {
    this.hoverPt = { type: 'FeatureCollection', features: p ? [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } }] : [] };
    if (this.styleReady) (this.map.getSource('trek-hover') as maplibregl.GeoJSONSource | undefined)?.setData(this.hoverPt);
  }

  /** Trip planning mode dims the other pins. */
  setDimmed(dim: boolean): void {
    this.dimmed = dim;
    if (!this.styleReady) return;
    this.map.setPaintProperty('pins-point', 'circle-opacity', dim ? 0.3 : 1);
    this.map.setPaintProperty('pins-point', 'circle-stroke-opacity', dim ? 0.3 : 1);
    this.map.setPaintProperty('pins-cluster', 'circle-opacity', dim ? 0.25 : 0.85);
    this.map.setPaintProperty('pins-label', 'text-opacity', dim ? 0.35 : 1);
  }

  select(sel: { source: 'admin0' | 'admin1'; ids: number[] } | null): void {
    if (this.selected && this.styleReady) {
      for (const id of this.selected.ids) this.map.setFeatureState({ source: this.selected.source, id }, { selected: false });
    }
    this.selected = sel;
    if (sel && this.styleReady) for (const id of sel.ids) this.map.setFeatureState({ source: sel.source, id }, { selected: true });
  }

  /** After a style (re)load, put back pins, shading and selection. */
  private reapply(): void {
    (this.map.getSource('pins') as maplibregl.GeoJSONSource | undefined)?.setData(this.pins);
    for (const [id, s] of this.states0) this.map.setFeatureState({ source: 'admin0', id }, { status: s });
    for (const [id, s] of this.states1) this.map.setFeatureState({ source: 'admin1', id }, { status: s });
    if (this.selected) this.select(this.selected);
    this.setTrips(this.tripLines, this.tripStops);
    this.setTreks(this.trekLines);
    this.setPeaks(this.peakPts);
    this.setTrekHover(null);
    this.setDimmed(this.dimmed);
    this.setMode(this.mode);
  }

  flyTo(lon: number, lat: number, zoom?: number): void {
    this.map.flyTo({ center: [lon, lat], zoom: zoom ?? Math.max(this.map.getZoom(), 6), essential: true, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 });
  }

  fitBounds(bbox: [number, number, number, number], maxZoom = 6): void {
    const [x0, y0, x1, y1] = bbox;
    // Boxes crossing the antimeridian come in with x0 > x1; MapLibre handles x1 + 360.
    this.map.fitBounds([[x0, y0], [x1 < x0 ? x1 + 360 : x1, y1]], { padding: 60, maxZoom, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
  }

  resize(): void {
    this.map.resize();
  }

  private handleClick(e: maplibregl.MapMouseEvent): void {
    const lngLat = { lat: e.lngLat.lat, lon: e.lngLat.wrap().lng };
    if (this.moving) {
      this.opts.onClick({ kind: 'empty', lngLat });
      return;
    }
    const hits = this.map.queryRenderedFeatures(e.point, { layers: ['trip-stops', 'pins-cluster', 'pins-point', 'treks-line', 'admin1-fill', 'admin0-fill'] });
    const trek = hits.find((f) => f.layer.id === 'treks-line');
    if (trek && !hits.some((f) => f.layer.id === 'pins-point' || f.layer.id === 'trip-stops')) {
      this.opts.onClick({ kind: 'trek', id: trek.properties.trekId as string, lngLat });
      return;
    }
    const stop = hits.find((f) => f.layer.id === 'trip-stops');
    if (stop) {
      this.opts.onClick({ kind: 'place', id: stop.properties.placeId as string, lngLat });
      return;
    }
    const cluster = hits.find((f) => f.layer.id === 'pins-cluster');
    if (cluster) {
      const src = this.map.getSource('pins') as maplibregl.GeoJSONSource;
      void src.getClusterExpansionZoom(cluster.properties.cluster_id as number).then((z) => {
        const [lon, lat] = (cluster.geometry as Point).coordinates;
        this.map.easeTo({ center: [lon, lat], zoom: z + 0.2 });
      });
      return;
    }
    const pin = hits.find((f) => f.layer.id === 'pins-point');
    if (pin) {
      this.opts.onClick({ kind: 'place', id: pin.properties.id as string, lngLat });
      return;
    }
    const region = hits.find((f) => f.layer.id === 'admin1-fill');
    const country = hits.find((f) => f.layer.id === 'admin0-fill');
    if (region && this.map.getZoom() >= 3.2) {
      this.opts.onClick({ kind: 'region', code: region.properties.code as string, iso2: region.properties.iso2 as string, lngLat });
    } else if (country && country.properties.iso2) {
      this.opts.onClick({ kind: 'country', iso2: country.properties.iso2 as string, lngLat });
    } else if (region) {
      this.opts.onClick({ kind: 'country', iso2: region.properties.iso2 as string, lngLat });
    } else {
      this.opts.onClick({ kind: 'empty', lngLat });
    }
  }

  private handleHover(e: maplibregl.MapMouseEvent): void {
    if (!this.styleReady) return;
    const hits = this.map.queryRenderedFeatures(e.point, { layers: ['pins-point', 'pins-cluster', 'trip-stops', 'treks-line'] });
    this.map.getCanvas().style.cursor = this.moving ? 'crosshair' : hits.length ? 'pointer' : '';
    const trek = hits.find((f) => f.layer.id === 'treks-line');
    this.opts.onTrackHover?.(trek ? (trek.properties.trekId as string) : null, trek ? { lat: e.lngLat.lat, lon: e.lngLat.lng } : null);
    const pin = hits.find((f) => f.layer.id === 'pins-point' || f.layer.id === 'trip-stops');
    if (pin) {
      const el = document.createElement('div');
      el.textContent = String(pin.properties.name ?? '');
      this.hoverPopup.setLngLat((pin.geometry as Point).coordinates as [number, number]).setDOMContent(el).addTo(this.map);
    } else {
      this.hoverPopup.remove();
    }
  }

  destroy(): void {
    this.map.remove();
  }
}
