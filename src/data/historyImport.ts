/** Photo folders and Google location history: turns positions and times into places and visits. */
import { readExif } from '../core/exif';
import { nowIso, uuidv7 } from '../core/ids';
import { groupTownStays, type Stay } from '../core/takeout';
import type { PlaceRow, VisitRow } from '../core/types';
import { haversineKm } from '../core/geo/distance';
import { bridge, type Stmt } from './bridge';
import { emitChange } from './events';
import { addPhotos, knownHashes, type NewPhoto } from './planRepo';
import { locate, nearestCity, placeInsert, pushUndo, type CityRow } from './repo';

type Town = Pick<CityRow, 'geonameid' | 'name' | 'lat' | 'lon' | 'country_iso2'>;

/** City lookups repeat heavily; positions within about a kilometre share one. */
function townFinder(): (lat: number, lon: number) => Promise<Town | null> {
  const cache = new Map<string, Promise<Town | null>>();
  return (lat, lon) => {
    const k = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    if (!cache.has(k)) cache.set(k, nearestCity(lat, lon, 30));
    return cache.get(k)!;
  };
}

export interface FoundVisit {
  key: string;
  town: Town;
  start: string;
  end: string;
  /** Already covered by a visit in the atlas. */
  known: boolean;
}

function covered(town: Town, start: string, end: string, places: PlaceRow[], visits: VisitRow[]): boolean {
  const ids = new Set(places.filter((p) => !p.deleted_at && p.ref_kind === 'city' && p.ref_id === String(town.geonameid)).map((p) => p.id));
  if (!ids.size) return false;
  return visits.some((v) => !v.deleted_at && ids.has(v.place_id) && v.start_date !== null && v.date_precision === 'day' && v.start_date <= end && (v.end_date ?? v.start_date) >= start);
}

export async function findVisits(stays: Stay[], home: { lat: number; lon: number } | null, homeKm: number, minHours: number, places: PlaceRow[], visits: VisitRow[], onProgress: (done: number, total: number) => void): Promise<FoundVisit[]> {
  const find = townFinder();
  const towns = new Map<string, Town>();
  const keyed: (Stay & { key: string })[] = [];
  for (const [i, s] of stays.entries()) {
    if (i % 50 === 0) onProgress(i, stays.length);
    if (home && haversineKm(home.lat, home.lon, s.lat, s.lon) < homeKm) continue;
    const town = await find(s.lat, s.lon);
    if (!town) continue;
    towns.set(String(town.geonameid), town);
    keyed.push({ ...s, key: String(town.geonameid) });
  }
  onProgress(stays.length, stays.length);
  return groupTownStays(keyed, minHours).map((v) => {
    const town = towns.get(v.key)!;
    return { key: `${v.key}:${v.start}`, town, start: v.start, end: v.end, known: covered(town, v.start, v.end, places, visits) };
  });
}

/** Creates the chosen visits, reusing places that exist. One transaction, one undo step. */
export async function saveVisits(found: FoundVisit[], places: PlaceRow[], locatedWith: string): Promise<{ places: number; visits: number; visitIds: Map<string, { placeId: string; visitId: string }> }> {
  const stmts: Stmt[] = [];
  const batch = uuidv7();
  const now = nowIso();
  const byCity = new Map(places.filter((p) => !p.deleted_at && p.ref_kind === 'city').map((p) => [p.ref_id!, p.id]));
  const created: string[] = [];
  const visitIds = new Map<string, { placeId: string; visitId: string }>();
  for (const f of found) {
    const cid = String(f.town.geonameid);
    let placeId = byCity.get(cid);
    if (!placeId) {
      placeId = uuidv7();
      const loc = await locate(f.town.lon, f.town.lat);
      stmts.push(placeInsert(placeId, { type: 'town', name: f.town.name, lat: f.town.lat, lon: f.town.lon, ref_kind: 'city', ref_id: cid, country_iso2: f.town.country_iso2 || loc.iso2, admin1_code: loc.admin1 }, locatedWith));
      byCity.set(cid, placeId);
      created.push(placeId);
    }
    const visitId = uuidv7();
    stmts.push({
      sql: `INSERT INTO visits(id, place_id, start_date, end_date, date_precision, batch_id, created_at, updated_at) VALUES (?1,?2,?3,?4,'day',?5,?6,?6)`,
      params: [visitId, placeId, f.start, f.end !== f.start ? f.end : null, batch, now],
    });
    visitIds.set(f.key, { placeId, visitId });
  }
  if (stmts.length) {
    await bridge.batch(stmts);
    emitChange(['places', 'visits']);
    pushUndo({
      label: 'undo.import',
      stmts: [
        { sql: 'UPDATE visits SET deleted_at = ?2 WHERE batch_id = ?1', params: [batch, now] },
        ...created.map((id) => ({ sql: 'UPDATE places SET deleted_at = ?2 WHERE id = ?1', params: [id, now] })),
      ],
      tables: ['places', 'visits'],
    });
  }
  return { places: created.length, visits: found.length, visitIds };
}

