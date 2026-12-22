import { describe, expect, it } from 'vitest';
import { computeStatus } from '../status';
import { place, visit } from '../testkit';
import type { CountryRef, PlaceRow, VisitRow } from '../types';
import { DEFINITIONS } from './index';
import { evaluate, ruleKeys, type Snapshot } from './rules';

const DEFS = DEFINITIONS;
const CONT = ['Asia', 'Europe', 'Africa', 'North America', 'South America', 'Oceania'];
const countryList: CountryRef[] = Array.from({ length: 120 }, (_, i) => ({
  iso2: `C${i}`, name: `C${i}`, continent: CONT[i % 6], area_km2: 10, region_count: 1, un_member: 1, un_observer: 0, lat: 0, lon: 0,
}));
const admin1 = countryList.map((c) => ({ code: `${c.iso2}-1`, iso2: c.iso2 }));

function snap(places: PlaceRow[], visits: VisitRow[], extra: Partial<Snapshot> = {}): Snapshot {
  const status = computeStatus({ places, visits, overrides: [], admin1, countries: countryList });
  return {
    places, visits, status, countries: new Map(countryList.map((c) => [c.iso2, c])), trips: [], treks: [], ascents: [],
    peakElevation: new Map(), lists: new Map(), distanceKm: 0, today: '2026-12-22', ...extra,
  };
}

/** n visited places in distinct countries, dated one per month from 2020. */
function countries(n: number, lat = 10) {
  const ps = Array.from({ length: n }, (_, i) => place({ id: `p${i}`, country_iso2: `C${i}`, admin1_code: `C${i}-1`, lat, lon: i }));
  const vs = ps.map((p, i) => visit({ place_id: p.id, start_date: `${2020 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-15`, date_precision: 'day' }));
  return { ps, vs };
}
const def = (id: string) => DEFS.find((d) => d.id === id)!;
const del = (vs: VisitRow[], k = 1) => vs.map((v, i) => (i >= vs.length - k ? { ...v, deleted_at: 'x' } : v));

describe('achievement definitions', () => {
  it('every definition uses a known rule and has a unique id', () => {
    const keys = new Set(ruleKeys());
    for (const d of DEFS) expect(keys.has(d.rule)).toBe(true);
    expect(new Set(DEFS.map((d) => d.id)).size).toBe(DEFS.length);
  });
});

