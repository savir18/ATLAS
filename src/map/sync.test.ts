import { describe, expect, it } from 'vitest';
import { computeStatus } from '../core/status';
import { place, visit } from '../core/testkit';
import { filterVisits, pinFeatures, shadingMaps } from './sync';

const admin1 = [{ code: 'A', fid: 101, iso2: 'IN' }, { code: 'B', fid: 102, iso2: 'IN' }];
const ref = { countryFids: new Map([['IN', [1, 2]]]), admin1 };
const filters = { visited: true, wishlist: true, other: true, yearFrom: null, yearTo: null, companion: null };

describe('map sync', () => {
  it('shades a partial country and its visited region, on every feature of the country', () => {
    const p = place({ admin1_code: 'A', country_iso2: 'IN', lat: 1, lon: 1 });
    const s = computeStatus({ places: [p], visits: [visit({ place_id: p.id })], overrides: [], admin1, countries: [{ iso2: 'IN', region_count: 2 }] });
    const m = shadingMaps(s, ref, true);
    expect(m.countries.get(1)).toBe('partial');
    expect(m.countries.get(2)).toBe('partial');
    expect(m.regions.get(101)).toBe('visited');
    expect(m.regions.has(102)).toBe(false);
  });
  it('does not double-shade regions of a fully visited country', () => {
    const a = place({ admin1_code: 'A', country_iso2: 'IN' });
    const b = place({ admin1_code: 'B', country_iso2: 'IN' });
    const s = computeStatus({ places: [a, b], visits: [visit({ place_id: a.id }), visit({ place_id: b.id })], overrides: [], admin1, countries: [{ iso2: 'IN', region_count: 2 }] });
    const m = shadingMaps(s, ref, true);
    expect(m.countries.get(1)).toBe('visited');
    expect(m.regions.size).toBe(0);
  });
  it('filters pins by status and hides countries and regions', () => {
    const v = place({ lat: 1, lon: 1 });
    const w = place({ lat: 2, lon: 2, wishlist: 1 });
    const c = place({ type: 'country', lat: 3, lon: 3 });
    const st = new Map([[v.id, 'visited' as const], [w.id, 'wishlist' as const], [c.id, 'visited' as const]]);
    expect(pinFeatures([v, w, c], st, filters, null).features).toHaveLength(2);
    expect(pinFeatures([v, w, c], st, { ...filters, wishlist: false }, v.id).features.map((f) => f.properties!.selected)).toEqual([true]);
  });
  it('filters visits by year range and companion', () => {
    const vs = [
      visit({ place_id: 'x', start_date: '2018-01-01', date_precision: 'day', companions: ['Asha'] }),
      visit({ place_id: 'x', start_date: '2021', date_precision: 'year' }),
      visit({ place_id: 'x' }),
    ];
    expect(filterVisits(vs, { ...filters, yearFrom: 2019 })).toHaveLength(1);
    expect(filterVisits(vs, { ...filters, companion: 'asha' })).toHaveLength(1);
    expect(filterVisits(vs, filters)).toHaveLength(3);
  });
});
