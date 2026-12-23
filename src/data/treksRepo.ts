/** Treks: GPX import, metadata, stops. One transaction per write. */
import { processGpx, trackBbox, type ProcessedTrack } from '../core/gpx/gpx';
import { STATS_VERSION } from '../core/gpx/params';
import { nowIso, uuidv7 } from '../core/ids';
import { bridge, type Stmt } from './bridge';
import { emitChange } from './events';
import { locate, pushUndo } from './repo';

export interface TrekRow {
  id: string;
  place_id: string;
  name: string;
  track_geojson: string | null;
  distance_km: number | null;
  ascent_m: number | null;
  descent_m: number | null;
  min_elev_m: number | null;
  max_elev_m: number | null;
  duration_s: number | null;
  moving_time_s: number | null;
  stats_version: number;
  difficulty: string | null;
  start_date: string | null;
  end_date: string | null;
  date_precision: 'day' | 'month' | 'year' | 'unknown';
  weather: string | null;
  gear: string | null;
  rating: number | null;
  notes: string | null;
  created_at: string;
  deleted_at: string | null;
}

export interface TrekStopRow {
  id: string;
  trek_id: string;
  position: number;
  name: string | null;
  lat: number | null;
  lon: number | null;
  elevation_m: number | null;
  day_number: number | null;
  type: 'camp' | 'pass' | 'summit' | 'village' | 'other' | null;
  deleted_at: string | null;
}

export async function loadTreks(): Promise<{ treks: TrekRow[]; stops: TrekStopRow[] }> {
  const [treks, stops] = await Promise.all([
    bridge.select<TrekRow>('SELECT * FROM treks ORDER BY start_date IS NULL, start_date DESC, created_at DESC'),
    bridge.select<TrekStopRow>('SELECT * FROM trek_stops WHERE deleted_at IS NULL ORDER BY trek_id, position'),
  ]);
  return { treks, stops };
}

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

const isoDay = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString().slice(0, 10));

function guessStopType(name: string | null, type: string | null): TrekStopRow['type'] {
  const s = `${name ?? ''} ${type ?? ''}`.toLowerCase();
  if (/camp|tent|hut|lodge|teahouse|bivouac|refuge/.test(s)) return 'camp';
  if (/pass|col|la\b|saddle/.test(s)) return 'pass';
  if (/summit|peak|top|mount/.test(s)) return 'summit';
  if (/village|town/.test(s)) return 'village';
  return 'other';
}

