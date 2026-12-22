/** Open-format exports. Pure: rows in, text out. */
import type { PlaceStatus } from './status';
import type { PlaceRow, VisitRow } from './types';

export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function placesCsv(places: PlaceRow[], status: Map<string, PlaceStatus>): string {
  const live = places.filter((p) => !p.deleted_at);
  return toCsv(
    ['id', 'name', 'type', 'status', 'lat', 'lon', 'country_iso2', 'region_code', 'wishlist', 'priority', 'notes', 'created_at'],
    live.map((p) => [p.id, p.name, p.type, status.get(p.id) ?? 'none', p.lat, p.lon, p.country_iso2, p.admin1_code, p.wishlist ? 1 : 0, p.priority, p.notes, p.created_at]),
  );
}

export function visitsCsv(visits: VisitRow[], places: PlaceRow[]): string {
  const byId = new Map(places.map((p) => [p.id, p]));
  const live = visits.filter((v) => !v.deleted_at && byId.has(v.place_id) && !byId.get(v.place_id)!.deleted_at);
  return toCsv(
    ['visit_id', 'place_id', 'place_name', 'country_iso2', 'start_date', 'end_date', 'date_precision', 'rating', 'companions', 'notes'],
    live.map((v) => {
      const p = byId.get(v.place_id)!;
      return [v.id, v.place_id, p.name, p.country_iso2, v.start_date, v.end_date, v.date_precision, v.rating, (v.companions ?? []).join('; '), v.notes];
    }),
  );
}

export function placesGeoJson(places: PlaceRow[], status: Map<string, PlaceStatus>, visitCount: Map<string, number>): string {
  const features = places
    .filter((p) => !p.deleted_at && p.lat !== null && p.lon !== null)
    .map((p) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      properties: {
        id: p.id, name: p.name, type: p.type, status: status.get(p.id) ?? 'none', visits: visitCount.get(p.id) ?? 0,
        country_iso2: p.country_iso2, region_code: p.admin1_code, wishlist: !!p.wishlist, priority: p.priority, notes: p.notes,
      },
    }));
  return JSON.stringify({ type: 'FeatureCollection', features }, null, 1);
}
