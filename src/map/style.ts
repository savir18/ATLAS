/**
 * buildStyle(): one pure function from theme, mode and installed data to a
 * MapLibre style. Adding a theme is a JSON file in src/themes.
 */
import { layers as protomapsLayers, namedFlavor } from '@protomaps/basemaps';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { mix } from '../core/color';
import type { ThemeDef } from '../themes';

export type MapMode = 'explore' | 'status' | 'scratch' | 'heatmap' | 'poster';

export interface StyleOptions {
  theme: ThemeDef;
  base: string;
  basemap: { maxzoom: number } | null;
  mode: MapMode;
  globe: boolean;
  dem: { maxzoom: number } | null;
  /** Set when the bundled data has districts. */
  districts?: { maxzoom: number } | null;
  /** Enlarges names along with the app's text size and on very large screens. */
  textScale?: number;
}

const SIZES = ['circle-radius', 'circle-stroke-width', 'line-width', 'text-halo-width'];
/** Names, dots and lines at `k` times their size, for large text settings and very large screens. */
export function enlarge(l: LayerSpecification, k: number): LayerSpecification {
  if (k === 1) return l;
  const paint = Object.fromEntries(Object.entries(l.paint ?? {}).map(([n, v]) => [n, SIZES.includes(n) ? scaleText(v, k) : v]));
  const layout = l.type === 'symbol' ? { ...l.layout, 'text-size': scaleText(l.layout?.['text-size'] ?? 16, k) } : l.layout;
  return { ...l, ...(l.paint ? { paint } : {}), ...(layout ? { layout } : {}) } as LayerSpecification;
}

/** The zoom at which the globe just fits a view of this size: its width is 512 * 2^zoom / (pi * cos(latitude)). */
export function globeZoom(width: number, height: number, lat = 0): number {
  return Math.max(0.5, Math.log2((Math.min(width, height) * 0.84 * Math.PI * Math.cos((lat * Math.PI) / 180)) / 512));
}

/** Multiplies the sizes in a text-size value: a number, or the outputs of interpolate, step, case and match. */
export function scaleText(v: unknown, f: number): unknown {
  if (typeof v === 'number') return v * f;
  if (!Array.isArray(v)) return v;
  const [op, ...a] = v as [string, ...unknown[]];
  if (op === 'interpolate') return [op, a[0], a[1], ...a.slice(2).map((x, i) => (i % 2 ? scaleText(x, f) : x))];
  if (op === 'step') return [op, a[0], scaleText(a[1], f), ...a.slice(2).map((x, i) => (i % 2 ? scaleText(x, f) : x))];
  if (op === 'case') return [op, ...a.map((x, i) => (i % 2 || i === a.length - 1 ? scaleText(x, f) : x))];
  if (op === 'match') return [op, a[0], ...a.slice(1).map((x, i) => (i % 2 || i === a.length - 2 ? scaleText(x, f) : x))];
  return v;
}

/** Basemap layers that stay visible in scratch mode. */
export const SCRATCH_KEEP = new Set(['background', 'earth', 'water', 'land', 'admin0-fill', 'admin1-fill', 'scratch-texture', 'admin0-line', 'heat-fill']);

/** Basemap layers the brief excludes: buildings, POIs, minor streets, OSM boundaries. */
const EXCLUDE = [
  /^buildings/, /^address_label/, /^pois/, /^roads_oneway/, /^roads_shields/, /^boundaries/,
  /minor/, /_other/, /_link/, /^roads_pier/, /^landuse_pier/, /^landuse_pedestrian/, /runway/, /taxiway/,
];

export const SHADING_LAYERS = ['admin0-fill', 'admin1-fill'];
export const PIN_LAYERS = ['pins-cluster', 'pins-point'];

