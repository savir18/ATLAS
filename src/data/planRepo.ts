/** Packing lists, budgets, goals and photos. One transaction per write, then a change event. */
import { nowIso, uuidv7 } from '../core/ids';
import type { ExpenseRow } from '../core/tripTools';
import type { GoalMetric, GoalRow } from '../core/insights';
import { bridge, type SqlValue, type Stmt } from './bridge';
import { emitChange } from './events';
import { nearestCity, pushUndo } from './repo';
import type { PlaceRow } from '../core/types';

// ---------- packing ----------
export interface PackItem {
  id: string;
  trip_id: string;
  category: string;
  name: string;
  qty: number;
  packed: number;
}
export function loadItems(tripId: string): Promise<PackItem[]> {
  return bridge.select<PackItem>('SELECT id, trip_id, category, name, qty, packed FROM trip_items WHERE trip_id = ?1 AND deleted_at IS NULL ORDER BY category, created_at, id', [tripId]);
}
/** Adds items the list does not have yet; returns how many were new. */
export async function addItems(tripId: string, items: { category: string; name: string; qty: number }[]): Promise<number> {
  const have = new Set((await loadItems(tripId)).map((x) => x.name.trim().toLowerCase()));
  const now = nowIso();
  const fresh = items.filter((x) => x.name.trim() && !have.has(x.name.trim().toLowerCase()));
  if (!fresh.length) return 0;
  await bridge.batch(fresh.map((x) => ({
    sql: 'INSERT INTO trip_items(id, trip_id, category, name, qty, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)',
    params: [uuidv7(), tripId, x.category, x.name.trim(), Math.max(1, Math.round(x.qty) || 1), now],
  })));
  emitChange(['trips']);
  return fresh.length;
}
export async function updateItem(id: string, f: { packed?: number; qty?: number; name?: string }): Promise<void> {
  await update('trip_items', id, f);
  emitChange(['trips']);
}
export async function removeItem(id: string): Promise<void> {
  await bridge.execute('UPDATE trip_items SET deleted_at = ?2 WHERE id = ?1', [id, nowIso()]);
  emitChange(['trips']);
}

async function update(table: string, id: string, f: Record<string, SqlValue | undefined>): Promise<void> {
  const keys = Object.keys(f);
  if (!keys.length) return;
  await bridge.execute(`UPDATE ${table} SET ${keys.map((k, i) => `${k} = ?${i + 2}`).join(', ')}, updated_at = ?${keys.length + 2} WHERE id = ?1`, [id, ...keys.map((k) => f[k] ?? null), nowIso()]);
}

// ---------- budget ----------
export interface Budget {
  base: string;
  planned: number | null;
  rates: Record<string, number>;
}
export async function loadBudget(tripId: string): Promise<{ budget: Budget | null; expenses: ExpenseRow[] }> {
  const [[b], expenses] = await Promise.all([
    bridge.select<{ base_currency: string; planned: number | null; rates_json: string }>('SELECT base_currency, planned, rates_json FROM trip_budgets WHERE trip_id = ?1', [tripId]),
    bridge.select<ExpenseRow>('SELECT id, trip_id, date, category, amount, currency, note FROM trip_expenses WHERE trip_id = ?1 AND deleted_at IS NULL ORDER BY date IS NULL, date, created_at', [tripId]),
  ]);
  let rates: Record<string, number> = {};
  try {
    rates = b ? (JSON.parse(b.rates_json) as Record<string, number>) : {};
  } catch {
    rates = {};
  }
  return { budget: b ? { base: b.base_currency, planned: b.planned, rates } : null, expenses };
}
export async function saveBudget(tripId: string, b: Budget): Promise<void> {
  await bridge.execute(
    `INSERT INTO trip_budgets(trip_id, base_currency, planned, rates_json, updated_at) VALUES (?1,?2,?3,?4,?5)
     ON CONFLICT(trip_id) DO UPDATE SET base_currency = excluded.base_currency, planned = excluded.planned, rates_json = excluded.rates_json, updated_at = excluded.updated_at`,
    [tripId, b.base, b.planned, JSON.stringify(b.rates), nowIso()],
  );
  emitChange(['trips']);
}
export async function addExpense(e: Omit<ExpenseRow, 'id'>): Promise<void> {
  await bridge.execute('INSERT INTO trip_expenses(id, trip_id, date, category, amount, currency, note, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)', [uuidv7(), e.trip_id, e.date, e.category, e.amount, e.currency, e.note, nowIso()]);
  emitChange(['trips']);
}
export async function removeExpense(id: string): Promise<void> {
  await bridge.execute('UPDATE trip_expenses SET deleted_at = ?2 WHERE id = ?1', [id, nowIso()]);
  emitChange(['trips']);
  pushUndo({ label: 'undo.expense', stmts: [{ sql: 'UPDATE trip_expenses SET deleted_at = NULL WHERE id = ?1', params: [id] }], tables: ['trips'] });
}
export async function currencyOf(iso2: string | null): Promise<string | null> {
  if (!iso2) return null;
  try {
    const [r] = await bridge.select<{ c: string | null }>('SELECT currency_code AS c FROM ref.country_facts WHERE iso2 = ?1', [iso2]);
    return r?.c ?? null;
  } catch {
    return null;
  }
}

