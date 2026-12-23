/** Trips, stops and legs. Same rules as repo.ts: one transaction per write, then a change event. */
import { nowIso, uuidv7 } from '../core/ids';
import type { LegMode, LegRow, StopRow, TripRow, TripStatus } from '../core/trips';
import { visitsForCompletion } from '../core/trips';
import { bridge, type Stmt } from './bridge';
import { emitChange } from './events';
import { pushUndo } from './repo';

export async function loadTrips(): Promise<{ trips: TripRow[]; stops: StopRow[]; legs: LegRow[] }> {
  const [trips, stops, legs] = await Promise.all([
    bridge.select<TripRow>('SELECT * FROM trips ORDER BY start_date IS NULL, start_date DESC, created_at DESC'),
    bridge.select<StopRow>('SELECT * FROM trip_stops WHERE deleted_at IS NULL ORDER BY trip_id, position'),
    bridge.select<LegRow>('SELECT * FROM trip_legs WHERE deleted_at IS NULL'),
  ]);
  return { trips, stops, legs };
}

async function write(stmts: Stmt[]): Promise<void> {
  await bridge.batch(stmts);
  emitChange(['trips']);
}

export async function createTrip(name: string, status: TripStatus = 'idea'): Promise<string> {
  const id = uuidv7();
  const now = nowIso();
  await write([{ sql: 'INSERT INTO trips(id, name, status, date_precision, created_at, updated_at) VALUES (?1,?2,?3,\'day\',?4,?4)', params: [id, name, status, now] }]);
  return id;
}

export async function updateTrip(id: string, f: Partial<Pick<TripRow, 'name' | 'start_date' | 'end_date' | 'date_precision' | 'status' | 'notes'>>): Promise<void> {
  const keys = Object.keys(f) as (keyof typeof f)[];
  if (!keys.length) return;
  await write([{
    sql: `UPDATE trips SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')}, updated_at = ?${keys.length + 2} WHERE id = ?1`,
    params: [id, ...keys.map((k) => f[k] ?? null), nowIso()],
  }]);
}

export async function deleteTrip(id: string): Promise<void> {
  const stamp = nowIso();
  await write([{ sql: 'UPDATE trips SET deleted_at = ?2 WHERE id = ?1', params: [id, stamp] }]);
  pushUndo({ label: 'undo.deleteTrip', stmts: [{ sql: 'UPDATE trips SET deleted_at = NULL WHERE id = ?1', params: [id] }], tables: ['trips'] });
}

export async function restoreTrip(id: string): Promise<void> {
  await write([{ sql: 'UPDATE trips SET deleted_at = NULL WHERE id = ?1', params: [id] }]);
}

export async function addStops(tripId: string, placeIds: string[]): Promise<void> {
  const [{ n }] = await bridge.select<{ n: number }>('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM trip_stops WHERE trip_id = ?1 AND deleted_at IS NULL', [tripId]);
  const now = nowIso();
  await write(placeIds.map((p, i) => ({
    sql: 'INSERT INTO trip_stops(id, trip_id, position, place_id, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)',
    params: [uuidv7(), tripId, n + i, p, now],
  })));
}

export async function updateStop(id: string, f: Partial<Pick<StopRow, 'arrive_date' | 'depart_date' | 'notes' | 'links'>>): Promise<void> {
  const keys = Object.keys(f) as (keyof typeof f)[];
  if (!keys.length) return;
  await write([{ sql: `UPDATE trip_stops SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')}, updated_at = ?${keys.length + 2} WHERE id = ?1`, params: [id, ...keys.map((k) => f[k] ?? null), nowIso()] }]);
}

export async function removeStop(id: string): Promise<void> {
  const stamp = nowIso();
  await write([
    { sql: 'UPDATE trip_stops SET deleted_at = ?2 WHERE id = ?1', params: [id, stamp] },
    { sql: 'UPDATE trip_legs SET deleted_at = ?2 WHERE (from_stop_id = ?1 OR to_stop_id = ?1) AND deleted_at IS NULL', params: [id, stamp] },
  ]);
}

/** Renumbers positions in one transaction. `order` is the full list of stop ids. */
export async function reorderStops(order: string[]): Promise<void> {
  await write(order.map((id, i) => ({ sql: 'UPDATE trip_stops SET position = ?2 WHERE id = ?1', params: [id, i] })));
}

export async function setLegMode(tripId: string, fromStop: string, toStop: string, mode: LegMode): Promise<void> {
  const now = nowIso();
  await write([
    { sql: 'UPDATE trip_legs SET deleted_at = ?4 WHERE trip_id = ?1 AND from_stop_id = ?2 AND to_stop_id = ?3 AND deleted_at IS NULL', params: [tripId, fromStop, toStop, now] },
    { sql: 'INSERT INTO trip_legs(id, trip_id, from_stop_id, to_stop_id, mode, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)', params: [uuidv7(), tripId, fromStop, toStop, mode, now] },
  ]);
}

/**
 * "Complete trip": creates one visit per stop under a single batch id and
 * marks the trip completed. Undo deletes the batch and restores the status.
 */
export async function completeTrip(trip: TripRow, stops: StopRow[]): Promise<number> {
  const batch = uuidv7();
  const now = nowIso();
  const planned = visitsForCompletion(stops, trip);
  const stmts: Stmt[] = planned.map((v) => ({
    sql: `INSERT INTO visits(id, place_id, start_date, end_date, date_precision, trip_id, batch_id, created_at, updated_at)
          VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)`,
    params: [uuidv7(), v.placeId, v.start_date, v.end_date, v.date_precision, trip.id, batch, now],
  }));
  stmts.push({ sql: "UPDATE trips SET status = 'completed', updated_at = ?2 WHERE id = ?1", params: [trip.id, now] });
  await bridge.batch(stmts);
  emitChange(['trips', 'visits']);
  pushUndo({
    label: 'undo.completeTrip',
    stmts: [
      { sql: 'DELETE FROM visits WHERE batch_id = ?1', params: [batch] },
      { sql: 'UPDATE trips SET status = ?2 WHERE id = ?1', params: [trip.id, trip.status] },
    ],
    tables: ['trips', 'visits'],
  });
  return planned.length;
}