/** Shading fades as you zoom in: far out it is the point of the map, close up it would bury streets and names. */
export function fillOpacity(theme: ThemeDef, mode: MapMode, districts = false): unknown {
  if (mode === 'heatmap') return 0;
  const op = mode === 'scratch' ? 0.92 : mode === 'status' ? theme.map.fillOpacityStatus : theme.map.fillOpacityExplore;
  // With districts on, countries and regions step back so that the districts read as the main shading.
  if (districts) return ['interpolate', ['linear'], ['zoom'], 4, op, 5.5, op * 0.25, 10, op * 0.08];
  return ['interpolate', ['linear'], ['zoom'], 5, op, 8, op * (mode === 'explore' ? 0.35 : 0.5), 11, op * (mode === 'explore' ? 0.12 : 0.25)];
}

/** District shading takes over from the regions as you zoom in. */
export function districtOpacity(theme: ThemeDef, mode: MapMode): unknown {
  if (mode === 'heatmap') return 0;
  const op = mode === 'scratch' ? 0.92 : mode === 'status' ? theme.map.fillOpacityStatus : theme.map.fillOpacityExplore;
  return ['interpolate', ['linear'], ['zoom'], 4, 0, 5.5, Math.min(0.92, op * 1.35), 8, op, 11, op * 0.45];
}

/** Forests and deserts, kept faint so that green land never reads as "visited". */
export function landcoverOpacity(mode: MapMode): number {
  return mode === 'explore' ? 0.2 : 0;
}

export interface LabelColors {
  place: string;
  minor: string;
  water: string;
  halo: string;
  waterHalo: string;
}
/** Name colours come from our themes, not the basemap's, whose greys vanish over shading and in dark themes. */
export function labelColors(theme: ThemeDef): LabelColors {
  const m = theme.map;
  return { place: m.label, minor: mix(m.label, m.land, 0.18), water: mix(m.label, m.water, 0.12), halo: m.labelHalo, waterHalo: m.water };
}

function themedLabel(l: LayerSpecification, c: LabelColors): LayerSpecification {
  if (l.type !== 'symbol') return l;
  const water = l.id.startsWith('water');
  const main = l.id === 'places_country' || l.id === 'places_locality';
  return { ...l, paint: { ...l.paint, 'text-color': water ? c.water : main ? c.place : c.minor, 'text-halo-color': water ? c.waterHalo : c.halo, 'text-halo-width': main ? 1.6 : 1.3 } } as LayerSpecification;
}

/** Heat ramp from feature-state 'heat' in 0..1. */
export function heatColor(theme: ThemeDef): unknown {
  return ['interpolate', ['linear'], ['coalesce', ['feature-state', 'heat'], 0], 0, 'rgba(0,0,0,0)', 0.001, theme.map.wishlist, 0.5, theme.map.partial, 1, theme.map.visited];
}

function statusColor(theme: ThemeDef): unknown {
  return [
    'match', ['coalesce', ['feature-state', 'status'], 'none'],
    'visited', theme.map.visited,
    'partial', theme.map.partial,
    'wishlist', theme.map.wishlist,
    'rgba(0,0,0,0)',
  ];
}

