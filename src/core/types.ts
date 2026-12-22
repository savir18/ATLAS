/** Plain row shapes shared by core functions. Mirrors the SQL schema. */
export type PlaceType = 'country' | 'region' | 'district' | 'town' | 'trek' | 'peak' | 'custom';
export type Precision = 'day' | 'month' | 'year' | 'unknown';
export type OverrideState = 'visited' | 'not_visited' | 'wishlist';

export interface PlaceRow {
  id: string;
  type: PlaceType;
  name: string;
  lat: number | null;
  lon: number | null;
  ref_kind: string | null;
  ref_id: string | null;
  country_iso2: string | null;
  admin1_code: string | null;
  wishlist: number;
  wishlist_added_at: string | null;
  priority: 'low' | 'med' | 'high' | null;
  notes: string | null;
  /** Month numbers the user marked as best, e.g. "4,5". */
  best_months?: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface VisitRow {
  id: string;
  place_id: string;
  start_date: string | null;
  end_date: string | null;
  date_precision: Precision;
  notes: string | null;
  rating: number | null;
  trip_id: string | null;
  batch_id: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  companions?: string[];
}

export interface OverrideRow {
  level: 'country' | 'admin1' | 'admin2';
  code: string;
  state: OverrideState;
  note: string | null;
  updated_at: string;
}

export interface CountryRef {
  iso2: string;
  name: string;
  continent: string | null;
  subregion?: string | null;
  area_km2: number | null;
  region_count: number;
  un_member: number;
  un_observer: number;
  lat: number | null;
  lon: number | null;
  population?: number | null;
  official_name?: string | null;
  iso3?: string | null;
  bbox?: string | null;
}

export interface Admin1Ref {
  code: string;
  fid: number;
  iso2: string;
  name: string;
  type?: string | null;
  area_km2: number | null;
}
