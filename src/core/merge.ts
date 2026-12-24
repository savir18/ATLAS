/**
 * Merging an export file into existing data. Pure: works out which incoming rows
 * are new and rewrites their references where an equivalent row already exists.
 */
import { haversineKm } from './geo/distance';
import { normalize } from './search/normalize';

export type AnyRow = Record<string, unknown>;
export type Bundle = Partial<Record<string, AnyRow[]>>;

/** Insert order: parents before children. Also the list of tables in an export. */
export const TABLES = [
  'companions', 'places', 'trips', 'visits', 'visit_companions', 'place_tags', 'visit_tags', 'trip_stops', 'trip_legs', 'region_overrides',
  'treks', 'trek_companions', 'trek_stops', 'peak_ascents', 'user_peak_lists', 'user_peak_list_items', 'trip_items', 'trip_budgets', 'trip_expenses', 'photos', 'goals', 'game_results',
] as const;
export type TableName = (typeof TABLES)[number];

/** column -> table it refers to, and whether the row is useless without it. */
const REFS: Partial<Record<TableName, Record<string, { to: TableName; optional?: boolean }>>> = {
  visits: { place_id: { to: 'places' }, trip_id: { to: 'trips', optional: true } },
  visit_companions: { visit_id: { to: 'visits' }, companion_id: { to: 'companions' } },
  place_tags: { place_id: { to: 'places' } },
  visit_tags: { visit_id: { to: 'visits' } },
  trip_stops: { trip_id: { to: 'trips' }, place_id: { to: 'places' } },
  trip_legs: { trip_id: { to: 'trips' }, from_stop_id: { to: 'trip_stops' }, to_stop_id: { to: 'trip_stops' } },
  treks: { place_id: { to: 'places' } },
  trek_companions: { trek_id: { to: 'treks' }, companion_id: { to: 'companions' } },
  trek_stops: { trek_id: { to: 'treks' } },
  peak_ascents: { visit_id: { to: 'visits', optional: true }, trek_id: { to: 'treks', optional: true } },
  user_peak_list_items: { list_id: { to: 'user_peak_lists' } },
  trip_items: { trip_id: { to: 'trips' } },
  trip_budgets: { trip_id: { to: 'trips' } },
  trip_expenses: { trip_id: { to: 'trips' } },
  photos: { place_id: { to: 'places' }, visit_id: { to: 'visits', optional: true } },
};

const SAME_PLACE_KM = 2;
const TRIP_PARTS = new Set<TableName>(['trip_stops', 'trip_legs', 'trip_items', 'trip_budgets', 'trip_expenses']);

export interface MergePlan {
  rows: Bundle;
  /** Incoming rows recognised as something already here. */
  merged: number;
  /** Incoming rows skipped because what they point at does not exist. */
  dropped: number;
}

const live = (r: AnyRow) => !r.deleted_at;
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/** Primary keys of the tables that have no id column. */
const LINK_KEYS: Partial<Record<TableName, string[]>> = {
  visit_companions: ['visit_id', 'companion_id'], place_tags: ['place_id', 'tag'], visit_tags: ['visit_id', 'tag'], trek_companions: ['trek_id', 'companion_id'],
  region_overrides: ['level', 'code'], user_peak_list_items: ['list_id', 'peak_id'], trip_budgets: ['trip_id'],
};

/** Keys that identify "the same thing" for tables where that makes sense. */
function naturalKey(table: TableName, r: AnyRow): string | null {
  switch (table) {
    case 'companions': return s(r.name).toLowerCase();
    case 'places': return r.ref_kind && r.ref_id ? `${r.ref_kind}:${r.ref_id}` : null;
    case 'visits': return `${r.place_id}|${s(r.start_date)}|${s(r.end_date)}|${s(r.date_precision)}`;
    case 'trips': return r.start_date ? `${normalize(s(r.name))}|${r.start_date}|${s(r.end_date)}` : null;
    case 'peak_ascents': return `${r.peak_id}|${s(r.date)}|${s(r.date_precision)}`;
    case 'goals': return `${r.year}|${r.metric}`;
    case 'game_results': return r.daily ? s(r.daily) : null;
    case 'photos': return r.sha256 ? `${r.sha256}|${r.place_id}` : null;
    default: return null;
  }
}

