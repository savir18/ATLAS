import { describe, expect, it } from 'vitest';
import { tallyDistricts } from './districts';
import type { PlaceStatus } from './status';

const d = (code: string, admin1: string | null = 'R1', iso2 = 'IN') => ({ fid: Number(code), code, name: code, iso2, admin1_code: admin1 });
describe('tallyDistricts', () => {
  const of = new Map([['a', d('1')], ['b', d('1')], ['c', d('2')], ['e', d('3', 'R2')], ['f', d('4', null, 'PK')], ['g', d('5')]]);
  const status = new Map<string, PlaceStatus>([['a', 'wishlist'], ['b', 'visited'], ['c', 'planned'], ['e', 'visited'], ['f', 'visited'], ['g', 'none'], ['nowhere', 'visited']]);
  const t = tallyDistricts(of, status);
  it('counts a district once and lets a visit win over a wish', () => {
    expect(t.status.get('1')).toBe('visited');
    expect(t.status.get('2')).toBe('wishlist');
    expect(t.status.has('5')).toBe(false);
  });
  it('counts by country and by region', () => {
    expect(Object.fromEntries(t.byCountry)).toEqual({ IN: 2, PK: 1 });
    expect(Object.fromEntries(t.byRegion)).toEqual({ R1: 1, R2: 1 });
    expect(t.visited).toBe(3);
  });
  it('is empty without places', () => expect(tallyDistricts(new Map(), new Map()).visited).toBe(0));
});