describe('threshold rules: below, at, revoked', () => {
  const cases: [string, number][] = [['countries-5', 5], ['countries-10', 10], ['countries-25', 25], ['visits-first', 1]];
  for (const [id, n] of cases) {
    if (id === 'visits-first') continue;
    it(id, () => {
      const below = countries(n - 1);
      expect(evaluate(def(id), snap(below.ps, below.vs)).met).toBe(false);
      const at = countries(n);
      const r = evaluate(def(id), snap(at.ps, at.vs));
      expect(r.met).toBe(true);
      // The unlock date is the date of the visit that reached the threshold.
      expect(r.date).toBe(at.vs[n - 1].start_date);
      expect(evaluate(def(id), snap(at.ps, del(at.vs))).met).toBe(false);
    });
  }
  it('continents: 3, 5 and 6', () => {
    const c = countries(6);
    expect(evaluate(def('continents-3'), snap(c.ps.slice(0, 2), c.vs.slice(0, 2))).met).toBe(false);
    expect(evaluate(def('continents-3'), snap(c.ps.slice(0, 3), c.vs.slice(0, 3))).met).toBe(true);
    expect(evaluate(def('continents-6'), snap(c.ps, c.vs)).met).toBe(true);
    expect(evaluate(def('continents-6'), snap(c.ps, del(c.vs))).met).toBe(false);
  });
  it('first pin, visit and wishlist', () => {
    expect(evaluate(def('first-pin'), snap([], [])).met).toBe(false);
    const p = place({ wishlist: 1, wishlist_added_at: '2024-01-01' });
    expect(evaluate(def('first-pin'), snap([p], [])).met).toBe(true);
    expect(evaluate(def('first-wish'), snap([p], [])).met).toBe(true);
    expect(evaluate(def('first-pin'), snap([{ ...p, deleted_at: 'x' }], [])).met).toBe(false);
    const v = visit({ place_id: p.id, start_date: '2024-03-02', date_precision: 'day' });
    expect(evaluate(def('first-visit'), snap([p], [v])).date).toBe('2024-03-02');
    expect(evaluate(def('first-visit'), snap([p], del([v]))).met).toBe(false);
  });
  it('trek km, ascent and altitude', () => {
    const tk = (km: number, up: number, max: number, d = '2024-05-01') => ({ id: d, distance_km: km, ascent_m: up, max_elev_m: max, start_date: d, deleted_at: null });
    expect(evaluate(def('trek-100'), snap([], [], { treks: [tk(60, 1000, 2900), tk(39, 1000, 2900, '2024-06-01')] })).met).toBe(false);
    const ok = evaluate(def('trek-100'), snap([], [], { treks: [tk(60, 1000, 2900), tk(40, 1000, 2900, '2024-06-01')] }));
    expect(ok).toMatchObject({ met: true, date: '2024-06-01' });
    expect(evaluate(def('trek-100'), snap([], [], { treks: [tk(60, 1, 1), { ...tk(40, 1, 1, '2024-06-01'), deleted_at: 'x' }] })).met).toBe(false);
    expect(evaluate(def('altitude-5000'), snap([], [], { treks: [tk(10, 100, 4999)] })).met).toBe(false);
    expect(evaluate(def('altitude-5000'), snap([], [], { treks: [tk(10, 100, 5000)] })).met).toBe(true);
    expect(evaluate(def('altitude-5000'), snap([], [], { ascents: [{ peak_id: 'k', date: '2023-01-01', deleted_at: null }], peakElevation: new Map([['k', 5895]]) })).date).toBe('2023-01-01');
    expect(evaluate(def('ascent-10000'), snap([], [], { treks: [tk(10, 9999, 1)] })).met).toBe(false);
  });
  it('peak lists: finished, partly, revoked', () => {
    const lists = new Map([['seven-summits-bass', ['a', 'b']], ['seven-summits-messner', ['a', 'c']]]);
    const A = (id: string, d: string, del = false) => ({ peak_id: id, date: d, deleted_at: del ? 'x' : null });
    expect(evaluate(def('seven-summits'), snap([], [], { lists, ascents: [A('a', '2020-01-01')] })).met).toBe(false);
    const r = evaluate(def('seven-summits'), snap([], [], { lists, ascents: [A('a', '2020-01-01'), A('c', '2022-05-05')] }));
    expect(r).toMatchObject({ met: true, date: '2022-05-05' });
    expect(evaluate(def('seven-summits'), snap([], [], { lists, ascents: [A('a', '2020-01-01'), A('c', '2022-05-05', true)] })).met).toBe(false);
    expect(evaluate(def('finished-list'), snap([], [], { lists, ascents: [A('a', '2020-01-01'), A('b', '2021-01-01')] })).met).toBe(true);
  });
  it('crossing the equator needs places on both sides, or a track that crosses', () => {
    const n = place({ lat: 5, lon: 0 });
    const s = place({ lat: -5, lon: 0 });
    const vN = visit({ place_id: n.id, start_date: '2020-01-01', date_precision: 'day' });
    const vS = visit({ place_id: s.id, start_date: '2021-01-01', date_precision: 'day' });
    expect(evaluate(def('crossed-equator'), snap([n], [vN])).met).toBe(false);
    expect(evaluate(def('crossed-equator'), snap([n, s], [vN, vS]))).toMatchObject({ met: true, date: '2021-01-01' });
    expect(evaluate(def('crossed-equator'), snap([n, s], [vN, { ...vS, deleted_at: 'x' }])).met).toBe(false);
    const tr = { id: 't', distance_km: 1, ascent_m: 0, max_elev_m: 0, start_date: '2019-01-01', deleted_at: null, track: [[0, -0.1], [0, 0.1]] as [number, number][] };
    expect(evaluate(def('crossed-equator'), snap([n], [vN], { treks: [tr] })).met).toBe(true);
  });
  it('regular: five visits to the same place', () => {
    const p = place({});
    const vs = Array.from({ length: 5 }, (_, i) => visit({ place_id: p.id, start_date: `${2010 + i}`, date_precision: 'year' }));
    expect(evaluate(def('regular'), snap([p], vs.slice(0, 4))).met).toBe(false);
    const r = evaluate(def('regular'), snap([p], vs));
    expect(r).toMatchObject({ met: true, date: '2014-01-01', approximate: true });
    expect(evaluate(def('regular'), snap([p], del(vs))).met).toBe(false);
  });
  it('world in a year needs all six inhabited continents in one calendar year', () => {
    const c = countries(6);
    const same = c.vs.map((v) => ({ ...v, start_date: '2025-03-01' }));
    const spread = c.vs.map((v, i) => ({ ...v, start_date: `${2015 + i}-03-01` }));
    expect(evaluate(def('world-in-a-year'), snap(c.ps, spread)).met).toBe(false);
    expect(evaluate(def('world-in-a-year'), snap(c.ps, same)).met).toBe(true);
    expect(evaluate(def('world-in-a-year'), snap(c.ps, del(same))).met).toBe(false);
  });
  it('long trip and weekender', () => {
    const p = place({});
    expect(evaluate(def('long-trip'), snap([p], [visit({ place_id: p.id, start_date: '2024-01-01', end_date: '2024-01-29', date_precision: 'day' })])).met).toBe(false);
    expect(evaluate(def('long-trip'), snap([p], [visit({ place_id: p.id, start_date: '2024-01-01', end_date: '2024-01-30', date_precision: 'day' })])).met).toBe(true);
    const trip = (a: string, b: string) => ({ id: 't', status: 'completed', start_date: a, end_date: b, date_precision: 'day', deleted_at: null });
    expect(evaluate(def('micro-trip'), snap([], [], { trips: [trip('2024-01-01', '2024-01-05')] })).met).toBe(false);
    expect(evaluate(def('micro-trip'), snap([], [], { trips: [trip('2024-01-05', '2024-01-07')] })).met).toBe(true);
  });
  it('around the world at 40,075 km', () => {
    expect(evaluate(def('around-the-world'), snap([], [], { distanceKm: 40074 })).met).toBe(false);
    expect(evaluate(def('around-the-world'), snap([], [], { distanceKm: 40075 })).met).toBe(true);
  });
  it('wishlist conversions count places visited after being wished for', () => {
    const ps = Array.from({ length: 10 }, (_, i) => place({ wishlist: 1, wishlist_added_at: '2020-01-01', country_iso2: `C${i}`, admin1_code: `C${i}-1` }));
    const vs = ps.map((p, i) => visit({ place_id: p.id, start_date: `2021-01-${String(i + 1).padStart(2, '0')}`, date_precision: 'day' }));
    expect(evaluate(def('wishlist-10'), snap(ps, vs.slice(0, 9))).met).toBe(false);
    expect(evaluate(def('wishlist-10'), snap(ps, vs))).toMatchObject({ met: true, date: '2021-01-10' });
    expect(evaluate(def('wishlist-10'), snap(ps, del(vs))).met).toBe(false);
  });
  it('completing every region of a country', () => {
    const c = countries(3);
    expect(evaluate(def('complete-country'), snap(c.ps, c.vs)).met).toBe(true);
    expect(evaluate(def('complete-3-countries'), snap(c.ps, c.vs)).met).toBe(true);
    expect(evaluate(def('complete-3-countries'), snap(c.ps, del(c.vs))).met).toBe(false);
  });
});
