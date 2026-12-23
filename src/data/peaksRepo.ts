/** Peaks: bundled and user lists, ascents. */
import { nowIso, uuidv7 } from '../core/ids';
import type { AscentRow, PeakRow } from '../core/peaks';
import { prefixQuery } from '../core/search/normalize';
import { bridge, type Stmt } from './bridge';
import { emitChange } from './events';
import { pushUndo } from './repo';

export interface ListRow {
  id: string;
  name: string;
  description: string | null;
  source: string | null;
  user: boolean;
  count: number;
}

export async function loadLists(): Promise<ListRow[]> {
  const bundled = await bridge
    .select<Omit<ListRow, 'user'>>(`SELECT l.id, l.name, l.description, l.source, (SELECT count(*) FROM ref.peak_list_items i WHERE i.list_id = l.id) AS count FROM ref.peak_lists l ORDER BY l.position`)
    .catch(() => []);
  const user = await bridge.select<Omit<ListRow, 'user'>>(
    `SELECT l.id, l.name, l.description, 'Your list' AS source, (SELECT count(*) FROM user_peak_list_items i WHERE i.list_id = l.id) AS count FROM user_peak_lists l WHERE l.deleted_at IS NULL ORDER BY l.created_at`,
  );
  return [...bundled.map((l) => ({ ...l, user: false })), ...user.map((l) => ({ ...l, user: true }))];
}

/** Peaks of a list. User lists may hold reference peaks or custom ones (stored as places). */
export async function listPeaks(list: ListRow): Promise<PeakRow[]> {
  if (!list.user) {
    return bridge.select<PeakRow>(
      `SELECT p.id, p.name, p.lat, p.lon, p.elevation_m, p.country_iso2, i.note, i.position FROM ref.peak_list_items i JOIN ref.peaks p ON p.id = i.peak_id WHERE i.list_id = ?1 ORDER BY i.position`,
      [list.id],
    );
  }
  const items = await bridge.select<{ peak_id: string; position: number }>('SELECT peak_id, position FROM user_peak_list_items WHERE list_id = ?1 ORDER BY position', [list.id]);
  const out: PeakRow[] = [];
  for (const it of items) {
    if (it.peak_id.startsWith('place:')) {
      const [p] = await bridge.select<{ id: string; name: string; lat: number; lon: number; notes: string | null; country_iso2: string | null }>('SELECT id, name, lat, lon, notes, country_iso2 FROM places WHERE id = ?1', [it.peak_id.slice(6)]);
      if (p) out.push({ id: it.peak_id, name: p.name, lat: p.lat, lon: p.lon, elevation_m: p.notes && /^\d+$/.test(p.notes) ? Number(p.notes) : null, country_iso2: p.country_iso2, position: it.position });
    } else {
      const [p] = await bridge.select<PeakRow>('SELECT id, name, lat, lon, elevation_m, country_iso2 FROM ref.peaks WHERE id = ?1', [it.peak_id]).catch(() => []);
      if (p) out.push({ ...p, position: it.position });
    }
  }
  return out;
}

export async function loadAscents(): Promise<AscentRow[]> {
  return bridge.select<AscentRow>('SELECT * FROM peak_ascents WHERE deleted_at IS NULL ORDER BY date');
}

export async function peaksByIds(ids: string[]): Promise<Map<string, PeakRow>> {
  const out = new Map<string, PeakRow>();
  const ref = ids.filter((i) => !i.startsWith('place:'));
  for (let i = 0; i < ref.length; i += 400) {
    const chunk = ref.slice(i, i + 400);
    const rows = await bridge.select<PeakRow>(`SELECT id, name, lat, lon, elevation_m, country_iso2 FROM ref.peaks WHERE id IN (${chunk.map((_, k) => `?${k + 1}`).join(',')})`, chunk).catch(() => []);
    for (const r of rows) out.set(r.id, r);
  }
  return out;
}

