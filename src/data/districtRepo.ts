/** Districts: reference lookups and the per-place cache behind the district map. */
import type { DistrictRef } from '../core/districts';
import { locateIn, nearestIn, type Candidate } from '../core/geo/locate';
import { decodeShape } from '../core/geo/shape';
import { bridge, type Stmt } from './bridge';

export interface DistrictTotals {
  dataset: string;
  byCountry: Map<string, number>;
  byRegion: Map<string, number>;
  total: number;
}

/** Null when this build has no district data. */
export async function loadTotals(meta: Record<string, string>): Promise<DistrictTotals | null> {
  if (!meta.districts_version) return null;
  const rows = await bridge.select<{ iso2: string; admin1_code: string | null; n: number }>('SELECT iso2, admin1_code, count(*) AS n FROM ref.districts GROUP BY iso2, admin1_code');
  const byCountry = new Map<string, number>();
  const byRegion = new Map<string, number>();
  let total = 0;
  for (const r of rows) {
    total += r.n;
    byCountry.set(r.iso2, (byCountry.get(r.iso2) ?? 0) + r.n);
    if (r.admin1_code) byRegion.set(r.admin1_code, r.n);
  }
  return { dataset: meta.districts_version, byCountry, byRegion, total };
}

const cache = new Map<number, Candidate>();
const CACHE_MAX = 300;
const COAST_KM = 8;

async function around(lon: number, lat: number, pad: number): Promise<Candidate[]> {
  const rows = await bridge.select<{ fid: number; code: string; iso2: string }>(
    `SELECT d.fid, d.code, d.iso2 FROM ref.district_rtree r JOIN ref.districts d ON d.fid = r.fid
     WHERE r.minx <= ?1 + ?3 AND r.maxx >= ?1 - ?3 AND r.miny <= ?2 + ?3 AND r.maxy >= ?2 - ?3`,
    [lon, lat, pad],
  );
  return Promise.all(
    rows.map(async (r) => {
      let c = cache.get(r.fid);
      if (!c) {
        const [g] = await bridge.select<{ shape: string }>('SELECT shape FROM ref.district_geom WHERE fid = ?1', [r.fid]);
        c = { fid: r.fid, level: 'district', code: r.code, iso2: r.iso2, geometry: decodeShape(g.shape) };
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
        cache.set(r.fid, c);
      }
      return c;
    }),
  );
}

/** Neighbouring countries can both claim an area; the place's own country is tried first. */
export async function locateDistrict(lon: number, lat: number, iso2: string | null): Promise<string | null> {
  const own = (l: Candidate[]) => (iso2 ? l.filter((c) => c.iso2 === iso2) : l);
  const here = await around(lon, lat, 0.001);
  const hit = locateIn(lon, lat, own(here)) ?? (iso2 ? null : locateIn(lon, lat, here));
  if (hit) return hit.code;
  return nearestIn(lon, lat, own(await around(lon, lat, 0.12)), COAST_KM)?.code ?? null;
}

/** Fills in places that are new, moved, or looked up with older data. Returns how many were done. */
export async function syncCache(dataset: string, onProgress: () => Promise<void>): Promise<number> {
  let done = 0;
  for (;;) {
    const todo = await bridge.select<{ id: string; lat: number; lon: number; country_iso2: string | null }>(
      `SELECT p.id, p.lat, p.lon, p.country_iso2 FROM places p LEFT JOIN place_district_cache c ON c.place_id = p.id
       WHERE p.lat IS NOT NULL AND p.lon IS NOT NULL AND p.type NOT IN ('country', 'region') AND p.deleted_at IS NULL
         AND (c.place_id IS NULL OR c.dataset <> ?1 OR c.lat <> p.lat OR c.lon <> p.lon)
       ORDER BY p.country_iso2, p.admin1_code LIMIT 100`,
      [dataset],
    );
    if (!todo.length) break;
    const stmts: Stmt[] = [];
    for (const p of todo) {
      const code = await locateDistrict(p.lon, p.lat, p.country_iso2);
      stmts.push({ sql: 'INSERT OR REPLACE INTO place_district_cache(place_id, code, lat, lon, dataset) VALUES (?1,?2,?3,?4,?5)', params: [p.id, code, p.lat, p.lon, dataset] });
    }
    // A place deleted for good meanwhile would break the batch; the next round sees the change.
    await bridge.batch(stmts);
    done += todo.length;
    await onProgress();
  }
  return done;
}

export async function loadPlaceDistricts(): Promise<Map<string, DistrictRef>> {
  const rows = await bridge.select<DistrictRef & { place_id: string }>(
    'SELECT c.place_id, d.fid, d.code, d.name, d.iso2, d.admin1_code FROM place_district_cache c JOIN ref.districts d ON d.code = c.code',
  );
  return new Map(rows.map(({ place_id, ...d }) => [place_id, d]));
}

export async function districtsOf(where: { iso2?: string; region?: string }): Promise<DistrictRef[]> {
  const [col, val] = where.region ? ['admin1_code', where.region] : ['iso2', where.iso2 ?? ''];
  return bridge.select<DistrictRef>(`SELECT fid, code, name, iso2, admin1_code FROM ref.districts WHERE ${col} = ?1 ORDER BY name`, [val]);
}
