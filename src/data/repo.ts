/**
 * Repositories: every read and write of user data goes through here.
 * Each write is one transaction, then emits a DataChanged event naming
 * the tables touched.
 */
import { uuidv7, nowIso } from '../core/ids';
import type { Candidate } from '../core/geo/locate';
import { locateIn } from '../core/geo/locate';
import { bboxAround, haversineKm } from '../core/geo/distance';
import { prefixQuery, rankCities, trigramQuery } from '../core/search/normalize';
import type { Admin1Ref, CountryRef, OverrideRow, OverrideState, PlaceRow, PlaceType, Precision, VisitRow } from '../core/types';
import { bridge, type SqlValue, type Stmt } from './bridge';
import { emitChange, type Table } from './events';
import { parseFactsRow, type CountryFacts } from '../core/facts';
import { planMerge, TABLES, type AnyRow, type Bundle } from '../core/merge';

// ---------- reference data ----------

/** Practical facts for one country; null when the reference build has no facts table or no row. */
export async function countryFacts(iso2: string): Promise<CountryFacts | null> {
  try {
    const rows = await bridge.select<Record<string, unknown>>('SELECT * FROM ref.country_facts WHERE iso2 = ?', [iso2]);
    return rows[0] ? parseFactsRow(rows[0]) : null;
  } catch {
    return null;
  }
}

export interface RefData {
  countries: CountryRef[];
  admin1: (Admin1Ref & { lon: number; lat: number })[];
  countryFids: Map<string, number[]>;
  fidToIso2: Map<number, string>;
  meta: Record<string, string>;
}

export async function loadRef(): Promise<RefData> {
  try {
    const [countries, admin1, features, meta] = await Promise.all([
      bridge.select<CountryRef>(
        'SELECT iso2, iso3, name, official_name, continent, subregion, area_km2, region_count, un_member, un_observer, lat, lon, population, bbox FROM ref.countries ORDER BY name',
      ),
      bridge.select<Admin1Ref & { lon: number; lat: number }>('SELECT code, fid, iso2, name, type, area_km2, lon, lat FROM ref.admin1'),
      bridge.select<{ fid: number; iso2: string | null }>('SELECT fid, iso2 FROM ref.country_features'),
      bridge.select<{ key: string; value: string }>('SELECT key, value FROM ref.meta'),
    ]);
    const countryFids = new Map<string, number[]>();
    const fidToIso2 = new Map<number, string>();
    for (const f of features) {
      if (!f.iso2) continue;
      fidToIso2.set(f.fid, f.iso2);
      if (!countryFids.has(f.iso2)) countryFids.set(f.iso2, []);
      countryFids.get(f.iso2)!.push(f.fid);
    }
    return { countries, admin1, countryFids, fidToIso2, meta: Object.fromEntries(meta.map((m) => [m.key, m.value])) };
  } catch (e) {
    console.error('reference data missing', e);
    return { countries: [], admin1: [], countryFids: new Map(), fidToIso2: new Map(), meta: {} };
  }
}

// ---------- loading user data ----------

export async function loadPlaces(): Promise<PlaceRow[]> {
  return bridge.select<PlaceRow>('SELECT * FROM places ORDER BY created_at');
}

export async function loadVisits(): Promise<VisitRow[]> {
  const visits = await bridge.select<VisitRow>('SELECT * FROM visits ORDER BY start_date IS NULL, start_date, created_at');
  const comps = await bridge.select<{ visit_id: string; name: string }>(
    'SELECT vc.visit_id, c.name FROM visit_companions vc JOIN companions c ON c.id = vc.companion_id ORDER BY c.name',
  );
  const byVisit = new Map<string, string[]>();
  for (const c of comps) {
    if (!byVisit.has(c.visit_id)) byVisit.set(c.visit_id, []);
    byVisit.get(c.visit_id)!.push(c.name);
  }
  for (const v of visits) v.companions = byVisit.get(v.id) ?? [];
  return visits;
}

