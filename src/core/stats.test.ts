import { describe, expect, it } from 'vitest';
import { computeStats, denominatorSize, unionDays } from './stats';
import { computeStatus } from './status';
import { override, place, visit } from './testkit';
import type { CountryRef } from './types';

const C = (iso2: string, continent: string, area: number, regions: number, un = 1, obs = 0, lat = 0, lon = 0): CountryRef => ({
  iso2, name: iso2, continent, area_km2: area, region_count: regions, un_member: un, un_observer: obs, lat, lon,
});
const countries = [
  C('IN', 'Asia', 3000, 2, 1, 0, 22, 79),
  C('FR', 'Europe', 600, 1, 1, 0, 46, 2),
  C('TW', 'Asia', 36, 1, 0, 0, 23.7, 121),
  C('VA', 'Europe', 1, 1, 0, 1, 41.9, 12.45),
  C('AQ', 'Antarctica', 14000, 1, 0, 0, -80, 0),
  C('FJ', 'Oceania', 18, 1, 1, 0, -17, 178),
];
const admin1 = [
  { code: 'IN-KA', iso2: 'IN', area_km2: 1000 },
  { code: 'IN-TN', iso2: 'IN', area_km2: 2000 },
  { code: 'FR-1', iso2: 'FR', area_km2: 600 },
  { code: 'TW-1', iso2: 'TW', area_km2: 36 },
  { code: 'VA-1', iso2: 'VA', area_km2: 1 },
  { code: 'AQ-1', iso2: 'AQ', area_km2: 14000 },
  { code: 'FJ-1', iso2: 'FJ', area_km2: 18 },
];

function run(places: ReturnType<typeof place>[], visits: ReturnType<typeof visit>[], opts: Partial<Parameters<typeof computeStats>[0]> = {}, overrides = [] as ReturnType<typeof override>[]) {
  const status = computeStatus({ places, visits, overrides, admin1, countries });
  return computeStats({ status, countries, admin1, places, visits, denominator: 'un193', home: null, ...opts });
}