export function planMerge(existing: Bundle, incoming: Bundle): MergePlan {
  const rows: Bundle = {};
  let merged = 0;
  let dropped = 0;
  // Per table: incoming id -> id to use.
  const idMap = new Map<TableName, Map<string, string>>();
  // Two of my own stops must not be glued to an incoming trip that was matched to mine.
  const matchedTrips = new Set<string>();
  const existingIds = new Map(TABLES.map((x) => [x, new Set((existing[x] ?? []).map((r) => s(r.id)))]));

  for (const table of TABLES) {
    const inc = incoming[table];
    if (!inc) continue;
    const have = existing[table] ?? [];
    const map = new Map<string, string>();
    idMap.set(table, map);
    const haveIds = existingIds.get(table)!;
    const byKey = new Map<string, string>();
    for (const r of have) {
      const k = live(r) || table === 'companions' ? naturalKey(table, r) : null;
      if (k !== null && !byKey.has(k)) byKey.set(k, s(r.id));
    }
    // Name lookup for places that carry no reference id.
    const byName = new Map<string, AnyRow[]>();
    if (table === 'places')
      for (const r of have) {
        if (!live(r) || r.lat === null || r.lat === undefined) continue;
        const k = `${r.type}|${normalize(s(r.name))}`;
        byName.set(k, [...(byName.get(k) ?? []), r]);
      }

    const link = LINK_KEYS[table];
    const linkKey = (r: AnyRow) => link!.map((c) => s(r[c]).toLowerCase()).join('|');
    const links = new Set(link ? have.map(linkKey) : []);

    const out: AnyRow[] = [];
    for (const raw of inc) {
      const r: AnyRow = { ...raw };
      if (TRIP_PARTS.has(table)) {
        const to = idMap.get('trips')?.get(s(raw.trip_id));
        // My own version of a matched trip wins, stops and all.
        if (to && matchedTrips.has(to)) continue;
      }
      let ok = true;
      for (const [col, ref] of Object.entries(REFS[table] ?? {})) {
        const v = r[col];
        if (v === null || v === undefined) {
          if (!ref.optional) ok = false;
          continue;
        }
        const to = idMap.get(ref.to)?.get(s(v)) ?? (existingIds.get(ref.to)!.has(s(v)) ? s(v) : null);
        if (to === null) {
          if (ref.optional) r[col] = null;
          else ok = false;
        } else r[col] = to;
      }
      if (!ok) {
        dropped++;
        continue;
      }
      // Custom peaks are stored as "place:<place id>".
      if (typeof r.peak_id === 'string' && r.peak_id.startsWith('place:')) {
        const to = idMap.get('places')?.get(r.peak_id.slice(6));
        if (to) r.peak_id = `place:${to}`;
      }
      const id = r.id === undefined ? null : s(r.id);
      if (id !== null && haveIds.has(id)) {
        map.set(id, id);
        continue;
      }
      if (id !== null && live(r)) {
        const key = naturalKey(table, r);
        let match = key !== null ? byKey.get(key) : undefined;
        if (!match && table === 'places' && r.lat !== null && r.lat !== undefined && r.type !== 'trek') {
          const near = byName.get(`${r.type}|${normalize(s(r.name))}`)?.find((x) => !(x.ref_id && r.ref_id) && haversineKm(Number(x.lat), Number(x.lon), Number(r.lat), Number(r.lon)) <= SAME_PLACE_KM);
          if (near) match = s(near.id);
        }
        if (match) {
          map.set(id, match);
          if (table === 'trips') matchedTrips.add(match);
          merged++;
          continue;
        }
      }
      if (link) {
        const k = linkKey(r);
        if (links.has(k)) continue;
        links.add(k);
      }
      if (id !== null) map.set(id, id);
      out.push(r);
    }
    rows[table] = out;
  }
  return { rows, merged, dropped };
}