export function buildStyle(o: StyleOptions): StyleSpecification {
  const { theme, base } = o;
  const op = fillOpacity(theme, o.mode);
  const sources: StyleSpecification['sources'] = {
    admin0: { type: 'geojson', data: `${base}/data/admin0.geojson`, promoteId: 'fid', tolerance: 0.3 },
    admin1: { type: 'geojson', data: `${base}/data/admin1.geojson`, promoteId: 'fid', tolerance: 0.3 },
    pins: { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster: true, clusterRadius: 38, clusterMaxZoom: 7 },
    'trip-lines': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    treks: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    peaks: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    'trek-hover': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
    'trip-stops': { type: 'geojson', data: { type: 'FeatureCollection', features: [] } },
  };
  let below: LayerSpecification[] = [];
  let above: LayerSpecification[] = [];
  let labels: LayerSpecification[] = [];

  if (o.basemap) {
    sources.protomaps = {
      type: 'vector',
      tiles: [`${base}/tiles/basemap/{z}/{x}/{y}`],
      maxzoom: o.basemap.maxzoom,
      attribution: '© OpenStreetMap contributors · Protomaps · Natural Earth',
    };
    const flavor = { ...namedFlavor(theme.flavor), water: theme.map.water, earth: theme.map.land, ...theme.flavorOverrides } as ReturnType<typeof namedFlavor>;
    const all = (protomapsLayers('protomaps', flavor, { lang: 'en' }) as LayerSpecification[]).filter(
      (l) => !EXCLUDE.some((re) => re.test(l.id)),
    );
    const waterIdx = all.findIndex((l) => l.id === 'water');
    below = all.slice(0, waterIdx).map((l) => {
      if (l.id === 'landcover') return { ...l, paint: { ...l.paint, 'fill-opacity': landcoverOpacity(o.mode) } } as LayerSpecification;
      // National parks at full strength look like a solid "visited" area close up.
      if (l.id === 'landuse_park') return { ...l, paint: { ...l.paint, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 6, 0, 10, 0.4] } } as LayerSpecification;
      return l;
    });
    const rest = all.slice(waterIdx);
    above = rest.filter((l) => l.type !== 'symbol');
    labels = rest.filter((l) => l.type === 'symbol').map((l) => themedLabel(l, labelColors(theme)));
  } else {
    sources['country-labels'] = { type: 'geojson', data: `${base}/data/country_labels.geojson` };
    below = [
      { id: 'background', type: 'background', paint: { 'background-color': theme.map.water } },
      { id: 'land', type: 'fill', source: 'admin0', paint: { 'fill-color': theme.map.land } },
    ];
    labels = [
      {
        id: 'country-labels', type: 'symbol', source: 'country-labels',
        filter: ['<=', ['get', 'rank'], ['+', ['zoom'], 2.5]],
        layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': ['interpolate', ['linear'], ['zoom'], 1, 10, 6, 15], 'text-max-width': 7 },
        paint: { 'text-color': theme.map.label, 'text-halo-color': theme.map.labelHalo, 'text-halo-width': 1.4 },
      },
    ];
  }

  if (o.dem) {
    sources.dem = { type: 'raster-dem', tiles: [`${base}/dem/{z}/{x}/{y}`], tileSize: 512, encoding: 'terrarium', maxzoom: o.dem.maxzoom, attribution: 'Terrain: Mapterhorn' };
    sources.hillshade = { type: 'raster-dem', tiles: [`${base}/dem/{z}/{x}/{y}`], tileSize: 512, encoding: 'terrarium', maxzoom: o.dem.maxzoom };
    below.push({
      id: 'hillshade', type: 'hillshade', source: 'hillshade', layout: { visibility: 'none' },
      paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': /dark|black/.test(theme.flavor) ? '#000000' : '#5a5346', 'hillshade-highlight-color': '#ffffff', 'hillshade-accent-color': '#000000' },
    });
  }

  const shading: LayerSpecification[] = [
    { id: 'admin0-fill', type: 'fill', source: 'admin0', paint: { 'fill-color': statusColor(theme) as never, 'fill-opacity': op as never } },
    { id: 'admin1-fill', type: 'fill', source: 'admin1', paint: { 'fill-color': statusColor(theme) as never, 'fill-opacity': op as never } },
    {
      id: 'scratch-texture', type: 'fill', source: 'admin0', layout: { visibility: o.mode === 'scratch' ? 'visible' : 'none' },
      paint: { 'fill-pattern': 'scratch', 'fill-opacity': ['match', ['coalesce', ['feature-state', 'status'], 'none'], 'visited', 0.55, 'partial', 0.4, 0] as never },
    },
    { id: 'heat-fill', type: 'fill', source: 'admin1', layout: { visibility: o.mode === 'heatmap' ? 'visible' : 'none' }, paint: { 'fill-color': heatColor(theme) as never, 'fill-opacity': 0.85 } },
  ];
  const borders: LayerSpecification[] = [
    {
      id: 'admin1-line', type: 'line', source: 'admin1', minzoom: 3,
      paint: { 'line-color': theme.map.border1, 'line-width': ['interpolate', ['linear'], ['zoom'], 3, 0.3, 8, 1], 'line-dasharray': [3, 2], 'line-opacity': 0.8 },
    },
    {
      id: 'admin0-line', type: 'line', source: 'admin0',
      paint: { 'line-color': theme.map.border0, 'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.5, 8, 1.6], 'line-opacity': 0.85 },
    },
    {
      id: 'admin1-selected', type: 'line', source: 'admin1',
      paint: { 'line-color': theme.map.selected, 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, ['boolean', ['feature-state', 'hover'], false], 1.5, 0] },
    },
    {
      id: 'admin0-selected', type: 'line', source: 'admin0',
      paint: { 'line-color': theme.map.selected, 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, ['boolean', ['feature-state', 'hover'], false], 1.5, 0] },
    },
  ];
  const trips: LayerSpecification[] = [
    {
      id: 'trip-lines-done', type: 'line', source: 'trip-lines', filter: ['all', ['==', ['get', 'status'], 'completed'], ['!', ['get', 'focused']]],
      layout: { 'line-cap': 'round' }, paint: { 'line-color': theme.map.visited, 'line-width': 1.4, 'line-opacity': 0.55 },
    },
    {
      id: 'trip-lines-planned', type: 'line', source: 'trip-lines', filter: ['all', ['!=', ['get', 'status'], 'completed'], ['!', ['get', 'focused']]],
      paint: { 'line-color': theme.map.planned, 'line-width': 1.6, 'line-opacity': 0.75, 'line-dasharray': [2, 2] },
    },
    {
      id: 'trip-lines-focus', type: 'line', source: 'trip-lines', filter: ['get', 'focused'],
      layout: { 'line-cap': 'round' },
      paint: { 'line-color': theme.ui.accent, 'line-width': 3, 'line-opacity': 0.95 },
    },
  ];
  const treks: LayerSpecification[] = [
    {
      id: 'treks-casing', type: 'line', source: 'treks', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': theme.map.pinStroke, 'line-width': ['case', ['boolean', ['get', 'focused'], false], 6, 3.5], 'line-opacity': 0.8 },
    },
    {
      id: 'treks-line', type: 'line', source: 'treks', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['case', ['boolean', ['get', 'focused'], false], theme.map.selected, theme.map.trek ?? '#c2410c'], 'line-width': ['case', ['boolean', ['get', 'focused'], false], 3.5, 2] },
    },
  ];
  const peakLayers: LayerSpecification[] = [
    {
      id: 'peaks-point', type: 'circle', source: 'peaks',
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4, 8, 7],
        'circle-color': ['case', ['get', 'bagged'], theme.map.visited, theme.map.pinStroke],
        'circle-stroke-color': ['case', ['get', 'bagged'], theme.map.pinStroke, theme.map.trek],
        'circle-stroke-width': 2,
      },
    },
    {
      id: 'peaks-label', type: 'symbol', source: 'peaks', minzoom: 3,
      layout: { 'text-field': ['concat', ['get', 'name'], '\n', ['get', 'ele']], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-offset': [0, 1], 'text-anchor': 'top', 'text-optional': true },
      paint: { 'text-color': theme.map.label, 'text-halo-color': theme.map.labelHalo, 'text-halo-width': 1.4 },
    },
  ];
  const trekHover: LayerSpecification[] = [
    { id: 'trek-hover', type: 'circle', source: 'trek-hover', paint: { 'circle-radius': 7, 'circle-color': theme.map.selected, 'circle-stroke-color': theme.map.pinStroke, 'circle-stroke-width': 2.5 } },
  ];
  const tripStops: LayerSpecification[] = [
    {
      id: 'trip-stops', type: 'circle', source: 'trip-stops',
      paint: { 'circle-color': theme.ui.accent, 'circle-radius': 10, 'circle-stroke-color': theme.map.pinStroke, 'circle-stroke-width': 2 },
    },
    {
      id: 'trip-stops-n', type: 'symbol', source: 'trip-stops',
      layout: { 'text-field': ['to-string', ['get', 'n']], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-allow-overlap': true, 'text-ignore-placement': true },
      paint: { 'text-color': theme.ui.accentText },
    },
  ];
  const pins: LayerSpecification[] = [
    {
      id: 'pins-cluster', type: 'circle', source: 'pins', filter: ['has', 'point_count'],
      paint: {
        'circle-color': theme.map.pin, 'circle-opacity': 0.85, 'circle-stroke-color': theme.map.pinStroke, 'circle-stroke-width': 1.5,
        'circle-radius': ['step', ['get', 'point_count'], 11, 10, 14, 50, 18, 200, 23],
      },
    },
    {
      id: 'pins-count', type: 'symbol', source: 'pins', filter: ['has', 'point_count'],
      layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': ['Noto Sans Medium'], 'text-size': 11, 'text-allow-overlap': true },
      paint: { 'text-color': theme.map.pinStroke },
    },
    {
      id: 'pins-point', type: 'circle', source: 'pins', filter: ['!', ['has', 'point_count']],
      paint: {
        'circle-color': ['match', ['get', 'status'], 'visited', theme.map.visited, 'wishlist', theme.map.wishlist, 'planned', theme.map.planned, theme.map.pin],
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 4.5, 8, 7],
        'circle-stroke-color': ['case', ['boolean', ['get', 'selected'], false], theme.map.selected, ['match', ['get', 'status'], 'none', theme.map.pinStroke, theme.map.pin]],
        'circle-stroke-width': ['case', ['boolean', ['get', 'selected'], false], 3, 2],
      },
    },
    {
      id: 'pins-label', type: 'symbol', source: 'pins', minzoom: 4, filter: ['!', ['has', 'point_count']],
      layout: {
        'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-offset': [0, 1.1],
        'text-anchor': 'top', 'text-optional': true, 'text-max-width': 9,
        // Wide enough to push away the map's own name for the same town, which would read as a double.
        'text-padding': 16,
      },
      paint: { 'text-color': theme.map.label, 'text-halo-color': theme.map.labelHalo, 'text-halo-width': 1.5 },
    },
  ];

  const districtLayers: LayerSpecification[] = [];
  if (o.districts) {
    sources.districts = { type: 'vector', tiles: [`${base}/tiles/districts/{z}/{x}/{y}`], minzoom: 4, maxzoom: o.districts.maxzoom, attribution: 'Districts: geoBoundaries' };
    const common = { source: 'districts', 'source-layer': 'districts', minzoom: 4, layout: { visibility: 'none' } } as const;
    districtLayers.push(
      { ...common, id: 'district-fill', type: 'fill', paint: { 'fill-color': statusColor(theme) as never, 'fill-opacity': districtOpacity(theme, o.mode) as never } },
      { ...common, id: 'district-line', type: 'line', minzoom: 4.8, paint: { 'line-color': theme.map.border1, 'line-width': ['interpolate', ['linear'], ['zoom'], 5, 0.4, 10, 1.1], 'line-opacity': ['interpolate', ['linear'], ['zoom'], 4.8, 0, 5.6, 0.6] } },
      { ...common, id: 'district-selected', type: 'line', paint: { 'line-color': theme.map.selected, 'line-width': ['case', ['boolean', ['feature-state', 'selected'], false], 2.5, 0] } },
    );
  }

  const isDark = /dark|black/.test(theme.flavor);
  const layers = [...below, ...shading, ...districtLayers.slice(0, 2), ...above, ...borders, ...districtLayers.slice(2), ...treks, ...trips, ...labels, ...pins, ...peakLayers, ...tripStops, ...trekHover];
  const k = o.textScale ?? 1;
  return {
    version: 8,
    projection: { type: o.globe ? 'globe' : 'mercator' },
    sky: {
      'sky-color': isDark ? '#0b1220' : '#bcd9ea',
      'horizon-color': isDark ? '#1d2b3a' : '#f2f6f8',
      'fog-color': theme.map.water,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 5, 1, 7, 0],
    },
    glyphs: `${base}/glyphs/{fontstack}/{range}.pbf`,
    sprite: o.basemap ? `${base}/sprites/${theme.flavor === 'dark' ? 'dark' : 'light'}` : undefined,
    sources,
    layers: layers.map((l) => enlarge(l, k)),
  } as StyleSpecification;
}
