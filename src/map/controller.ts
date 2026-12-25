/**
 * MapController: owns the MapLibre map. Switching theme rebuilds the style;
 * switching mode only changes paint properties, so the camera and sources
 * survive. Shading is feature state keyed by stable fids.
 */
import * as maplibregl from 'maplibre-gl';
import mlcontour from 'maplibre-contour';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FeatureCollection, Point } from 'geojson';
import { isDarkTheme, type ThemeDef } from '../themes';
import { buildStyle, globeZoom, districtOpacity, fillOpacity, landcoverOpacity, SCRATCH_KEEP, SHADING_LAYERS, type MapMode } from './style';

maplibregl.setWorkerUrl(workerUrl);

export type AreaState = 'none' | 'wishlist' | 'partial' | 'visited';

export interface ClickTarget {
  kind: 'place' | 'region' | 'country' | 'trek' | 'empty';
  id?: string;
  code?: string;
  iso2?: string;
  district?: { code: string; name: string; fid: number };
  lngLat: { lat: number; lon: number };
}

export interface ControllerOptions {
  container: HTMLElement;
  base: string;
  basemap: { maxzoom: number } | null;
  theme: ThemeDef;
  mode: MapMode;
  globe: boolean;
  dem: { maxzoom: number } | null;
  districts: { maxzoom: number } | null;
  /** The browser build reads tiles through its own protocol. */
  transformRequest?: maplibregl.RequestTransformFunction;
  camera: { center: [number, number]; zoom: number } | null;
  onClick: (t: ClickTarget) => void;
  onMove: (camera: { center: [number, number]; zoom: number }) => void;
  onReady: () => void;
  textScale?: number;
  /** How much of the map's top and bottom something else covers, in pixels (on phones). */
  covered?: () => { top: number; bottom: number };
  /** What to say about the country or region under the pointer. */
  describe?: (a: { iso2: string; region: string | null }) => { title: string; sub: string; flag: string | null } | null;
  onTrackHover?: (trekId: string | null, lngLat: { lat: number; lon: number } | null) => void;
}

function isDarkish(t: ThemeDef): boolean {
  return /dark|black/.test(t.flavor);
}

export class MapController {
  map: maplibregl.Map;
  private opts: ControllerOptions;
  private theme: ThemeDef;
  private mode: MapMode;
  private globe: boolean;
  private heat = new Map<number, number>();
  private spinning = false;
  private terrain: { on: boolean; exaggeration: number; hillshade: boolean; contours: boolean } = { on: false, exaggeration: 1.5, hillshade: true, contours: false };
  private lastInteraction = Date.now();
  private states0 = new Map<number, AreaState>();
  private states1 = new Map<number, AreaState>();
  private selected: { source: 'admin0' | 'admin1'; ids: number[] } | null = null;
  private districtsOn = false;
  private districtStates = new Map<number, 'visited' | 'wishlist'>();
  private districtPick: number | null = null;
  private pins: FeatureCollection<Point> = { type: 'FeatureCollection', features: [] };
  private tripLines: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private tripStops: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private dimmed = false;
  private trekLines: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private hoverPt: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private peakPts: FeatureCollection = { type: 'FeatureCollection', features: [] };
  private styleReady = false;
  private scale: maplibregl.ScaleControl;
  private imperial = false;
  private demSource: InstanceType<typeof mlcontour.DemSource> | null = null;
  private hoverPopup: maplibregl.Popup;
  private areaPopup: maplibregl.Popup;
  private hovered: { source: 'admin0' | 'admin1'; ids: number[]; key: string } | null = null;
  moving = false;

