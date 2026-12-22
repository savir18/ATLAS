import { describe, expect, it } from 'vitest';
import { computeStatus } from './status';
import { override, place, visit } from './testkit';

const admin1 = [
  { code: 'IN-KA', iso2: 'IN' },
  { code: 'IN-TN', iso2: 'IN' },
  { code: 'LS-1', iso2: 'LS' },
];
const countries = [
  { iso2: 'IN', region_count: 2 },
  { iso2: 'LS', region_count: 1 },
  { iso2: 'FR', region_count: 3 },
];

describe('status rules', () => {
  it('a visit to a town marks its region visited and its country partial', () => {
    const p = place({ admin1_code: 'IN-KA', country_iso2: 'IN' });
    const s = computeStatus({ places: [p], visits: [visit({ place_id: p.id })], overrides: [], admin1, countries });
    expect(s.regions.get('IN-KA')!.status).toBe('visited');
    expect(s.regions.get('IN-TN')!.status).toBe('none');
    expect(s.countries.get('IN')!.status).toBe('partial');
    expect(s.places.get(p.id)).toBe('visited');
  });
  it('every region visited makes the country fully visited', () => {
    const a = place({ admin1_code: 'IN-KA', country_iso2: 'IN' });
    const b = place({ admin1_code: 'IN-TN', country_iso2: 'IN' });
    const s = computeStatus({ places: [a, b], visits: [visit({ place_id: a.id }), visit({ place_id: b.id })], overrides: [], admin1, countries });
    expect(s.countries.get('IN')!.status).toBe('visited');
  });
  it('a country-level visit makes the country fully visited', () => {
    const c = place({ type: 'country', ref_kind: 'country', ref_id: 'FR', country_iso2: 'FR' });
    const s = computeStatus({ places: [c], visits: [visit({ place_id: c.id })], overrides: [], admin1, countries });
    expect(s.countries.get('FR')!.status).toBe('visited');
    expect(s.countries.get('FR')!.countryLevelVisit).toBe(true);
  });
  it('a visited override marks a region and makes a one-region country visited', () => {
    const s = computeStatus({ places: [], visits: [], overrides: [override('admin1', 'LS-1', 'visited')], admin1, countries });
    expect(s.regions.get('LS-1')!.status).toBe('visited');
    expect(s.regions.get('LS-1')!.derivedVisited).toBe(false);
    expect(s.countries.get('LS')!.status).toBe('visited');
  });
  it('a not_visited override beats visits, at region and at country level', () => {
    const p = place({ admin1_code: 'IN-KA', country_iso2: 'IN' });
    const visits = [visit({ place_id: p.id })];
    const r = computeStatus({ places: [p], visits, overrides: [override('admin1', 'IN-KA', 'not_visited')], admin1, countries });
    expect(r.regions.get('IN-KA')!.status).toBe('none');
    expect(r.regions.get('IN-KA')!.derivedVisited).toBe(true);
    const c = computeStatus({ places: [p], visits, overrides: [override('country', 'IN', 'not_visited')], admin1, countries });
    expect(c.countries.get('IN')!.status).toBe('none');
  });
  it('a visited country override makes it fully visited', () => {
    const s = computeStatus({ places: [], visits: [], overrides: [override('country', 'FR', 'visited')], admin1, countries });
    expect(s.countries.get('FR')!.status).toBe('visited');
  });
  it('wishlist places shade their region and country when not visited', () => {
    const p = place({ admin1_code: 'IN-TN', country_iso2: 'IN', wishlist: 1 });
    const s = computeStatus({ places: [p], visits: [], overrides: [], admin1, countries });
    expect(s.regions.get('IN-TN')!.status).toBe('wishlist');
    expect(s.countries.get('IN')!.status).toBe('wishlist');
    expect(s.places.get(p.id)).toBe('wishlist');
  });
  it('visited beats wishlist', () => {
    const p = place({ admin1_code: 'IN-TN', country_iso2: 'IN', wishlist: 1 });
    const s = computeStatus({ places: [p], visits: [visit({ place_id: p.id })], overrides: [], admin1, countries });
    expect(s.regions.get('IN-TN')!.status).toBe('visited');
    expect(s.places.get(p.id)).toBe('visited');
  });
  it('wishlist override applies only when not visited', () => {
    const s = computeStatus({ places: [], visits: [], overrides: [override('country', 'FR', 'wishlist')], admin1, countries });
    expect(s.countries.get('FR')!.status).toBe('wishlist');
  });
  it('deleted visits and deleted places do not count', () => {
    const p = place({ admin1_code: 'IN-KA', country_iso2: 'IN' });
    const gone = place({ admin1_code: 'IN-TN', country_iso2: 'IN', deleted_at: '2024-02-01' });
    const s = computeStatus({
      places: [p, gone],
      visits: [visit({ place_id: p.id, deleted_at: '2024-02-01' }), visit({ place_id: gone.id })],
      overrides: [], admin1, countries,
    });
    expect(s.countries.get('IN')!.status).toBe('none');
    expect(s.places.has(gone.id)).toBe(false);
  });
  it('a visit to a place in the sea with a country still counts as partial', () => {
    const p = place({ country_iso2: 'FR', admin1_code: null });
    const s = computeStatus({ places: [p], visits: [visit({ place_id: p.id })], overrides: [], admin1, countries });
    expect(s.countries.get('FR')!.status).toBe('partial');
  });
  it('planned places show as planned until visited', () => {
    const p = place({ wishlist: 1 });
    const s = computeStatus({ places: [p], visits: [], overrides: [], admin1, countries, plannedPlaceIds: new Set([p.id]) });
    expect(s.places.get(p.id)).toBe('planned');
  });
});