// ---------- photos ----------

export interface ScannedPhoto {
  file: File;
  lat: number | null;
  lon: number | null;
  takenAt: string | null;
  sha256: string;
}

async function hash(buf: ArrayBuffer): Promise<string> {
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reads each photo once. Files that are already in the atlas are left out. */
export async function scanPhotos(files: File[], onProgress: (done: number, total: number) => void): Promise<{ photos: ScannedPhoto[]; duplicates: number }> {
  const seen = await knownHashes();
  const photos: ScannedPhoto[] = [];
  let duplicates = 0;
  for (const [i, file] of files.entries()) {
    onProgress(i, files.length);
    const buf = await file.arrayBuffer();
    const sha256 = await hash(buf);
    if (seen.has(sha256)) {
      duplicates++;
      continue;
    }
    seen.add(sha256);
    photos.push({ file, sha256, ...readExif(buf) });
  }
  onProgress(files.length, files.length);
  return { photos, duplicates };
}

/** Photos as short stays, so that they group into visits the same way as location history. */
export function photoStays(photos: ScannedPhoto[]): Stay[] {
  return photos.filter((p) => p.lat !== null && p.lon !== null && p.takenAt).map((p) => ({ lat: p.lat!, lon: p.lon!, start: p.takenAt!, end: p.takenAt! }));
}

/** A small JPEG preview; the original file is never copied. */
export async function makeThumb(file: File, size = 480): Promise<string> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, size / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c.toDataURL('image/jpeg', 0.78);
}

/** Attaches photos to the visit of their town and day, or to the place alone when no visit fits. */
export async function attachPhotos(photos: ScannedPhoto[], places: PlaceRow[], visits: VisitRow[], onProgress: (done: number, total: number) => void): Promise<{ attached: number; failed: number }> {
  const find = townFinder();
  const byCity = new Map(places.filter((p) => !p.deleted_at && p.ref_kind === 'city').map((p) => [p.ref_id!, p.id]));
  let buf: NewPhoto[] = [];
  let attached = 0;
  let failed = 0;
  for (const [i, p] of photos.entries()) {
    onProgress(i, photos.length);
    if (p.lat === null || p.lon === null) continue;
    const town = await find(p.lat, p.lon);
    const placeId = town && byCity.get(String(town.geonameid));
    if (!placeId) continue;
    const d = p.takenAt?.slice(0, 10) ?? null;
    const visit = d ? visits.find((v) => !v.deleted_at && v.place_id === placeId && v.date_precision === 'day' && v.start_date! <= d && (v.end_date ?? v.start_date!) >= d) : undefined;
    try {
      buf.push({ place_id: placeId, visit_id: visit?.id ?? null, file_name: p.file.name, taken_at: p.takenAt, lat: p.lat, lon: p.lon, thumb: await makeThumb(p.file), sha256: p.sha256 });
      attached++;
    } catch {
      failed++; // not a readable image
    }
    if (buf.length >= 25) {
      await addPhotos(buf);
      buf = [];
    }
  }
  await addPhotos(buf);
  onProgress(photos.length, photos.length);
  return { attached, failed };
}

/** Adds photos to one chosen place, with or without a position in the file. */
export async function addPhotosTo(placeId: string, visits: VisitRow[], files: File[]): Promise<{ attached: number; failed: number; duplicates: number }> {
  const { photos, duplicates } = await scanPhotos(files, () => {});
  const out: NewPhoto[] = [];
  let failed = 0;
  for (const p of photos) {
    const d = p.takenAt?.slice(0, 10) ?? null;
    const visit = d ? visits.find((v) => v.date_precision === 'day' && v.start_date! <= d && (v.end_date ?? v.start_date!) >= d) : undefined;
    try {
      out.push({ place_id: placeId, visit_id: visit?.id ?? null, file_name: p.file.name, taken_at: p.takenAt, lat: p.lat, lon: p.lon, thumb: await makeThumb(p.file), sha256: p.sha256 });
    } catch {
      failed++;
    }
  }
  await addPhotos(out);
  return { attached: out.length, failed, duplicates };
}