export async function loadOverrides(): Promise<OverrideRow[]> {
  return bridge.select<OverrideRow>('SELECT * FROM region_overrides');
}

export async function loadSettings(): Promise<Record<string, unknown>> {
  const rows = await bridge.select<{ key: string; value: string }>('SELECT key, value FROM settings');
  const out: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      out[r.key] = JSON.parse(r.value);
    } catch {
      out[r.key] = r.value;
    }
  }
  return out;
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  await bridge.execute('INSERT INTO settings(key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
  emitChange(['settings']);
}

// ---------- undo ----------

export interface UndoEntry {
  label: string;
  stmts: Stmt[];
  tables: Table[];
}
const undoStack: UndoEntry[] = [];

export function pushUndo(e: UndoEntry): void {
  undoStack.push(e);
  if (undoStack.length > 50) undoStack.shift();
}

export async function undoLast(): Promise<UndoEntry | null> {
  const e = undoStack.pop();
  if (!e) return null;
  await bridge.batch(e.stmts);
  emitChange(e.tables);
  return e;
}

export function canUndo(): boolean {
  return undoStack.length > 0;
}

async function write(stmts: Stmt[], tables: Table[]): Promise<void> {
  await bridge.batch(stmts);
  emitChange(tables);
}

// ---------- locating points ----------

const geomCache = new Map<number, Candidate>();

export async function locate(lon: number, lat: number): Promise<{ iso2: string | null; admin1: string | null }> {
  const rows = await bridge.select<{ fid: number; level: string; code: string; iso2: string | null }>(
    `SELECT g.fid, g.level, g.code, g.iso2 FROM ref.admin_rtree r JOIN ref.admin_geom g ON g.fid = r.fid
     WHERE r.minx <= ?1 AND r.maxx >= ?1 AND r.miny <= ?2 AND r.maxy >= ?2`,
    [lon, lat],
  );
  const cands: Candidate[] = [];
  for (const r of rows) {
    let c = geomCache.get(r.fid);
    if (!c) {
      const [g] = await bridge.select<{ geojson: string }>('SELECT geojson FROM ref.admin_geom WHERE fid = ?1', [r.fid]);
      c = { ...r, geometry: JSON.parse(g.geojson) };
      geomCache.set(r.fid, c);
    }
    cands.push(c);
  }
  // Nudge points near coasts: look a little wider when nothing matched.
  let hit = locateIn(lon, lat, cands);
  if (!hit && !cands.length) {
    const wider = await bridge.select<{ fid: number; level: string; code: string; iso2: string | null }>(
      `SELECT g.fid, g.level, g.code, g.iso2 FROM ref.admin_rtree r JOIN ref.admin_geom g ON g.fid = r.fid
       WHERE r.minx <= ?1 + 0.01 AND r.maxx >= ?1 - 0.01 AND r.miny <= ?2 + 0.01 AND r.maxy >= ?2 - 0.01`,
      [lon, lat],
    );
    for (const r of wider) {
      let c = geomCache.get(r.fid);
      if (!c) {
        const [g] = await bridge.select<{ geojson: string }>('SELECT geojson FROM ref.admin_geom WHERE fid = ?1', [r.fid]);
        c = { ...r, geometry: JSON.parse(g.geojson) };
        geomCache.set(r.fid, c);
      }
      cands.push(c);
    }
    hit = locateIn(lon, lat, cands);
  }
  return { iso2: hit?.iso2 ?? null, admin1: hit?.code ?? null };
}

export interface CityRow {
  geonameid: number;
  name: string;
  ascii_name: string;
  alt_names: string;
  country_iso2: string;
  lat: number;
  lon: number;
  population: number | null;
  elevation: number | null;
  timezone: string | null;
  search_text: string;
}