/** Imports one GPX file: a trek place, the trek, its original file, a visit and waypoint stops. */
export async function importGpx(text: string, fileName: string, locatedWith: string): Promise<{ trekId: string; placeId: string; track: ProcessedTrack; duplicate: boolean }> {
  const track = processGpx(text);
  const hash = await sha256(text);
  const [dup] = await bridge.select<{ trek_id: string }>('SELECT f.trek_id FROM trek_files f JOIN treks t ON t.id = f.trek_id WHERE f.sha256 = ?1 AND t.deleted_at IS NULL', [hash]);
  const first = track.segments[0]?.[0] ?? (track.waypoints[0] ? { lat: track.waypoints[0].lat, lon: track.waypoints[0].lon } : null);
  if (!first) throw new Error('no points');
  const loc = await locate(first.lon, first.lat);
  const placeId = uuidv7();
  const trekId = uuidv7();
  const now = nowIso();
  const name = track.name || fileName.replace(/\.gpx$/i, '');
  const s = track.stats;
  const start = isoDay(s.start);
  const end = isoDay(s.end);
  const geometry = { type: 'MultiLineString', coordinates: track.display.map((seg) => seg.map((p) => [Math.round(p.lon * 1e6) / 1e6, Math.round(p.lat * 1e6) / 1e6, p.ele === null ? null : Math.round(p.ele)])) };
  const stmts: Stmt[] = [
    {
      sql: `INSERT INTO places(id, type, name, lat, lon, country_iso2, admin1_code, located_with, created_at, updated_at)
            VALUES (?1,'trek',?2,?3,?4,?5,?6,?7,?8,?8)`,
      params: [placeId, name, first.lat, first.lon, loc.iso2, loc.admin1, locatedWith, now],
    },
    {
      sql: `INSERT INTO treks(id, place_id, name, track_geojson, distance_km, ascent_m, descent_m, min_elev_m, max_elev_m, duration_s, moving_time_s,
              stats_version, start_date, end_date, date_precision, created_at, updated_at)
            VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?16,?16)`,
      params: [trekId, placeId, name, JSON.stringify(geometry), s.distanceKm, s.ascentM, s.descentM, s.minEleM, s.maxEleM, s.durationS, s.movingTimeS, STATS_VERSION, start, end, start ? 'day' : 'unknown', now],
    },
    {
      sql: `INSERT INTO visits(id, place_id, start_date, end_date, date_precision, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)`,
      params: [uuidv7(), placeId, start, end && end !== start ? end : null, start ? 'day' : 'unknown', now],
    },
  ];
  track.waypoints.forEach((w, i) => {
    stmts.push({
      sql: `INSERT INTO trek_stops(id, trek_id, position, name, lat, lon, elevation_m, type, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)`,
      params: [uuidv7(), trekId, i, w.name, w.lat, w.lon, w.ele, guessStopType(w.name, w.type), now],
    });
  });
  await bridge.batch(stmts);
  await bridge.saveTrekFile(trekId, fileName, hash, text);
  emitChange(['places', 'visits', 'treks']);
  pushUndo({
    label: 'undo.importTrek',
    stmts: [
      { sql: 'UPDATE treks SET deleted_at = ?2 WHERE id = ?1', params: [trekId, nowIso()] },
      { sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1', params: [placeId, nowIso()] },
    ],
    tables: ['places', 'visits', 'treks'],
  });
  return { trekId, placeId, track, duplicate: !!dup };
}

export async function updateTrek(id: string, f: Partial<Pick<TrekRow, 'name' | 'difficulty' | 'weather' | 'gear' | 'rating' | 'notes'>>): Promise<void> {
  const keys = Object.keys(f) as (keyof typeof f)[];
  if (!keys.length) return;
  const stmts: Stmt[] = [{ sql: `UPDATE treks SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')}, updated_at = ?${keys.length + 2} WHERE id = ?1`, params: [id, ...keys.map((k) => f[k] ?? null), nowIso()] }];
  if (f.name) stmts.push({ sql: 'UPDATE places SET name = ?2 WHERE id = (SELECT place_id FROM treks WHERE id = ?1)', params: [id, f.name] });
  await bridge.batch(stmts);
  emitChange(['treks', 'places']);
}

export async function deleteTrek(t: TrekRow): Promise<void> {
  const stamp = nowIso();
  await bridge.batch([
    { sql: 'UPDATE treks SET deleted_at = ?2 WHERE id = ?1', params: [t.id, stamp] },
    { sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1', params: [t.place_id, stamp] },
    { sql: 'UPDATE visits SET deleted_at = ?2 WHERE place_id = ?1 AND deleted_at IS NULL', params: [t.place_id, stamp] },
  ]);
  emitChange(['treks', 'places', 'visits']);
  pushUndo({
    label: 'undo.deleteTrek',
    stmts: [
      { sql: 'UPDATE treks SET deleted_at = NULL WHERE id = ?1', params: [t.id] },
      { sql: 'UPDATE places SET deleted_at = NULL WHERE id = ?1', params: [t.place_id] },
      { sql: 'UPDATE visits SET deleted_at = NULL WHERE place_id = ?1 AND deleted_at = ?2', params: [t.place_id, stamp] },
    ],
    tables: ['treks', 'places', 'visits'],
  });
}

export async function updateTrekStop(id: string, f: Partial<Pick<TrekStopRow, 'name' | 'day_number' | 'type'>>): Promise<void> {
  const keys = Object.keys(f) as (keyof typeof f)[];
  await bridge.batch([{ sql: `UPDATE trek_stops SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')} WHERE id = ?1`, params: [id, ...keys.map((k) => f[k] ?? null)] }]);
  emitChange(['treks']);
}

export async function addTrekStop(trekId: string, position: number, lat: number, lon: number, ele: number | null, type: TrekStopRow['type'], name: string): Promise<void> {
  const now = nowIso();
  await bridge.batch([{
    sql: 'INSERT INTO trek_stops(id, trek_id, position, name, lat, lon, elevation_m, type, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)',
    params: [uuidv7(), trekId, position, name, lat, lon, ele, type, now],
  }]);
  emitChange(['treks']);
}

export async function removeTrekStop(id: string): Promise<void> {
  await bridge.batch([{ sql: 'UPDATE trek_stops SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }]);
  emitChange(['treks']);
}

export function trekBbox(t: TrekRow): [number, number, number, number] | null {
  if (!t.track_geojson) return null;
  const g = JSON.parse(t.track_geojson) as { coordinates: [number, number, number | null][][] };
  return trackBbox(g.coordinates.map((s) => s.map(([lon, lat, ele]) => ({ lat, lon, ele, time: null }))));
}

/** Full-detail segments from the stored original file, for the profile and peak detection. */
export async function trekSegments(t: TrekRow): Promise<ProcessedTrack | null> {
  const text = await bridge.readTrekFile(t.id);
  return text ? processGpx(text) : null;
}
