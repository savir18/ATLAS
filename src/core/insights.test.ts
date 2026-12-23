import { describe, expect, it } from 'vitest';
import { companionStats, gapFinder, goalProgress, nearbyWishes, onThisDay, outOfSeason, parseMonths, yearReview, yearsWithVisits } from './insights';
import { computeStatus } from './status';
import { place, visit } from './testkit';

const goa = place({ id: 'goa', name: 'Goa', lat: 15.3, lon: 74, country_iso2: 'IN', admin1_code: 'IN-GA' });
const pune = place({ id: 'pune', lat: 18.5, lon: 73.9, country_iso2: 'IN', admin1_code: 'IN-MH' });
const rome = place({ id: 'rome', lat: 41.9, lon: 12.5, country_iso2: 'IT', admin1_code: 'IT-62' });
const places = new Map([goa, pune, rome].map((p) => [p.id, p]));
const day = (place_id: string, a: string, b: string | null = null, x = {}) => visit({ place_id, start_date: a, end_date: b, date_precision: 'day', ...x });
const inp = (visits: ReturnType<typeof visit>[]) => ({ visits, places, treks: [], ascents: [], home: { lat: 12.97, lon: 77.59 } });

describe('onThisDay', () => {
  it('matches inside ranges, over New Year, and never this year or fuzzy dates', () => {
    const v = [day('goa', '2020-12-20', '2020-12-26'), day('pune', '2022-12-30', '2023-01-04'), day('rome', '2026-12-23'), visit({ place_id: 'rome', start_date: '2019-12-01', date_precision: 'month' })];
    expect(onThisDay(v, places, '2026-12-23').map((m) => [m.place.id, m.yearsAgo])).toEqual([['goa', 6]]);
    expect(onThisDay(v, places, '2026-01-02').map((m) => [m.place.id, m.yearsAgo])).toEqual([['pune', 3]]);
  });
});

describe('yearReview', () => {
  it('counts firsts, days without double counting, and stays crossing the year', () => {
    const v = [day('goa', '2023-05-01', '2023-05-03'), day('goa', '2024-01-10', '2024-01-12', { companions: ['Asha'], rating: 5 }), day('pune', '2024-01-12', '2024-01-14'), day('rome', '2023-12-30', '2024-01-02')];
    const r = yearReview(2024, inp(v));
    expect(r).toMatchObject({ visits: 3, places: 3, daysAway: 7, newCountries: [], newRegions: ['IN-MH'], newPlaces: ['pune'], busiestMonth: 0 });
    expect(r.farthest!.placeId).toBe('rome');
    expect(r.companions).toEqual([{ name: 'Asha', visits: 1 }]);
    expect(yearReview(2023, inp(v)).daysAway).toBe(5);
  });
  it('does not call a place new when it also has an undated visit', () => {
    expect(yearReview(2024, inp([visit({ place_id: 'goa' }), day('goa', '2024-02-02')])).newPlaces).toEqual([]);
  });
  it('handles an empty year', () => {
    expect(yearReview(1999, inp([]))).toMatchObject({ visits: 0, daysAway: 0, busiestMonth: null, farthest: null });
  });
  it('lists years newest first', () => {
    expect(yearsWithVisits([day('goa', '2020-01-01'), day('goa', '2024-01-01'), visit({ place_id: 'goa' })])).toEqual([2024, 2020]);
  });
});

describe('goals', () => {
  const g = { id: 'g', year: 2024, metric: 'visits' as const, target: 10 };
  it('compares pace with the share of the year gone', () => {
    const r = yearReview(2024, inp([day('goa', '2024-01-01'), day('pune', '2024-01-02'), day('rome', '2024-01-03')]));
    expect(goalProgress(g, r, '2024-03-01')).toMatchObject({ value: 3, percent: 30, done: false, onTrack: true });
    expect(goalProgress(g, r, '2024-10-01').onTrack).toBe(false);
    expect(goalProgress({ ...g, target: 3 }, r, '2025-01-01').done).toBe(true);
  });
});

describe('companions, gaps, wishes, seasons', () => {
  it('sums companions once per day', () => {
    const [a] = companionStats([day('goa', '2024-01-01', '2024-01-03', { companions: ['Asha'] }), day('pune', '2024-01-03', '2024-01-05', { companions: ['Asha'] })], places);
    expect(a).toMatchObject({ visits: 2, places: 2, countries: 1, days: 5, first: '2024-01-01', last: '2024-01-03' });
  });
  it('finds the nearest missing region of the most complete country', () => {
    const admin1 = [{ code: 'IN-GA', iso2: 'IN', lat: 15, lon: 74 }, { code: 'IN-MH', iso2: 'IN', lat: 19, lon: 76 }, { code: 'IN-AS', iso2: 'IN', lat: 26, lon: 93 }, { code: 'IT-62', iso2: 'IT', lat: 42, lon: 12 }, { code: 'IT-25', iso2: 'IT', lat: 45, lon: 9 }];
    const status = computeStatus({ places: [goa, rome], visits: [day('goa', '2024-01-01'), day('rome', '2024-01-01')], overrides: [], admin1, countries: [{ iso2: 'IN', region_count: 3 }, { iso2: 'IT', region_count: 2 }] });
    const g = gapFinder(status, admin1, [goa, rome]);
    expect(g.map((x) => [x.iso2, x.remaining, x.nearest.code])).toEqual([['IT', 1, 'IT-25'], ['IN', 2, 'IN-MH']]);
  });
  it('suggests only unvisited wishes in range', () => {
    const w = [place({ id: 'a', wishlist: 1, lat: 15.5, lon: 74 }), place({ id: 'b', wishlist: 1, lat: 25, lon: 74 }), place({ id: 'c', wishlist: 1, lat: 15.4, lon: 74 }), place({ id: 'd', lat: 15.3, lon: 74 })];
    expect(nearbyWishes([{ lat: 15.3, lon: 74 }], w, (id) => id === 'c', new Set()).map((x) => x.place.id)).toEqual(['a']);
  });
  it('reads months and season clashes', () => {
    expect(parseMonths('4, 5,13,x,4')).toEqual([4, 5]);
    expect(outOfSeason('4,5', '2024-07-01')).toBe(true);
    expect(outOfSeason('', '2024-07-01')).toBeNull();
  });
});