describe('stats', () => {
  // Fixture: Bengaluru (IN-KA) twice, Taipei, a country-level visit to France, Suva (Fiji, east of 178°E).
  const blr = place({ name: 'Bengaluru', admin1_code: 'IN-KA', country_iso2: 'IN', lat: 12.97, lon: 77.59 });
  const tpe = place({ name: 'Taipei', admin1_code: 'TW-1', country_iso2: 'TW', lat: 25.03, lon: 121.56 });
  const fr = place({ name: 'France', type: 'country', ref_kind: 'country', ref_id: 'FR', country_iso2: 'FR', lat: 46, lon: 2 });
  const suva = place({ name: 'Suva', admin1_code: 'FJ-1', country_iso2: 'FJ', lat: -18.14, lon: 178.44 });
  const places = [blr, tpe, fr, suva];
  const visits = [
    visit({ place_id: blr.id, start_date: '2019-12-30', end_date: '2020-01-02', date_precision: 'day' }),
    visit({ place_id: blr.id, start_date: '2020-01-01', end_date: '2020-01-05', date_precision: 'day' }),
    visit({ place_id: tpe.id, start_date: '2021-03-01', date_precision: 'month' }),
    visit({ place_id: fr.id, start_date: '2018', date_precision: 'year' }),
    visit({ place_id: suva.id }),
  ];

  it('counts countries against the chosen denominator', () => {
    const s = run(places, visits);
    expect(s.countries.visited).toBe(3); // IN, FR, FJ; TW is outside the 193
    expect(s.countries.outside).toBe(1);
    expect(s.countries.denominator).toBe(denominatorSize(countries, 'un193'));
    expect(s.countries.partial).toBe(1); // only IN; TW and FJ have one region each, FR has a country-level visit
  });
  it('changing the denominator changes the percentage', () => {
    const a = run(places, visits, { denominator: 'un193' });
    const b = run(places, visits, { denominator: 'all' });
    expect(a.countries.denominator).toBe(3); // IN, FR, FJ
    expect(b.countries.denominator).toBe(6);
    expect(b.countries.visited).toBe(4);
    expect(a.countries.percent).toBe(100);
    expect(b.countries.percent).toBe(66.7);
  });
  it('covers continents with Antarctica separate', () => {
    const s = run(places, visits, {}, );
    expect(s.continents.covered).toEqual(['Asia', 'Europe', 'Oceania']);
    expect(s.continents.antarctica).toBe(false);
  });
  it('computes land area by region, whole country for country-level visits, excluding Antarctica', () => {
    const s = run(places, visits);
    // IN-KA 1000 + TW-1 36 + FR whole 600 + FJ-1 18 = 1654 over 3655 (no AQ)
    expect(s.land.visitedKm2).toBe(1654);
    expect(s.land.totalKm2).toBe(3655);
    expect(s.land.percent).toBe(45.25);
  });
  it('counts days only from day-precision ranges, overlaps once', () => {
    const s = run(places, visits);
    expect(s.daysAway).toBe(7); // 30 Dec .. 5 Jan
    expect(s.timeSpent[0]).toEqual({ iso2: 'IN', name: 'IN', days: 7 });
    expect(s.extremes.longestVisit?.value).toBe(5);
  });
  it('builds per-year and cumulative country series', () => {
    const s = run(places, visits);
    expect(s.visitsPerYear).toEqual([
      { year: 2018, visits: 1 }, { year: 2019, visits: 1 }, { year: 2020, visits: 1 }, { year: 2021, visits: 1 },
    ]);
    expect(s.cumulativeCountries.map((c) => c.countries)).toEqual([1, 2, 2, 3]);
  });
  it('finds extremes, including east across the antimeridian side', () => {
    const s = run(places, visits);
    expect(s.extremes.north?.name).toBe('Taipei');
    expect(s.extremes.south?.name).toBe('Suva');
    expect(s.extremes.east?.name).toBe('Suva');
    expect(s.extremes.west?.name).toBe('Bengaluru'); // France is a country place, not a point
    expect(s.extremes.mostVisited).toMatchObject({ name: 'Bengaluru', value: 2 });
  });
  it('distance is a round trip from home for dated visits', () => {
    const home = { lat: 12.97, lon: 77.59 };
    const s = run([blr], [visit({ place_id: blr.id, start_date: '2020', date_precision: 'year' })], { home });
    expect(s.distance.km).toBe(0);
    const s2 = run(places, visits, { home });
    expect(s2.distance.km).toBeGreaterThan(20000);
    expect(s2.extremes.farthestFromHome?.name).toBe('Suva');
  });
  it('completed trips count their legs plus home to first and last to home, not per-visit round trips', () => {
    const home = { lat: 0, lon: 0 };
    const a = place({ lat: 0, lon: 1 });
    const b = place({ lat: 0, lon: 2 });
    const vs = [visit({ place_id: a.id, start_date: '2020', date_precision: 'year', trip_id: 't' }), visit({ place_id: b.id, start_date: '2020', date_precision: 'year', trip_id: 't' })];
    const s = run([a, b], vs, { home, trips: [{ id: 't', km: 111, first: { lat: 0, lon: 1 }, last: { lat: 0, lon: 2 } }] });
    // 111 (leg) + ~111 (home to a) + ~222 (b to home)
    expect(s.distance.km).toBeGreaterThan(440);
    expect(s.distance.km).toBeLessThan(450);
  });
  it('override visited on a country adds its whole area', () => {
    const s = run([], [], {}, [override('country', 'IN', 'visited')]);
    expect(s.land.visitedKm2).toBe(3000);
    expect(s.countries.visited).toBe(1);
  });
  it('unionDays merges adjacent and overlapping ranges', () => {
    expect(unionDays([[1, 3], [4, 5], [10, 10], [2, 2]])).toBe(6);
    expect(unionDays([])).toBe(0);
  });
});