/** Nearest bundled city within maxKm of a point, for snapping a map click. */
export async function nearestCity(lat: number, lon: number, maxKm = 25): Promise<(CityRow & { km: number }) | null> {
  const [x0, y0, x1, y1] = bboxAround(lat, lon, maxKm);
  const rows = await bridge.select<CityRow>(
    `SELECT c.* FROM ref.cities_rtree r JOIN ref.cities c ON c.geonameid = r.id
     WHERE r.minx >= ?1 AND r.maxx <= ?3 AND r.miny >= ?2 AND r.maxy <= ?4`,
    [x0, y0, x1, y1],
  );
  let best: (CityRow & { km: number }) | null = null;
  let bestScore = Infinity;
  for (const r of rows) {
    const km = haversineKm(lat, lon, r.lat, r.lon);
    if (km > maxKm) continue;
    // Prefer bigger places a little: 1 km per order of magnitude of population.
    const score = km - Math.log10((r.population ?? 0) + 1);
    if (score < bestScore) {
      bestScore = score;
      best = { ...r, km };
    }
  }
  return best;
}

export async function searchCities(q: string, limit = 12): Promise<CityRow[]> {
  const pq = prefixQuery(q);
  if (!pq) return [];
  let rows: CityRow[] = [];
  try {
    rows = await bridge.select<CityRow>(
      `SELECT c.* FROM ref.cities_fts f JOIN ref.cities c ON c.geonameid = f.rowid
       WHERE cities_fts MATCH ?1 ORDER BY c.population DESC LIMIT 60`,
      [pq],
    );
  } catch {
    rows = [];
  }
  let fuzzy = false;
  if (rows.length < 3) {
    const tq = trigramQuery(q);
    if (tq) {
      try {
        const more = await bridge.select<CityRow>(
          `SELECT c.* FROM ref.cities_tri f JOIN ref.cities c ON c.geonameid = f.rowid
           WHERE cities_tri MATCH ?1 ORDER BY rank LIMIT 200`,
          [tq],
        );
        const seen = new Set(rows.map((r) => r.geonameid));
        rows = rows.concat(more.filter((r) => !seen.has(r.geonameid)));
        fuzzy = true;
      } catch {
        /* trigram index missing: prefix results only */
      }
    }
  }
  return rankCities(q, rows, fuzzy).slice(0, limit);
}

// ---------- places ----------

export interface NewPlace {
  type: PlaceType;
  name: string;
  lat?: number | null;
  lon?: number | null;
  ref_kind?: string | null;
  ref_id?: string | null;
  country_iso2?: string | null;
  admin1_code?: string | null;
  wishlist?: boolean;
  priority?: 'low' | 'med' | 'high' | null;
  notes?: string | null;
}

export function placeInsert(id: string, p: NewPlace, located: string | null): Stmt {
  const now = nowIso();
  return {
    sql: `INSERT INTO places(id, type, name, lat, lon, ref_kind, ref_id, country_iso2, admin1_code, located_with,
            wishlist, wishlist_added_at, priority, notes, created_at, updated_at)
          VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,?15)`,
    params: [
      id, p.type, p.name, p.lat ?? null, p.lon ?? null, p.ref_kind ?? null, p.ref_id ?? null, p.country_iso2 ?? null,
      p.admin1_code ?? null, located, p.wishlist ? 1 : 0, p.wishlist ? now : null, p.priority ?? null, p.notes ?? null, now,
    ],
  };
}

/** Creates a place, locating it in a country and region when it has coordinates. */
export async function createPlace(p: NewPlace, locatedWith: string): Promise<string> {
  const id = uuidv7();
  const q = { ...p };
  if (q.lat != null && q.lon != null && (q.type === 'town' || q.type === 'custom' || q.type === 'peak' || q.type === 'trek') && !q.admin1_code) {
    const loc = await locate(q.lon, q.lat);
    q.country_iso2 = q.country_iso2 ?? loc.iso2;
    q.admin1_code = loc.admin1;
  }
  await write([placeInsert(id, q, q.lat != null ? locatedWith : null)], ['places']);
  pushUndo({ label: 'undo.addPlace', stmts: [{ sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }], tables: ['places'] });
  return id;
}