export async function peaksInBbox(bbox: [number, number, number, number], limit = 5000): Promise<PeakRow[]> {
  const [x0, y0, x1, y1] = bbox;
  return bridge
    .select<PeakRow>(
      `SELECT p.id, p.name, p.lat, p.lon, p.elevation_m, p.country_iso2 FROM ref.peaks_rtree r JOIN ref.peaks p ON p.rid = r.rid
       WHERE r.minx >= ?1 AND r.maxx <= ?3 AND r.miny >= ?2 AND r.maxy <= ?4 LIMIT ${limit}`,
      [x0, y0, x1, y1],
    )
    .catch(() => []);
}

export async function searchPeaks(q: string, limit = 10): Promise<PeakRow[]> {
  const pq = prefixQuery(q);
  if (!pq) return [];
  return bridge
    .select<PeakRow>(`SELECT p.id, p.name, p.lat, p.lon, p.elevation_m, p.country_iso2 FROM ref.peaks_fts f JOIN ref.peaks p ON p.rid = f.rowid WHERE peaks_fts MATCH ?1 ORDER BY p.elevation_m DESC LIMIT ${limit}`, [pq])
    .catch(() => []);
}

export async function logAscent(peakId: string, date: string | null, precision: AscentRow['date_precision'], opts: { trekId?: string | null; detected?: boolean; notes?: string | null } = {}): Promise<string> {
  const id = uuidv7();
  const now = nowIso();
  await bridge.batch([{
    sql: `INSERT INTO peak_ascents(id, peak_id, trek_id, date, date_precision, detected_from_gpx, notes, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)`,
    params: [id, peakId, opts.trekId ?? null, date, precision, opts.detected ? 1 : 0, opts.notes ?? null, now],
  }]);
  emitChange(['peaks']);
  pushUndo({ label: 'undo.ascent', stmts: [{ sql: 'UPDATE peak_ascents SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }], tables: ['peaks'] });
  return id;
}

export async function deleteAscent(id: string): Promise<void> {
  await bridge.batch([{ sql: 'UPDATE peak_ascents SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }]);
  emitChange(['peaks']);
  pushUndo({ label: 'undo.deleteAscent', stmts: [{ sql: 'UPDATE peak_ascents SET deleted_at = NULL WHERE id = ?1', params: [id] }], tables: ['peaks'] });
}

/** Creates a user list. Peaks matching a reference peak within 300 m by position use it; others become custom places. */
export async function createUserList(name: string, peaks: { name: string; lat: number; lon: number; elevation_m: number | null; country: string | null }[]): Promise<string> {
  const id = uuidv7();
  const now = nowIso();
  const stmts: Stmt[] = [{ sql: 'INSERT INTO user_peak_lists(id, name, created_at, updated_at) VALUES (?1,?2,?3,?3)', params: [id, name, now] }];
  for (const [i, p] of peaks.entries()) {
    const d = 0.003;
    const [match] = await peaksInBbox([p.lon - d, p.lat - d, p.lon + d, p.lat + d], 1);
    let peakId = match?.id;
    if (!peakId) {
      const placeId = uuidv7();
      stmts.push({
        sql: `INSERT INTO places(id, type, name, lat, lon, country_iso2, notes, created_at, updated_at) VALUES (?1,'peak',?2,?3,?4,?5,?6,?7,?7)`,
        params: [placeId, p.name, p.lat, p.lon, p.country, p.elevation_m === null ? null : String(Math.round(p.elevation_m)), now],
      });
      peakId = `place:${placeId}`;
    }
    stmts.push({ sql: 'INSERT OR IGNORE INTO user_peak_list_items(list_id, peak_id, position) VALUES (?1,?2,?3)', params: [id, peakId, i] });
  }
  await bridge.batch(stmts);
  emitChange(['peaks', 'places']);
  return id;
}

export async function addToUserList(listId: string, peakId: string): Promise<void> {
  const [{ n }] = await bridge.select<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM user_peak_list_items WHERE list_id = ?1', [listId]);
  await bridge.batch([{ sql: 'INSERT OR IGNORE INTO user_peak_list_items(list_id, peak_id, position) VALUES (?1,?2,?3)', params: [listId, peakId, n] }]);
  emitChange(['peaks']);
}

export async function deleteUserList(id: string): Promise<void> {
  await bridge.batch([{ sql: 'UPDATE user_peak_lists SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }]);
  emitChange(['peaks']);
}
