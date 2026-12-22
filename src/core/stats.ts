/**
 * Travel statistics, all derived live from data. One pure function per
 * metric group; nothing here is stored.
 *
 * Methods (also shown in the app's info popovers):
 * - Land area visited: sum of visited admin-1 region areas, plus the whole
 *   country where it is fully visited by a country-level visit or override,
 *   over all countries except Antarctica.
 * - Distance travelled: a round trip from home to each dated visit's place
 *   (trip legs replace this for visits inside trips once trips exist).
 * - Days: only day-precision ranges count; overlapping ranges count once.
 */
import { dayCount, fuzzy, yearOf } from './dates';
import { EARTH_CIRCUMFERENCE_KM, haversineKm } from './geo/distance';
import type { StatusResult } from './status';
import { isVisitedArea } from './status';
import type { Admin1Ref, CountryRef, PlaceRow, VisitRow } from './types';

export type Denominator = 'un193' | 'un195' | 'all';
export const INHABITED_CONTINENTS = ['Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania'];

export interface StatsInput {
  status: StatusResult;
  countries: CountryRef[];
  admin1: Pick<Admin1Ref, 'code' | 'iso2' | 'area_km2'>[];
  places: PlaceRow[];
  visits: VisitRow[];
  denominator: Denominator;
  home: { lat: number; lon: number } | null;
  /** Completed trips: their leg distance and first/last stop, used instead of home round trips. */
  trips?: { id: string; km: number; first: { lat: number; lon: number } | null; last: { lat: number; lon: number } | null }[];
}

export function inDenominator(c: Pick<CountryRef, 'un_member' | 'un_observer'>, d: Denominator): boolean {
  if (d === 'un193') return !!c.un_member;
  if (d === 'un195') return !!c.un_member || !!c.un_observer;
  return true;
}

export function denominatorSize(countries: CountryRef[], d: Denominator): number {
  return countries.filter((c) => inDenominator(c, d)).length;
}

export interface CountryProgress {
  iso2: string;
  name: string;
  visited: number;
  total: number;
  status: string;
}

export interface Extreme {
  placeId: string;
  name: string;
  value: number;
}