/** The single place row standing for a country or region, created on first use. */
export async function ensureAreaPlace(kind: 'country' | 'admin1', code: string, name: string, iso2: string, lat: number | null, lon: number | null, locatedWith: string): Promise<string> {
  const [existing] = await bridge.select<{ id: string }>(
    'SELECT id FROM places WHERE ref_kind = ?1 AND ref_id = ?2 AND deleted_at IS NULL LIMIT 1',
    [kind, code],
  );
  if (existing) return existing.id;
  const id = uuidv7();
  await write(
    [
      placeInsert(
        id,
        {
          type: kind === 'country' ? 'country' : 'region', name, lat, lon, ref_kind: kind, ref_id: code,
          country_iso2: iso2, admin1_code: kind === 'admin1' ? code : null,
        },
        locatedWith,
      ),
    ],
    ['places'],
  );
  return id;
}

export async function updatePlace(id: string, fields: Partial<Pick<PlaceRow, 'name' | 'notes' | 'priority' | 'lat' | 'lon'>>): Promise<void> {
  const keys = Object.keys(fields) as (keyof typeof fields)[];
  if (!keys.length) return;
  const sets = keys.map((k, i) => `${k} = ?${i + 2}`).join(', ');
  const params: SqlValue[] = [id, ...keys.map((k) => (fields[k] ?? null) as SqlValue)];
  const stmts: Stmt[] = [{ sql: `UPDATE places SET ${sets}, updated_at = '${nowIso()}' WHERE id = ?1`, params }];
  if (fields.lat != null && fields.lon != null) {
    const loc = await locate(fields.lon, fields.lat);
    stmts.push({ sql: 'UPDATE places SET country_iso2 = ?2, admin1_code = ?3 WHERE id = ?1', params: [id, loc.iso2, loc.admin1] });
  }
  await write(stmts, ['places']);
}

export async function setWishlist(id: string, on: boolean, priority: 'low' | 'med' | 'high' | null = null): Promise<void> {
  await write(
    [{
      sql: `UPDATE places SET wishlist = ?2, wishlist_added_at = CASE WHEN ?2 = 1 THEN COALESCE(wishlist_added_at, ?3) ELSE NULL END,
              priority = ?4, updated_at = ?3 WHERE id = ?1`,
      params: [id, on ? 1 : 0, nowIso(), on ? priority : null],
    }],
    ['places'],
  );
}

