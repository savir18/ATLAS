/** Loads the bundled climate grid once, on first use. */
import { climateAt, parseClimate, type ClimateGrid, type MonthlyClimate } from '../core/climate';
import type { PlaceRow } from '../core/types';
import { assetBase, bridge } from './bridge';

let grid: Promise<ClimateGrid | null> | null = null;
export function climateGrid(): Promise<ClimateGrid | null> {
  grid ??= fetch(`${assetBase()}/data/climate.bin${bridge.isWeb ? '.gz' : ''}`)
    .then(async (r) => {
      if (!r.ok) return null;
      const body = bridge.isWeb ? new Response(r.body!.pipeThrough(new DecompressionStream('gzip'))) : r;
      return parseClimate(await body.arrayBuffer());
    })
    .catch(() => null);
  return grid;
}

/** The height of a city or peak from the reference data; free pins have none. */
async function elevationOf(p: PlaceRow): Promise<number | null> {
  try {
    if (p.ref_kind === 'city' && p.ref_id) return (await bridge.select<{ e: number | null }>('SELECT elevation AS e FROM ref.cities WHERE geonameid = ?1', [Number(p.ref_id)]))[0]?.e ?? null;
    if (p.ref_kind === 'peak' && p.ref_id) return (await bridge.select<{ e: number | null }>('SELECT elevation_m AS e FROM ref.peaks WHERE id = ?1', [p.ref_id]))[0]?.e ?? null;
  } catch {
    /* no height: use the grid's own */
  }
  return null;
}

export async function climateOf(p: PlaceRow): Promise<MonthlyClimate | null> {
  if (p.lat === null || p.lon === null) return null;
  const [g, e] = await Promise.all([climateGrid(), elevationOf(p)]);
  return g ? climateAt(g, p.lat, p.lon, e) : null;
}