  constructor(opts: ControllerOptions) {
    this.opts = opts;
    this.theme = opts.theme;
    this.mode = opts.mode;
    this.globe = opts.globe;
    const style = this.style();
    this.map = new maplibregl.Map({
      container: opts.container,
      style,
      center: opts.camera?.center ?? [20, 20],
      zoom: opts.camera?.zoom ?? 1.6,
      maxZoom: 14,
      minZoom: 0.5,
      attributionControl: { compact: true },
      transformRequest: opts.transformRequest,
      dragRotate: false,
      pitchWithRotate: false,
      localIdeographFontFamily: "'Noto Sans CJK SC', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans', 'Malgun Gothic', sans-serif",
    });
    this.map.touchZoomRotate.disableRotation();
    this.map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    this.scale = new maplibregl.ScaleControl({ unit: 'metric' });
    this.map.addControl(this.scale, 'bottom-left');
    this.hoverPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: 'atlas-tooltip' });
    this.areaPopup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 16, className: 'atlas-tooltip area', maxWidth: '320px' });

    this.map.on('style.load', () => {
      this.styleReady = true;
      this.addScratchTexture();
      this.reapply();
    });
    // The graphics driver can drop everything (sleep, a crash). The map comes back by itself with a new style.
    this.map.on('webglcontextlost', () => (this.styleReady = false));
    this.map.on('error', (e) => {
      // A busy or slow computer can take too long to start the contour worker. It does arrive, so ask for the tiles again.
      if (/worker request/i.test(e.error?.message ?? '') && this.contourTries < 4) {
        this.contourTries++;
        this.removeContours();
        setTimeout(() => this.styleReady && this.applyContours(), 1000);
      } else console.error(e.error);
    });
    this.map.on('styleimagemissing', (e) => {
      if (e.id === 'scratch') this.addScratchTexture();
    });
    for (const ev of ['mousedown', 'wheel', 'touchstart', 'dragstart'] as const) this.map.on(ev, () => (this.lastInteraction = Date.now()));
    this.map.once('load', () => opts.onReady());
    this.map.once('idle', () => dispatchEvent(new Event('atlas-drawn'))); // the web version loads the rest now
    this.map.on('moveend', () => {
      this.hideDoubledNames();
      const c = this.map.getCenter();
      opts.onMove({ center: [c.lng, c.lat], zoom: this.map.getZoom() });
    });
    this.map.on('click', (e) => this.handleClick(e));
    this.map.on('mousemove', (e) => this.handleHover(e));
    this.map.on('mouseout', () => {
      this.hoverPopup.remove();
      this.hoverArea(null);
    });
    this.map.on('movestart', () => this.hoverArea(null));
  }

  /** A diagonal hatch drawn at runtime: the "scratched off" look, no image file needed. */
  private addScratchTexture(): void {
    if (this.map.hasImage('scratch')) return;
    const n = 16;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d')!;
    g.strokeStyle = this.theme.map.pinStroke;
    g.globalAlpha = 0.9;
    g.lineWidth = 2;
    for (const off of [-n, 0, n]) {
      g.beginPath();
      g.moveTo(off, n);
      g.lineTo(off + n, 0);
      g.stroke();
    }
    this.map.addImage('scratch', g.getImageData(0, 0, n, n), { pixelRatio: 2 });
  }

  private style() {
    const s = buildStyle({ theme: this.theme, base: this.opts.base, basemap: this.opts.basemap, mode: this.mode, globe: this.globe, dem: this.opts.dem, districts: this.opts.districts, textScale: this.opts.textScale });
    if (!s.sprite) delete (s as { sprite?: unknown }).sprite;
    return s;
  }

  setTextScale(k: number): void {
    if (k === (this.opts.textScale ?? 1)) return;
    this.opts.textScale = k;
    this.styleReady = false;
    this.map.setStyle(this.style(), { diff: false });
  }

  /** Draws the map with this many pixels per screen point; null goes back to the screen's own. */
  setPixelRatio(r: number | null): void {
    this.map.setPixelRatio(r ?? window.devicePixelRatio);
  }

  setTheme(theme: ThemeDef): void {
    if (theme.name === this.theme.name) return;
    this.theme = theme;
    this.styleReady = false;
    this.map.setStyle(this.style(), { diff: false });
  }

  setMode(mode: MapMode): void {
    this.mode = mode;
    if (!this.styleReady) return;
    for (const id of SHADING_LAYERS) this.map.setPaintProperty(id, 'fill-opacity', fillOpacity(this.theme, mode, this.districtsOn) as never);
    if (this.map.getLayer('landcover')) this.map.setPaintProperty('landcover', 'fill-opacity', landcoverOpacity(mode));
    this.map.setLayoutProperty('scratch-texture', 'visibility', mode === 'scratch' ? 'visible' : 'none');
    this.map.setLayoutProperty('heat-fill', 'visibility', mode === 'heatmap' ? 'visible' : 'none');
    // Scratch map: a clean poster look with only land, water and borders.
    const scratch = mode === 'scratch';
    for (const l of this.map.getStyle().layers ?? []) {
      if (SCRATCH_KEEP.has(l.id) || l.id.startsWith('pins') || l.id.startsWith('trip') || l.id.startsWith('trek') || l.id.startsWith('peaks') || l.id.startsWith('district') || l.id.endsWith('-selected')) continue;
      // Hill shading and contours follow the 3D switch, not the mode.
      const on = !scratch && (l.id !== 'hillshade' || (this.terrain.on && this.terrain.hillshade));
      this.map.setLayoutProperty(l.id, 'visibility', on ? 'visible' : 'none');
    }
    this.applyDistricts();
    this.map.setPaintProperty('admin0-fill', 'fill-color', scratch ? ['match', ['coalesce', ['feature-state', 'status'], 'none'], 'visited', this.theme.map.visited, 'partial', this.theme.map.visited, 'wishlist', this.theme.map.wishlist, isDarkish(this.theme) ? '#3a3f42' : '#cfcac2'] : ['match', ['coalesce', ['feature-state', 'status'], 'none'], 'visited', this.theme.map.visited, 'partial', this.theme.map.partial, 'wishlist', this.theme.map.wishlist, 'rgba(0,0,0,0)']);
  }

  /** Turns the district layer on or off and shades it. */
  setDistricts(on: boolean, states: Map<number, 'visited' | 'wishlist'>): void {
    on = on && !!this.opts.districts;
    const before = this.districtStates;
    const switched = on !== this.districtsOn;
    this.districtsOn = on;
    this.districtStates = states;
    if (!this.styleReady || !this.opts.districts) return;
    const at = (id: number) => ({ source: 'districts', sourceLayer: 'districts', id });
    for (const id of before.keys()) if (!states.has(id)) this.map.setFeatureState(at(id), { status: 'none' });
    for (const [id, s] of states) if (before.get(id) !== s) this.map.setFeatureState(at(id), { status: s });
    if (switched) this.applyDistricts();
  }

  private applyDistricts(): void {
    if (!this.map.getLayer('district-fill')) return;
    const vis = this.districtsOn && this.mode !== 'heatmap' ? 'visible' : 'none';
    for (const id of ['district-fill', 'district-line', 'district-selected']) this.map.setLayoutProperty(id, 'visibility', vis);
    this.map.setPaintProperty('district-fill', 'fill-opacity', districtOpacity(this.theme, this.mode) as never);
    for (const id of SHADING_LAYERS) this.map.setPaintProperty(id, 'fill-opacity', fillOpacity(this.theme, this.mode, this.districtsOn) as never);
  }

  selectDistrict(fid: number | null): void {
    const set = (id: number | null, selected: boolean) => id !== null && this.styleReady && this.map.getSource('districts') && this.map.setFeatureState({ source: 'districts', sourceLayer: 'districts', id }, { selected });
    set(this.districtPick, false);
    this.districtPick = fid;
    set(fid, true);
  }

  setGlobe(on: boolean): void {
    const changed = on !== this.globe;
    this.globe = on;
    if (this.styleReady) this.map.setProjection({ type: on ? 'globe' : 'mercator' });
    if (changed && on) this.fitGlobe();
  }

  /** Seen from far away, the whole globe fills the view. */
  fitGlobe(): void {
    const c = this.map.getContainer();
    const { lng, lat } = this.map.getCenter();
    const to = Math.max(-35, Math.min(35, lat));
    const zoom = globeZoom(c.clientWidth, c.clientHeight, to);
    if (this.map.getZoom() < zoom) this.map.easeTo({ center: [lng, to], zoom, duration: 900 });
  }

  /** 3D terrain from the DEM source, with optional hillshade. Terrain opens in Mercator. */
  setTerrain(t: { on: boolean; exaggeration: number; hillshade: boolean; contours: boolean }): void {
    const was = this.terrain.on;
    this.terrain = t;
    if (!this.styleReady || !this.map.getSource('dem')) return;
    this.map.setTerrain(t.on ? { source: 'dem', exaggeration: t.exaggeration } : null);
    if (this.map.getLayer('hillshade')) this.map.setLayoutProperty('hillshade', 'visibility', t.on && t.hillshade ? 'visible' : 'none');
    this.applyContours();
    if (t.on && !was) {
      this.map.dragRotate.enable();
      this.map.touchZoomRotate.enableRotation();
      this.map.easeTo({ pitch: 60, duration: 900 });
    } else if (!t.on && was) {
      this.map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
      this.map.dragRotate.disable();
    }
  }

  setUnits(imperial: boolean): void {
    if (imperial === this.imperial) return;
    this.imperial = imperial;
    this.scale.setUnit(imperial ? 'imperial' : 'metric');
    // Contour heights are baked into their tiles, so build them again in the new unit.
    if (this.styleReady) {
      this.removeContours();
      this.applyContours();
    }
  }

  private contourTries = 0;
  private removeContours(): void {
    for (const id of ['contour-labels', 'contour-lines']) if (this.map.getLayer(id)) this.map.removeLayer(id);
    if (this.map.getSource('contours')) this.map.removeSource('contours');
  }

  /** Contour lines are worked out on this computer from the installed terrain packs. */
  private applyContours(): void {
    if (!this.terrain.on || !this.terrain.contours || !this.opts.dem) return this.removeContours();
    if (this.map.getSource('contours')) return;
    if (!this.demSource) {
      this.demSource = new mlcontour.DemSource({ id: 'atlasdem', url: `${this.opts.base}/demc/{z}/{x}/{y}`, encoding: 'terrarium', maxzoom: this.opts.dem.maxzoom, minzoom: 7, sparse: true, worker: true, cacheSize: 60 });
      this.demSource.setupMaplibre(maplibregl);
      // A slow start is reported here too; the retry on the map's 'error' event deals with it.
      (this.demSource.manager as { loaded?: Promise<unknown> }).loaded?.catch(() => {});
    }
    const ft = this.imperial;
    this.map.addSource('contours', {
      type: 'vector', maxzoom: 13, minzoom: 8,
      tiles: [this.demSource.contourProtocolUrl({ multiplier: ft ? 3.28084 : 1, thresholds: ft ? { 8: [1000, 5000], 10: [500, 2500], 12: [200, 1000] } : { 8: [500, 2000], 10: [200, 1000], 12: [100, 500] }, overzoom: 1 })],
    });
    const dark = isDarkTheme(this.theme);
    const before = this.map.getLayer('admin1-line') ? 'admin1-line' : undefined;
    this.map.addLayer({ id: 'contour-lines', type: 'line', source: 'contours', 'source-layer': 'contours', paint: { 'line-color': dark ? '#e8dcc0' : '#6b4a1f', 'line-opacity': 0.55, 'line-width': ['match', ['get', 'level'], 1, 1.3, 0.6] } }, before);
    this.map.addLayer({
      id: 'contour-labels', type: 'symbol', source: 'contours', 'source-layer': 'contours', minzoom: 10, filter: ['>', ['get', 'level'], 0],
      layout: { 'symbol-placement': 'line', 'text-size': 10, 'text-field': ['concat', ['get', 'ele'], ft ? ' ft' : ' m'], 'text-font': ['Noto Sans Regular'] },
      paint: { 'text-color': this.theme.map.label, 'text-halo-color': this.theme.map.labelHalo, 'text-halo-width': 1.2 },
    });
  }

  setPitch(p: number): void {
    this.map.easeTo({ pitch: p, duration: 300 });
  }

  setBearing(b: number): void {
    this.map.easeTo({ bearing: b, duration: 300 });
  }

  view(): { lat: number; lon: number; zoom: number } {
    const c = this.map.getCenter();
    return { lat: c.lat, lon: c.lng, zoom: this.map.getZoom() };
  }

  /** Heatmap values per admin-1 fid, already scaled to 0..1. */
  setHeat(values: Map<number, number>): void {
    if (this.styleReady) {
      for (const id of this.heat.keys()) if (!values.has(id)) this.map.setFeatureState({ source: 'admin1', id }, { heat: 0 });
      for (const [id, v] of values) this.map.setFeatureState({ source: 'admin1', id }, { heat: v });
    }
    this.heat = values;
  }

  /** Gentle idle spin on the globe; stops while the user interacts. */
  setSpin(on: boolean): void {
    if (on === this.spinning) return;
    this.spinning = on;
    let frames = 0;
    let slow = 0;
    let turning = false;
    const count = () => frames++;
    const step = () => {
      // Under ten pictures a second the computer cannot keep up; turning on would only pile up work for it.
      slow = turning && frames < 10 ? slow + 1 : 0;
      frames = 0;
      if (slow >= 2) this.spinning = false;
      if (!this.spinning) return void this.map.off('render', count);
      const idle = Date.now() - this.lastInteraction > 4000;
      turning = idle && this.globe && this.map.getZoom() < 3.4 && !this.map.isMoving();
      if (turning) {
        const c = this.map.getCenter();
        this.map.easeTo({ center: [c.lng + 6, c.lat], duration: 1000, easing: (x) => x });
      }
      setTimeout(step, 1000);
    };
    if (on) {
      this.map.on('render', count);
      step();
    }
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
    this.hideDoubledNames();
  }

  private hiddenNames = '';
  private hideTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * Where one of your places is labelled, the basemap's own label for the same town is left out.
   * A new filter makes the map lay out its labels again, so it only covers places near the view
   * and is only set when that list changes.
   */
  private hideDoubledNames(): void {
    clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      if (!this.styleReady || !this.map.getLayer('places_locality')) return;
      const names = new Set<string>();
      // Below zoom 4 pins carry no names, so the basemap keeps its labels.
      if (this.map.getZoom() >= 4) {
        const b = this.map.getBounds();
        const [dx, dy] = [(b.getEast() - b.getWest()) / 2, (b.getNorth() - b.getSouth()) / 2];
        for (const f of this.pins.features) {
          const [lon, lat] = f.geometry.coordinates;
          if (lat > b.getSouth() - dy && lat < b.getNorth() + dy && [lon - 360, lon, lon + 360].some((x) => x > b.getWest() - dx && x < b.getEast() + dx)) names.add(String(f.properties?.name ?? ''));
          if (names.size >= 400) break;
        }
      }
      const list = [...names].sort();
      const key = list.join('\n');
      if (key === this.hiddenNames) return;
      this.hiddenNames = key;
      const town = ['==', ['get', 'kind'], 'locality'];
      this.map.setFilter('places_locality', (list.length ? ['all', town, ['!', ['in', ['coalesce', ['get', 'name:en'], ['get', 'name'], ''], ['literal', list]]]] : town) as never);
    }, 250);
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
    if (this.map.getSource('districts')) for (const [id, s] of this.districtStates) this.map.setFeatureState({ source: 'districts', sourceLayer: 'districts', id }, { status: s });
    this.selectDistrict(this.districtPick);
    this.setTrips(this.tripLines, this.tripStops);
    this.setTreks(this.trekLines);
    this.setPeaks(this.peakPts);
    this.setTrekHover(null);
    this.setDimmed(this.dimmed);
    this.setMode(this.mode);
    this.hiddenNames = ''; // the new style starts with its own filter
    this.hideDoubledNames();
    this.setHeat(this.heat);
    this.setTerrain(this.terrain);
  }

  /** For tests in the browser build. */
  raw(): maplibregl.Map {
    return this.map;
  }

  canvas(): HTMLCanvasElement {
    return this.map.getCanvas();
  }

  flyTo(lon: number, lat: number, zoom?: number): void {
    const { top, bottom } = this.opts.covered?.() ?? { top: 0, bottom: 0 };
    this.map.flyTo({ center: [lon, lat], zoom: zoom ?? Math.max(this.map.getZoom(), 6), offset: [0, (top - bottom) / 2], essential: true, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1200 });
  }

  fitBounds(bbox: [number, number, number, number], maxZoom = 6): void {
    const [x0, y0, x1, y1] = bbox;
    const { top, bottom } = this.opts.covered?.() ?? { top: 0, bottom: 0 };
    const padding = bottom ? { top: top + 22, bottom: bottom + 18, left: 30, right: 30 } : 60;
    // Boxes crossing the antimeridian come in with x0 > x1; MapLibre handles x1 + 360.
    this.map.fitBounds([[x0, y0], [x1 < x0 ? x1 + 360 : x1, y1]], { padding, maxZoom, duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 900 });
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
    const hits = this.map.queryRenderedFeatures(e.point, { layers: ['trip-stops', 'pins-cluster', 'pins-point', 'treks-line', 'district-fill', 'admin1-fill', 'admin0-fill'].filter((id) => this.map.getLayer(id)) });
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
      // Where two countries' district maps overlap, take the one of the region that was clicked.
      const d = this.districtsOn ? hits.find((f) => f.layer.id === 'district-fill' && f.properties.iso2 === region.properties.iso2) : undefined;
      const district = d ? { code: d.properties.code as string, name: d.properties.name as string, fid: d.id as number } : undefined;
      this.opts.onClick({ kind: 'region', code: region.properties.code as string, iso2: region.properties.iso2 as string, district, lngLat });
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
    const hits = this.map.queryRenderedFeatures(e.point, { layers: ['pins-point', 'pins-cluster', 'trip-stops', 'treks-line'].filter((id) => this.map.getLayer(id)) });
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
    this.hoverArea(hits.length || this.moving || this.map.isMoving() ? null : e);
  }

  /** Names the country (or, closer in, the region) under the pointer and outlines it. */
  private hoverArea(e: maplibregl.MapMouseEvent | null): void {
    const set = (h: typeof this.hovered, hover: boolean) => h && this.styleReady && h.ids.forEach((id) => this.map.setFeatureState({ source: h.source, id }, { hover }));
    const f = e && this.opts.describe ? this.map.queryRenderedFeatures(e.point, { layers: ['admin0-fill', 'admin1-fill'] }) : [];
    const close = this.map.getZoom() >= 4.4;
    const region = f.find((x) => x.layer.id === 'admin1-fill');
    const country = f.find((x) => x.layer.id === 'admin0-fill');
    const hit = close && region ? region : country;
    if (!e || !hit) {
      set(this.hovered, false);
      this.hovered = null;
      this.areaPopup.remove();
      return;
    }
    const source = hit === region ? 'admin1' : 'admin0';
    const key = `${source}:${hit.id}`;
    if (key !== this.hovered?.key) {
      set(this.hovered, false);
      this.hovered = { source, ids: [hit.id as number], key };
      set(this.hovered, true);
      const d = this.opts.describe!({ iso2: String(hit.properties.iso2), region: source === 'admin1' ? String(hit.properties.code) : null });
      if (!d) return void this.areaPopup.remove();
      const el = document.createElement('div');
      el.className = 'area-tip';
      if (d.flag) {
        const img = document.createElement('img');
        img.src = d.flag;
        img.alt = '';
        el.append(img);
      }
      const text = document.createElement('span');
      const b = document.createElement('strong');
      b.textContent = d.title;
      text.append(b);
      if (d.sub) text.append(document.createElement('br'), d.sub);
      el.append(text);
      this.areaPopup.setDOMContent(el);
    }
    this.areaPopup.setLngLat(e.lngLat);
    if (!this.areaPopup.isOpen()) this.areaPopup.addTo(this.map);
  }

  destroy(): void {
    clearTimeout(this.hideTimer);
    this.map.remove();
  }
}