/** Soft delete of a place and its visits, undoable as one step. */
export async function deletePlace(id: string): Promise<void> {
  const stamp = nowIso();
  await write(
    [
      { sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1 AND deleted_at IS NULL', params: [id, stamp] },
      { sql: 'UPDATE visits SET deleted_at = ?2 WHERE place_id = ?1 AND deleted_at IS NULL', params: [id, stamp] },
      { sql: 'UPDATE treks SET deleted_at = ?2 WHERE place_id = ?1 AND deleted_at IS NULL', params: [id, stamp] },
    ],
    ['places', 'visits', 'treks'],
  );
  pushUndo({
    label: 'undo.deletePlace',
    stmts: [
      { sql: 'UPDATE places SET deleted_at = NULL WHERE id = ?1 AND deleted_at = ?2', params: [id, stamp] },
      { sql: 'UPDATE visits SET deleted_at = NULL WHERE place_id = ?1 AND deleted_at = ?2', params: [id, stamp] },
      { sql: 'UPDATE treks SET deleted_at = NULL WHERE place_id = ?1 AND deleted_at = ?2', params: [id, stamp] },
    ],
    tables: ['places', 'visits', 'treks'],
  });
}

export async function restorePlace(id: string): Promise<void> {
  const [p] = await bridge.select<{ deleted_at: string }>('SELECT deleted_at FROM places WHERE id = ?1', [id]);
  if (!p?.deleted_at) return;
  await write(
    [
      { sql: 'UPDATE places SET deleted_at = NULL WHERE id = ?1', params: [id] },
      { sql: 'UPDATE visits SET deleted_at = NULL WHERE place_id = ?1 AND deleted_at = ?2', params: [id, p.deleted_at] },
      { sql: 'UPDATE treks SET deleted_at = NULL WHERE place_id = ?1', params: [id] },
    ],
    ['places', 'visits', 'treks'],
  );
}

/** Permanently removes everything in the trash, children before parents. */
export async function purgeTrash(): Promise<void> {
  const gone = (x: string) => `SELECT id FROM ${x} WHERE deleted_at IS NOT NULL`;
  // Places still used by a live trip or trek stay in the trash.
  const places = `SELECT id FROM places WHERE deleted_at IS NOT NULL
    AND id NOT IN (SELECT place_id FROM trip_stops WHERE deleted_at IS NULL AND trip_id NOT IN (${gone('trips')}))
    AND id NOT IN (SELECT place_id FROM treks WHERE deleted_at IS NULL)`;
  const visits = `SELECT id FROM visits WHERE deleted_at IS NOT NULL OR place_id IN (${places})`;
  const treks = `SELECT id FROM treks WHERE deleted_at IS NOT NULL OR place_id IN (${places})`;
  const stops = `SELECT id FROM trip_stops WHERE deleted_at IS NOT NULL OR trip_id IN (${gone('trips')}) OR place_id IN (${places})`;
  const sql = [
    `DELETE FROM photos WHERE deleted_at IS NOT NULL OR place_id IN (${places})`,
    `UPDATE photos SET visit_id = NULL WHERE visit_id IN (${visits})`,
    `DELETE FROM peak_ascents WHERE deleted_at IS NOT NULL`,
    `UPDATE peak_ascents SET visit_id = NULL WHERE visit_id IN (${visits})`,
    `UPDATE peak_ascents SET trek_id = NULL WHERE trek_id IN (${treks})`,
    `DELETE FROM visit_companions WHERE visit_id IN (${visits})`,
    `DELETE FROM visit_tags WHERE visit_id IN (${visits})`,
    `DELETE FROM visits WHERE id IN (${visits})`,
    `DELETE FROM trek_files WHERE trek_id IN (${treks})`,
    `DELETE FROM trek_companions WHERE trek_id IN (${treks})`,
    `DELETE FROM trek_stops WHERE deleted_at IS NOT NULL OR trek_id IN (${treks})`,
    `DELETE FROM treks WHERE id IN (${treks})`,
    `DELETE FROM trip_legs WHERE deleted_at IS NOT NULL OR trip_id IN (${gone('trips')}) OR from_stop_id IN (${stops}) OR to_stop_id IN (${stops})`,
    `DELETE FROM trip_stops WHERE id IN (${stops})`,
    ...['trip_items', 'trip_expenses'].map((x) => `DELETE FROM ${x} WHERE deleted_at IS NOT NULL OR trip_id IN (${gone('trips')})`),
    `DELETE FROM trip_budgets WHERE trip_id IN (${gone('trips')})`,
    `UPDATE visits SET trip_id = NULL WHERE trip_id IN (${gone('trips')})`,
    `DELETE FROM trips WHERE deleted_at IS NOT NULL`,
    `DELETE FROM place_tags WHERE place_id IN (${places})`,
    `DELETE FROM places WHERE id IN (${places})`,
  ];
  await write(sql.map((q) => ({ sql: q })), ['places', 'visits', 'trips', 'treks', 'peaks', 'photos']);
  // The undo history may point at rows that no longer exist.
  undoStack.length = 0;
}

// ---------- visits ----------

export interface VisitInput {
  start_date: string | null;
  end_date: string | null;
  date_precision: Precision;
  notes: string | null;
  rating: number | null;
  companions: string[];
}

async function companionStmts(visitId: string, names: string[]): Promise<Stmt[]> {
  const stmts: Stmt[] = [{ sql: 'DELETE FROM visit_companions WHERE visit_id = ?1', params: [visitId] }];
  const clean = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  for (const name of clean) {
    const now = nowIso();
    stmts.push({ sql: 'INSERT INTO companions(id, name, created_at, updated_at) VALUES (?1, ?2, ?3, ?3) ON CONFLICT(name) DO NOTHING', params: [uuidv7(), name, now] });
    stmts.push({ sql: 'INSERT OR IGNORE INTO visit_companions(visit_id, companion_id) SELECT ?1, id FROM companions WHERE name = ?2', params: [visitId, name] });
  }
  return stmts;
}

export async function createVisit(placeId: string, v: VisitInput): Promise<string> {
  const id = uuidv7();
  const now = nowIso();
  await write(
    [
      {
        sql: `INSERT INTO visits(id, place_id, start_date, end_date, date_precision, notes, rating, created_at, updated_at)
              VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?8)`,
        params: [id, placeId, v.start_date, v.end_date, v.date_precision, v.notes, v.rating, now],
      },
      ...(await companionStmts(id, v.companions)),
    ],
    ['visits'],
  );
  pushUndo({ label: 'undo.addVisit', stmts: [{ sql: 'UPDATE visits SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] }], tables: ['visits'] });
  return id;
}

export async function updateVisit(id: string, v: VisitInput): Promise<void> {
  await write(
    [
      {
        sql: `UPDATE visits SET start_date = ?2, end_date = ?3, date_precision = ?4, notes = ?5, rating = ?6, updated_at = ?7 WHERE id = ?1`,
        params: [id, v.start_date, v.end_date, v.date_precision, v.notes, v.rating, nowIso()],
      },
      ...(await companionStmts(id, v.companions)),
    ],
    ['visits'],
  );
}

export async function deleteVisit(id: string): Promise<void> {
  const stamp = nowIso();
  await write([{ sql: 'UPDATE visits SET deleted_at = ?2 WHERE id = ?1', params: [id, stamp] }], ['visits']);
  pushUndo({ label: 'undo.deleteVisit', stmts: [{ sql: 'UPDATE visits SET deleted_at = NULL WHERE id = ?1', params: [id] }], tables: ['visits'] });
}

// ---------- overrides ----------

export async function setOverride(level: 'country' | 'admin1', code: string, state: OverrideState | null): Promise<void> {
  const [prev] = await bridge.select<{ state: string; note: string | null }>('SELECT state, note FROM region_overrides WHERE level = ?1 AND code = ?2', [level, code]);
  const stmt: Stmt = state
    ? {
        sql: `INSERT INTO region_overrides(level, code, state, updated_at) VALUES (?1,?2,?3,?4)
              ON CONFLICT(level, code) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at`,
        params: [level, code, state, nowIso()],
      }
    : { sql: 'DELETE FROM region_overrides WHERE level = ?1 AND code = ?2', params: [level, code] };
  await write([stmt], ['region_overrides']);
  pushUndo({
    label: 'undo.override',
    stmts: [
      prev
        ? { sql: 'INSERT OR REPLACE INTO region_overrides(level, code, state, note, updated_at) VALUES (?1,?2,?3,?4,?5)', params: [level, code, prev.state, prev.note, nowIso()] }
        : { sql: 'DELETE FROM region_overrides WHERE level = ?1 AND code = ?2', params: [level, code] },
    ],
    tables: ['region_overrides'],
  });
}

// ---------- import / export ----------

export const EXPORT_FORMAT = 'atlas-export';
export const EXPORT_VERSION = 2;
/** Settings that belong to one computer, or that must never leave it. */
const LOCAL_SETTINGS = new Set(['camera', 'backup']);

async function loadBundle(): Promise<Bundle> {
  const out: Bundle = {};
  for (const x of TABLES) out[x] = await bridge.select(`SELECT * FROM ${x}`);
  return out;
}

/** Everything the user has entered, including original GPX files. The backup passphrase is never included. */
export async function exportAll(): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { format: EXPORT_FORMAT, version: EXPORT_VERSION, exported_at: nowIso(), ...(await loadBundle()) };
  const files = await bridge.select<{ trek_id: string; original_name: string | null; sha256: string | null }>('SELECT trek_id, original_name, sha256 FROM trek_files');
  out.trek_files = await Promise.all(files.map(async (f) => ({ ...f, gpx: await bridge.readTrekFile(f.trek_id) })));
  out.settings = (await bridge.select<{ key: string; value: string }>('SELECT * FROM settings')).filter((r) => !LOCAL_SETTINGS.has(r.key));
  return out;
}

export interface ImportResult {
  added: number;
  merged: number;
  dropped: number;
  places: number;
  visits: number;
  trips: number;
  treks: number;
}

/**
 * Imports an export file on top of the current data. Equivalent places, visits, trips and
 * companions are linked rather than duplicated, so a friend's file can be merged in too.
 */
export async function importAll(data: Record<string, unknown>): Promise<ImportResult> {
  if (!data || data.format !== EXPORT_FORMAT) throw new Error('not an Atlas export file');
  if (Number(data.version) > EXPORT_VERSION) throw new Error(`this file was made by a newer version of Atlas (format ${data.version})`);
  const existing = await loadBundle();
  const fresh = !existing.places!.length && !existing.trips!.length;
  const incoming: Bundle = {};
  for (const x of TABLES) if (Array.isArray(data[x])) incoming[x] = data[x] as AnyRow[];
  const plan = planMerge(existing, incoming);
  const stmts: Stmt[] = [];
  for (const x of TABLES) {
    const rows = plan.rows[x] ?? [];
    if (!rows.length) continue;
    const known = new Set((await bridge.select<{ name: string }>('SELECT name FROM pragma_table_info(?1)', [x])).map((c) => c.name));
    for (const r of rows) {
      const cols = Object.keys(r).filter((c) => known.has(c));
      stmts.push({ sql: `INSERT OR IGNORE INTO ${x}(${cols.join(',')}) VALUES (${cols.map((_, i) => `?${i + 1}`).join(',')})`, params: cols.map((c) => r[c] as SqlValue) });
    }
  }
  if (fresh && Array.isArray(data.settings))
    for (const r of data.settings as { key: string; value: string }[])
      if (!LOCAL_SETTINGS.has(r.key)) stmts.push({ sql: 'INSERT OR IGNORE INTO settings(key, value) VALUES (?1, ?2)', params: [r.key, r.value] });
  if (stmts.length) await bridge.batch(stmts);
  const newTreks = new Set((plan.rows.treks ?? []).map((r) => r.id));
  for (const f of (data.trek_files as { trek_id: string; original_name: string | null; sha256: string | null; gpx: string | null }[] | undefined) ?? [])
    if (newTreks.has(f.trek_id) && f.gpx) await bridge.saveTrekFile(f.trek_id, f.original_name ?? 'track.gpx', f.sha256 ?? '', f.gpx);
  emitChange(['places', 'visits', 'region_overrides', 'trips', 'treks', 'peaks', 'photos', 'goals']);
  const count = (x: string) => plan.rows[x]?.length ?? 0;
  return { added: stmts.length, merged: plan.merged, dropped: plan.dropped, places: count('places'), visits: count('visits'), trips: count('trips'), treks: count('treks') };
}

// ---------- CSV import ----------
import type { ImportRow } from '../core/csvImport';

/** Imports checked CSV rows as places plus visits, in one transaction, undoable as one step. */
export async function importCsvRows(rows: ImportRow[], locatedWith: string, countries: { iso2: string; name: string; lat: number | null; lon: number | null }[]): Promise<{ places: number; visits: number }> {
  const batch = uuidv7();
  const now = nowIso();
  const stmts: Stmt[] = [];
  let places = 0;
  let visits = 0;
  const created: string[] = [];
  const byIso = new Map(countries.map((c) => [c.iso2, c]));
  const inBatch = new Map<string, string>();
  for (const r of rows) {
    const key = r.name.trim().toLowerCase();
    let placeId = r.duplicateOf && r.duplicateOf !== 'earlier row' ? r.duplicateOf : r.duplicateOf === 'earlier row' ? (inBatch.get(key) ?? null) : null;
    if (!placeId) {
      placeId = uuidv7();
      let iso2 = r.country;
      let admin1: string | null = null;
      let lat = r.lat;
      let lon = r.lon;
      let refKind: string | null = null;
      let refId: string | null = null;
      if (r.type === 'country' && iso2) {
        const c = byIso.get(iso2);
        lat = c?.lat ?? null;
        lon = c?.lon ?? null;
        refKind = 'country';
        refId = iso2;
      } else if (lat !== null && lon !== null) {
        const loc = await locate(lon, lat);
        iso2 = iso2 ?? loc.iso2;
        admin1 = loc.admin1;
      }
      stmts.push(placeInsert(placeId, { type: r.type, name: r.name, lat, lon, ref_kind: refKind, ref_id: refId, country_iso2: iso2, admin1_code: admin1, wishlist: r.wishlist, priority: r.wishlist ? 'med' : null }, lat !== null ? locatedWith : null));
      created.push(placeId);
      inBatch.set(key, placeId);
      places++;
    }
    // Every row is a visit, except wishlist rows without a date.
    if (r.start || !r.wishlist) {
      const vid = uuidv7();
      stmts.push({
        sql: `INSERT INTO visits(id, place_id, start_date, end_date, date_precision, notes, rating, batch_id, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?9)`,
        params: [vid, placeId, r.start, r.end, r.start ? r.precision : 'unknown', r.notes, r.rating, batch, now],
      });
      stmts.push(...(await companionStmts(vid, r.companions)));
      visits++;
    }
  }
  await write(stmts, ['places', 'visits']);
  pushUndo({
    label: 'undo.import',
    stmts: [
      { sql: 'UPDATE visits SET deleted_at = ?2 WHERE batch_id = ?1', params: [batch, nowIso()] },
      ...created.map((id) => ({ sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1', params: [id, nowIso()] })),
    ],
    tables: ['places', 'visits'],
  });
  return { places, visits };
}

// ---------- demo data ----------
import { SAMPLE_PLACES, SAMPLE_TRIPS } from '../core/sampleData';
import { parseFuzzy } from '../core/dates';

/** Fills the (separate) demo database with a sample travel history. */
export async function seedDemo(locatedWith: string): Promise<void> {
  const [{ n }] = await bridge.select<{ n: number }>('SELECT count(*) AS n FROM places');
  if (n > 0) return;
  const ids = new Map<string, string>();
  const stmts: Stmt[] = [];
  const now = nowIso();
  for (const p of SAMPLE_PLACES) {
    const id = uuidv7();
    ids.set(p.name, id);
    const loc = await locate(p.lon, p.lat);
    stmts.push(placeInsert(id, { type: 'town', name: p.name, lat: p.lat, lon: p.lon, country_iso2: loc.iso2, admin1_code: loc.admin1, wishlist: !!p.wishlist, priority: p.wishlist ?? null }, locatedWith));
    for (const [a, b] of p.visits ?? []) {
      const s = parseFuzzy(a);
      stmts.push({ sql: 'INSERT INTO visits(id, place_id, start_date, end_date, date_precision, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?6,?6)', params: [uuidv7(), id, s.iso, b, s.precision, now] });
    }
  }
  for (const tr of SAMPLE_TRIPS) {
    const tid = uuidv7();
    stmts.push({ sql: "INSERT INTO trips(id, name, status, start_date, end_date, date_precision, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,'day',?6,?6)", params: [tid, tr.name, tr.status, tr.start, tr.end, now] });
    tr.stops.forEach((name, i) => stmts.push({ sql: 'INSERT INTO trip_stops(id, trip_id, position, place_id, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)', params: [uuidv7(), tid, i, ids.get(name)!, now] }));
  }
  stmts.push({ sql: "INSERT OR REPLACE INTO settings(key, value) VALUES ('home', ?1), ('onboarded', 'true')", params: [JSON.stringify({ lat: 12.9716, lon: 77.5946, name: 'Bengaluru' })] });
  await write(stmts, ['places', 'visits', 'trips', 'settings']);
}
