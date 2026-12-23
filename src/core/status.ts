/**
 * Derived travel status. Nothing here is stored: it is recomputed from
 * places, visits and overrides whenever they change.
 * Rules follow the "What visited means" table in docs/PLAN.md.
 */
import type { Admin1Ref, CountryRef, OverrideRow, PlaceRow, VisitRow } from './types';

export type AreaStatus = 'none' | 'wishlist' | 'partial' | 'visited';
export type PlaceStatus = 'none' | 'wishlist' | 'planned' | 'visited';

export interface RegionState {
  status: 'none' | 'wishlist' | 'visited';
  derivedVisited: boolean;
  override: OverrideRow['state'] | null;
  visits: number;
}

export interface CountryState {
  status: AreaStatus;
  override: OverrideRow['state'] | null;
  regionsVisited: number;
  regionsTotal: number;
  countryLevelVisit: boolean;
  visits: number;
}

export interface StatusResult {
  regions: Map<string, RegionState>;
  countries: Map<string, CountryState>;
  places: Map<string, PlaceStatus>;
  visitCount: Map<string, number>;
}

export interface StatusInput {
  places: PlaceRow[];
  visits: VisitRow[];
  overrides: OverrideRow[];
  admin1: Pick<Admin1Ref, 'code' | 'iso2'>[];
  countries: Pick<CountryRef, 'iso2' | 'region_count'>[];
  plannedPlaceIds?: Set<string>;
}

export function computeStatus(input: StatusInput): StatusResult {
  const livePlaces = input.places.filter((p) => !p.deleted_at);
  const placeById = new Map(livePlaces.map((p) => [p.id, p]));
  const visitCount = new Map<string, number>();
  for (const v of input.visits) {
    if (v.deleted_at || !placeById.has(v.place_id)) continue;
    visitCount.set(v.place_id, (visitCount.get(v.place_id) ?? 0) + 1);
  }

  const ov = new Map<string, OverrideRow['state']>();
  for (const o of input.overrides) ov.set(`${o.level}:${o.code}`, o.state);

  const regionVisits = new Map<string, number>();
  const regionWish = new Set<string>();
  const countryVisits = new Map<string, number>();
  const countryLevelVisit = new Set<string>();
  const countryWish = new Set<string>();

  for (const p of livePlaces) {
    const n = visitCount.get(p.id) ?? 0;
    const isCountryPlace = p.type === 'country' || p.ref_kind === 'country';
    if (n > 0) {
      if (p.admin1_code && !isCountryPlace) regionVisits.set(p.admin1_code, (regionVisits.get(p.admin1_code) ?? 0) + n);
      if (p.country_iso2) {
        countryVisits.set(p.country_iso2, (countryVisits.get(p.country_iso2) ?? 0) + n);
        if (isCountryPlace) countryLevelVisit.add(p.country_iso2);
      }
    } else if (p.wishlist) {
      if (p.admin1_code && !isCountryPlace) regionWish.add(p.admin1_code);
      if (p.country_iso2) countryWish.add(p.country_iso2);
    }
  }

  const regions = new Map<string, RegionState>();
  const regionsVisitedByCountry = new Map<string, number>();
  for (const r of input.admin1) {
    const o = ov.get(`admin1:${r.code}`) ?? null;
    const visits = regionVisits.get(r.code) ?? 0;
    const derivedVisited = visits > 0;
    let status: RegionState['status'] = 'none';
    if (o === 'not_visited') status = 'none';
    else if (o === 'visited' || derivedVisited) status = 'visited';
    else if (o === 'wishlist' || regionWish.has(r.code)) status = 'wishlist';
    regions.set(r.code, { status, derivedVisited, override: o, visits });
    if (status === 'visited') regionsVisitedByCountry.set(r.iso2, (regionsVisitedByCountry.get(r.iso2) ?? 0) + 1);
    else if (status === 'wishlist') countryWish.add(r.iso2);
  }

  const countries = new Map<string, CountryState>();
  for (const c of input.countries) {
    const o = ov.get(`country:${c.iso2}`) ?? null;
    const rv = regionsVisitedByCountry.get(c.iso2) ?? 0;
    const total = c.region_count;
    const visits = countryVisits.get(c.iso2) ?? 0;
    const levelVisit = countryLevelVisit.has(c.iso2);
    let status: AreaStatus = 'none';
    if (o === 'not_visited') status = 'none';
    else if (o === 'visited' || levelVisit || (total > 0 && rv >= total)) status = 'visited';
    else if (rv > 0 || visits > 0) status = 'partial';
    else if (o === 'wishlist' || countryWish.has(c.iso2)) status = 'wishlist';
    countries.set(c.iso2, { status, override: o, regionsVisited: rv, regionsTotal: total, countryLevelVisit: levelVisit, visits });
  }

  const places = new Map<string, PlaceStatus>();
  for (const p of livePlaces) {
    let s: PlaceStatus = 'none';
    if ((visitCount.get(p.id) ?? 0) > 0) s = 'visited';
    else if (input.plannedPlaceIds?.has(p.id)) s = 'planned';
    else if (p.wishlist) s = 'wishlist';
    places.set(p.id, s);
  }
  return { regions, countries, places, visitCount };
}

export function isVisitedArea(s: AreaStatus | RegionState['status'] | undefined): boolean {
  return s === 'visited' || s === 'partial';
}
