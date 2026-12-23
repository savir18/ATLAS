/** Turns derived status into map feature states and pin features. Pure. */
import type { FeatureCollection, Point } from 'geojson';
import { fuzzy, yearOf } from '../core/dates';
import type { PlaceStatus, StatusResult } from '../core/status';
import type { PlaceRow, VisitRow } from '../core/types';
import type { AreaState } from './controller';

export interface ShadingRef {
  countryFids: Map<string, number[]>;
  admin1: { code: string; fid: number; iso2: string }[];
}

export function shadingMaps(status: StatusResult, ref: ShadingRef, shadeRegions: boolean): { countries: Map<number, AreaState>; regions: Map<number, AreaState> } {
  const countries = new Map<number, AreaState>();
  for (const [iso2, s] of status.countries) {
    if (s.status === 'none') continue;
    for (const fid of ref.countryFids.get(iso2) ?? []) countries.set(fid, s.status);
  }
  const regions = new Map<number, AreaState>();
  if (shadeRegions) {
    for (const r of ref.admin1) {
      const rs = status.regions.get(r.code);
      if (!rs || rs.status === 'none') continue;
      const cs = status.countries.get(r.iso2)?.status ?? 'none';
      if (rs.status === 'visited' && cs === 'partial') regions.set(r.fid, 'visited');
      else if (rs.status === 'wishlist' && cs !== 'visited' && cs !== 'wishlist') regions.set(r.fid, 'wishlist');
    }
  }
  return { countries, regions };
}

export interface PinFilters {
  visited: boolean;
  wishlist: boolean;
  other: boolean;
  yearFrom: number | null;
  yearTo: number | null;
  companion: string | null;
}

/** Visits that pass the year and companion filters. */
export function filterVisits(visits: VisitRow[], f: PinFilters): VisitRow[] {
  if (f.yearFrom === null && f.yearTo === null && !f.companion) return visits;
  return visits.filter((v) => {
    if (f.companion && !(v.companions ?? []).some((c) => c.toLowerCase() === f.companion!.toLowerCase())) return false;
    if (f.yearFrom !== null || f.yearTo !== null) {
      const y = yearOf(fuzzy(v.start_date, v.date_precision));
      if (y === null) return false;
      if (f.yearFrom !== null && y < f.yearFrom) return false;
      if (f.yearTo !== null && y > f.yearTo) return false;
    }
    return true;
  });
}

export function pinFeatures(places: PlaceRow[], status: Map<string, PlaceStatus>, f: PinFilters, selectedId: string | null): FeatureCollection<Point> {
  const features = [];
  for (const p of places) {
    if (p.deleted_at || p.lat === null || p.lon === null) continue;
    if (p.type === 'country' || p.type === 'region') continue;
    const s = status.get(p.id) ?? 'none';
    if (s === 'visited' && !f.visited) continue;
    if ((s === 'wishlist' || s === 'planned') && !f.wishlist) continue;
    if (s === 'none' && !f.other) continue;
    if ((f.yearFrom !== null || f.yearTo !== null || f.companion) && s !== 'visited') continue;
    features.push({
      type: 'Feature' as const,
      id: undefined,
      properties: { id: p.id, name: p.name, status: s, selected: p.id === selectedId },
      geometry: { type: 'Point' as const, coordinates: [p.lon, p.lat] },
    });
  }
  return { type: 'FeatureCollection', features };
}

// ---------- trips ----------
import { arcGeometry, curvedLine } from '../core/geo/arc';
import { legModeFor, type LegRow, type StopRow, type TripRow } from '../core/trips';
import type { Feature, LineString, MultiLineString } from 'geojson';

export function tripFeatures(
  trips: TripRow[],
  stopsByTrip: Map<string, StopRow[]>,
  legs: LegRow[],
  placeById: Map<string, PlaceRow>,
  focusId: string | null,
): { lines: FeatureCollection<MultiLineString | LineString>; stops: FeatureCollection<Point> } {
  const lines: Feature<MultiLineString>[] = [];
  const stops: Feature<Point>[] = [];
  for (const t of trips) {
    if (t.deleted_at) continue;
    const focused = t.id === focusId;
    if (t.status === 'idea' && !focused) continue;
    const list = (stopsByTrip.get(t.id) ?? []).map((s) => ({ s, p: placeById.get(s.place_id) })).filter((x) => x.p && x.p.lat !== null && x.p.lon !== null);
    list.forEach(({ s, p }, i) => {
      if (focused) stops.push({ type: 'Feature', properties: { n: i + 1, placeId: p!.id, stopId: s.id, name: p!.name }, geometry: { type: 'Point', coordinates: [p!.lon!, p!.lat!] } });
    });
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1];
      const b = list[i];
      const mode = legModeFor(legs, a.s.id, b.s.id, null);
      const from: [number, number] = [a.p!.lon!, a.p!.lat!];
      const to: [number, number] = [b.p!.lon!, b.p!.lat!];
      const geometry = mode === 'flight' ? arcGeometry(from, to) : curvedLine(from, to);
      lines.push({ type: 'Feature', properties: { tripId: t.id, status: t.status, focused, mode }, geometry });
    }
  }
  return { lines: { type: 'FeatureCollection', features: lines }, stops: { type: 'FeatureCollection', features: stops } };
}
