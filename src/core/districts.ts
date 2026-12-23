/** Which districts (second-level divisions) hold visited or wished-for places. Derived, never stored. */
import type { PlaceStatus } from './status';

export interface DistrictRef {
  fid: number;
  code: string;
  name: string;
  iso2: string;
  admin1_code: string | null;
}
export interface DistrictTally {
  status: Map<string, 'visited' | 'wishlist'>;
  byCountry: Map<string, number>;
  byRegion: Map<string, number>;
  visited: number;
}

export function tallyDistricts(districtOf: Map<string, DistrictRef>, places: Map<string, PlaceStatus>): DistrictTally {
  const status: DistrictTally['status'] = new Map();
  const byCountry = new Map<string, number>();
  const byRegion = new Map<string, number>();
  let visited = 0;
  for (const [placeId, d] of districtOf) {
    const s = places.get(placeId);
    if (!s || s === 'none') continue;
    const now = status.get(d.code);
    if (s !== 'visited') {
      if (!now) status.set(d.code, 'wishlist');
      continue;
    }
    if (now === 'visited') continue;
    status.set(d.code, 'visited');
    visited++;
    byCountry.set(d.iso2, (byCountry.get(d.iso2) ?? 0) + 1);
    if (d.admin1_code) byRegion.set(d.admin1_code, (byRegion.get(d.admin1_code) ?? 0) + 1);
  }
  return { status, byCountry, byRegion, visited };
}
