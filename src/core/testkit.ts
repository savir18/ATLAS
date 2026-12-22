/** Small builders for core tests. Not imported by app code. */
import type { OverrideRow, PlaceRow, VisitRow } from './types';

let n = 0;
export function place(p: Partial<PlaceRow>): PlaceRow {
  n++;
  return {
    id: p.id ?? `p${n}`, type: 'town', name: `Place ${n}`, lat: null, lon: null, ref_kind: null, ref_id: null,
    country_iso2: null, admin1_code: null, wishlist: 0, wishlist_added_at: null, priority: null, notes: null,
    created_at: '2024-01-01', updated_at: '2024-01-01', deleted_at: null, ...p,
  };
}
export function visit(v: Partial<VisitRow> & { place_id: string }): VisitRow {
  n++;
  return {
    id: `v${n}`, start_date: null, end_date: null, date_precision: 'unknown', notes: null, rating: null, trip_id: null,
    batch_id: null, created_at: '2024-01-01', updated_at: '2024-01-01', deleted_at: null, ...v,
  };
}
export function override(level: OverrideRow['level'], code: string, state: OverrideRow['state']): OverrideRow {
  return { level, code, state, note: null, updated_at: '2024-01-01' };
}