export interface Stats {
  countries: { visited: number; denominator: number; percent: number; outside: number; partial: number; full: number };
  continents: { covered: string[]; antarctica: boolean; byContinent: { continent: string; countries: number }[] };
  regions: { visited: number; perCountry: CountryProgress[] };
  land: { visitedKm2: number; totalKm2: number; percent: number };
  distance: { km: number | null; aroundEarth: number | null; method: 'trips-and-home-round-trips' };
  visitsPerYear: { year: number; visits: number }[];
  cumulativeCountries: { year: number; countries: number }[];
  visitsTotal: number;
  placesVisited: number;
  wishlistCount: number;
  daysAway: number;
  timeSpent: { iso2: string; name: string; days: number }[];
  extremes: {
    north: Extreme | null;
    south: Extreme | null;
    east: Extreme | null;
    west: Extreme | null;
    farthestFromHome: Extreme | null;
    mostVisited: Extreme | null;
    longestVisit: Extreme | null;
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Union length in days of inclusive [start, end] day ranges given as epoch days. */
export function unionDays(ranges: [number, number][]): number {
  if (!ranges.length) return 0;
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [cs, ce] = sorted[0];
  for (const [s, e] of sorted.slice(1)) {
    if (s <= ce + 1) ce = Math.max(ce, e);
    else {
      total += ce - cs + 1;
      [cs, ce] = [s, e];
    }
  }
  return total + (ce - cs + 1);
}

function epochDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

function dayRange(v: VisitRow): [number, number] | null {
  const s = fuzzy(v.start_date, v.date_precision);
  const e = v.end_date ? fuzzy(v.end_date, v.date_precision) : null;
  const n = dayCount(s, e);
  if (n === null || !s.iso) return null;
  const a = epochDay(s.iso);
  return [a, a + n - 1];
}

export function computeStats(input: StatsInput): Stats {
  const { status, countries, admin1, denominator } = input;
  const countryByIso = new Map(countries.map((c) => [c.iso2, c]));
  const livePlaces = input.places.filter((p) => !p.deleted_at);
  const placeById = new Map(livePlaces.map((p) => [p.id, p]));
  const liveVisits = input.visits.filter((v) => !v.deleted_at && placeById.has(v.place_id));

  // Countries
  let visited = 0;
  let outside = 0;
  let partial = 0;
  let full = 0;
  const visitedCountries: CountryRef[] = [];
  for (const c of countries) {
    const st = status.countries.get(c.iso2)?.status;
    if (!isVisitedArea(st)) continue;
    visitedCountries.push(c);
    if (st === 'partial') partial++;
    else full++;
    if (inDenominator(c, denominator)) visited++;
    else outside++;
  }
  const denom = denominatorSize(countries, denominator);

  // Continents
  const covered = new Set<string>();
  let antarctica = false;
  const perContinent = new Map<string, number>();
  for (const c of visitedCountries) {
    if (!c.continent) continue;
    if (c.continent === 'Antarctica') antarctica = true;
    else covered.add(c.continent);
    perContinent.set(c.continent, (perContinent.get(c.continent) ?? 0) + 1);
  }

  // Regions
  let regionsVisited = 0;
  for (const r of status.regions.values()) if (r.status === 'visited') regionsVisited++;
  const perCountry: CountryProgress[] = [];
  for (const c of visitedCountries) {
    const s = status.countries.get(c.iso2)!;
    perCountry.push({ iso2: c.iso2, name: c.name, visited: s.regionsVisited, total: s.regionsTotal, status: s.status });
  }
  perCountry.sort((a, b) => b.visited / Math.max(1, b.total) - a.visited / Math.max(1, a.total) || a.name.localeCompare(b.name));

  // Land area
  let totalKm2 = 0;
  for (const c of countries) if (c.continent !== 'Antarctica') totalKm2 += c.area_km2 ?? 0;
  const wholeCountry = new Set<string>();
  for (const c of countries) {
    const s = status.countries.get(c.iso2);
    if (s && s.status === 'visited' && (s.countryLevelVisit || s.override === 'visited')) wholeCountry.add(c.iso2);
  }
  let visitedKm2 = 0;
  for (const iso of wholeCountry) {
    const c = countryByIso.get(iso);
    if (c && c.continent !== 'Antarctica') visitedKm2 += c.area_km2 ?? 0;
  }
  for (const r of admin1) {
    if (wholeCountry.has(r.iso2) || countryByIso.get(r.iso2)?.continent === 'Antarctica') continue;
    if (status.regions.get(r.code)?.status === 'visited') visitedKm2 += r.area_km2 ?? 0;
  }

  // Distance
  let km: number | null = null;
  const tripIds = new Set((input.trips ?? []).map((t) => t.id));
  if (input.home) {
    km = 0;
    const home = input.home;
    for (const t of input.trips ?? []) {
      km += t.km;
      if (t.first) km += haversineKm(home.lat, home.lon, t.first.lat, t.first.lon);
      if (t.last) km += haversineKm(t.last.lat, t.last.lon, home.lat, home.lon);
    }
    for (const v of liveVisits) {
      if (v.trip_id && tripIds.has(v.trip_id)) continue;
      if (!v.start_date || v.date_precision === 'unknown') continue;
      const p = placeById.get(v.place_id)!;
      const pos = placePosition(p, countryByIso);
      if (!pos) continue;
      km += 2 * haversineKm(input.home.lat, input.home.lon, pos.lat, pos.lon);
    }
    km = Math.round(km);
  }

  // Per-year and cumulative countries
  const perYear = new Map<number, number>();
  const firstYear = new Map<string, number>();
  for (const v of liveVisits) {
    const y = yearOf(fuzzy(v.start_date, v.date_precision));
    if (y === null) continue;
    perYear.set(y, (perYear.get(y) ?? 0) + 1);
    const iso = placeById.get(v.place_id)!.country_iso2;
    if (iso && (!firstYear.has(iso) || firstYear.get(iso)! > y)) firstYear.set(iso, y);
  }
  const years = [...perYear.keys()].sort((a, b) => a - b);
  const visitsPerYear: Stats['visitsPerYear'] = [];
  const cumulativeCountries: Stats['cumulativeCountries'] = [];
  if (years.length) {
    let cum = 0;
    const byYear = new Map<number, number>();
    for (const y of firstYear.values()) byYear.set(y, (byYear.get(y) ?? 0) + 1);
    for (let y = years[0]; y <= years[years.length - 1]; y++) {
      visitsPerYear.push({ year: y, visits: perYear.get(y) ?? 0 });
      cum += byYear.get(y) ?? 0;
      cumulativeCountries.push({ year: y, countries: cum });
    }
  }

  // Days away and time per country
  const allRanges: [number, number][] = [];
  const rangesByCountry = new Map<string, [number, number][]>();
  let longestVisit: Extreme | null = null;
  for (const v of liveVisits) {
    const r = dayRange(v);
    if (!r) continue;
    allRanges.push(r);
    const p = placeById.get(v.place_id)!;
    if (p.country_iso2) {
      if (!rangesByCountry.has(p.country_iso2)) rangesByCountry.set(p.country_iso2, []);
      rangesByCountry.get(p.country_iso2)!.push(r);
    }
    const len = r[1] - r[0] + 1;
    if (!longestVisit || len > longestVisit.value) longestVisit = { placeId: p.id, name: p.name, value: len };
  }
  const timeSpent = [...rangesByCountry.entries()]
    .map(([iso2, rs]) => ({ iso2, name: countryByIso.get(iso2)?.name ?? iso2, days: unionDays(rs) }))
    .sort((a, b) => b.days - a.days);

  // Extremes among visited places with coordinates
  let north: Extreme | null = null;
  let south: Extreme | null = null;
  let east: Extreme | null = null;
  let west: Extreme | null = null;
  let farthest: Extreme | null = null;
  let mostVisited: Extreme | null = null;
  for (const p of livePlaces) {
    const n = status.visitCount.get(p.id) ?? 0;
    if (!n) continue;
    if (!mostVisited || n > mostVisited.value) mostVisited = { placeId: p.id, name: p.name, value: n };
    if (p.lat === null || p.lon === null || p.type === 'country') continue;
    if (!north || p.lat > north.value) north = { placeId: p.id, name: p.name, value: p.lat };
    if (!south || p.lat < south.value) south = { placeId: p.id, name: p.name, value: p.lat };
    if (!east || p.lon > east.value) east = { placeId: p.id, name: p.name, value: p.lon };
    if (!west || p.lon < west.value) west = { placeId: p.id, name: p.name, value: p.lon };
    if (input.home) {
      const d = haversineKm(input.home.lat, input.home.lon, p.lat, p.lon);
      if (!farthest || d > farthest.value) farthest = { placeId: p.id, name: p.name, value: Math.round(d) };
    }
  }

  return {
    countries: { visited, denominator: denom, percent: denom ? round1((visited / denom) * 100) : 0, outside, partial, full },
    continents: {
      covered: INHABITED_CONTINENTS.filter((c) => covered.has(c)),
      antarctica,
      byContinent: [...perContinent.entries()].map(([continent, n]) => ({ continent, countries: n })).sort((a, b) => b.countries - a.countries),
    },
    regions: { visited: regionsVisited, perCountry },
    land: { visitedKm2: Math.round(visitedKm2), totalKm2: Math.round(totalKm2), percent: totalKm2 ? Math.round((visitedKm2 / totalKm2) * 10000) / 100 : 0 },
    distance: { km, aroundEarth: km === null ? null : Math.round((km / EARTH_CIRCUMFERENCE_KM) * 100) / 100, method: 'trips-and-home-round-trips' },
    visitsPerYear,
    cumulativeCountries,
    visitsTotal: liveVisits.length,
    placesVisited: [...status.places.values()].filter((s) => s === 'visited').length,
    wishlistCount: livePlaces.filter((p) => p.wishlist && status.places.get(p.id) !== 'visited').length,
    daysAway: unionDays(allRanges),
    timeSpent,
    extremes: { north, south, east, west, farthestFromHome: farthest, mostVisited, longestVisit },
  };
}

function placePosition(p: PlaceRow, countries: Map<string, CountryRef>): { lat: number; lon: number } | null {
  if (p.lat !== null && p.lon !== null) return { lat: p.lat, lon: p.lon };
  const c = p.country_iso2 ? countries.get(p.country_iso2) : undefined;
  if (c && c.lat !== null && c.lon !== null) return { lat: c.lat, lon: c.lon };
  return null;
}