// ---------- time zones ----------
const zoneCache = new Map<string, string | null>();
/** Zone of a place: its own city record, else the nearest city within 150 km, else the country's only zone. */
export async function timezoneOf(p: PlaceRow): Promise<string | null> {
  const key = `${p.ref_kind}:${p.ref_id}:${p.lat}:${p.lon}`;
  if (zoneCache.has(key)) return zoneCache.get(key)!;
  let z: string | null = null;
  if (p.ref_kind === 'city' && p.ref_id) z = (await bridge.select<{ timezone: string | null }>('SELECT timezone FROM ref.cities WHERE geonameid = ?1', [Number(p.ref_id)]))[0]?.timezone ?? null;
  if (!z && p.lat !== null && p.lon !== null) z = (await nearestCity(p.lat, p.lon, 150))?.timezone ?? null;
  if (!z && p.country_iso2) {
    try {
      const [r] = await bridge.select<{ timezones: string }>('SELECT timezones FROM ref.country_facts WHERE iso2 = ?1', [p.country_iso2]);
      const list = JSON.parse(r?.timezones ?? '[]') as string[];
      if (list.length === 1) z = list[0];
    } catch {
      z = null;
    }
  }
  zoneCache.set(key, z);
  return z;
}

// ---------- goals ----------
export function loadGoals(): Promise<GoalRow[]> {
  return bridge.select<GoalRow>('SELECT id, year, metric, target FROM goals ORDER BY year DESC, metric');
}
export async function setGoal(year: number, metric: GoalMetric, target: number | null): Promise<void> {
  if (target === null || !(target > 0)) await bridge.execute('DELETE FROM goals WHERE year = ?1 AND metric = ?2', [year, metric]);
  else
    await bridge.execute('INSERT INTO goals(id, year, metric, target, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5) ON CONFLICT(year, metric) DO UPDATE SET target = excluded.target, updated_at = excluded.updated_at', [uuidv7(), year, metric, target, nowIso()]);
  emitChange(['goals']);
}

// ---------- best months ----------
export async function setBestMonths(placeId: string, months: number[]): Promise<void> {
  await update('places', placeId, { best_months: months.length ? months.join(',') : null });
  emitChange(['places']);
}

// ---------- photos ----------
export interface PhotoRow {
  id: string;
  place_id: string;
  visit_id: string | null;
  file_name: string;
  taken_at: string | null;
  caption: string | null;
}
export interface NewPhoto {
  place_id: string;
  visit_id: string | null;
  file_name: string;
  taken_at: string | null;
  lat: number | null;
  lon: number | null;
  thumb: string;
  sha256: string;
}
/** Metadata only; previews are loaded per place so thousands of photos stay cheap. */
export function loadPhotos(): Promise<PhotoRow[]> {
  return bridge.select<PhotoRow>('SELECT id, place_id, visit_id, file_name, taken_at, caption FROM photos WHERE deleted_at IS NULL ORDER BY taken_at IS NULL, taken_at');
}
export async function thumbs(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await bridge.select<{ id: string; thumb: string }>(`SELECT id, thumb FROM photos WHERE id IN (${ids.map((_, i) => `?${i + 1}`).join(',')})`, ids);
  return new Map(rows.map((r) => [r.id, r.thumb]));
}
export async function knownHashes(): Promise<Set<string>> {
  return new Set((await bridge.select<{ s: string }>('SELECT sha256 AS s FROM photos WHERE deleted_at IS NULL')).map((r) => r.s));
}
export async function addPhotos(list: NewPhoto[]): Promise<void> {
  if (!list.length) return;
  const now = nowIso();
  const ids = list.map(() => uuidv7());
  const stmts: Stmt[] = list.map((p, i) => ({
    sql: 'INSERT INTO photos(id, place_id, visit_id, file_name, taken_at, lat, lon, thumb, sha256, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?10)',
    params: [ids[i], p.place_id, p.visit_id, p.file_name, p.taken_at, p.lat, p.lon, p.thumb, p.sha256, now],
  }));
  await bridge.batch(stmts);
  emitChange(['photos']);
}
export async function setCaption(id: string, caption: string | null): Promise<void> {
  await update('photos', id, { caption });
  emitChange(['photos']);
}
export async function removePhoto(id: string): Promise<void> {
  await bridge.execute('UPDATE photos SET deleted_at = ?2 WHERE id = ?1', [id, nowIso()]);
  emitChange(['photos']);
  pushUndo({ label: 'undo.photo', stmts: [{ sql: 'UPDATE photos SET deleted_at = NULL WHERE id = ?1', params: [id] }], tables: ['photos'] });
}
