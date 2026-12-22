/**
 * Google location history: the phone's Timeline export (Android and iOS) and the older
 * Takeout files. Everything becomes "stays", which are then grouped into town visits.
 */
export interface Stay {
  lat: number;
  lon: number;
  start: string; // ISO timestamp, keeping the offset the file had
  end: string;
}

type J = Record<string, unknown>;
const obj = (v: unknown): J | null => (v && typeof v === 'object' ? (v as J) : null);

function point(v: unknown): { lat: number; lon: number } | null {
  const o = obj(v);
  if (typeof v === 'string' || typeof o?.latLng === 'string') {
    const nums = (typeof v === 'string' ? v : (o!.latLng as string)).match(/-?\d+(?:\.\d+)?/g);
    return nums && nums.length >= 2 ? valid(Number(nums[0]), Number(nums[1])) : null;
  }
  if (o && o.latitudeE7 != null && o.longitudeE7 != null) return valid(fixE7(Number(o.latitudeE7)), fixE7(Number(o.longitudeE7)));
  return null;
}
/** Some old exports overflowed 32 bits. */
function fixE7(n: number): number {
  return (n > 1_800_000_000 ? n - 4_294_967_296 : n) / 1e7;
}
function valid(lat: number, lon: number): { lat: number; lon: number } | null {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0) ? { lat, lon } : null;
}
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

export function parseTakeout(data: unknown): Stay[] {
  const root = obj(data);
  const out: Stay[] = [];
  const add = (loc: unknown, start: unknown, end: unknown) => {
    const p = point(loc);
    if (p && isTime(start) && isTime(end) && Date.parse(end) >= Date.parse(start)) out.push({ ...p, start, end });
  };
  const segments = Array.isArray(data) ? data : Array.isArray(root?.semanticSegments) ? root.semanticSegments : null;
  if (segments) {
    for (const x of segments) {
      const seg = obj(x);
      const top = obj(obj(seg?.visit)?.topCandidate);
      if (top) add(top.placeLocation, seg!.startTime, seg!.endTime);
    }
  } else if (Array.isArray(root?.timelineObjects)) {
    for (const x of root.timelineObjects) {
      const pv = obj(obj(x)?.placeVisit);
      const d = obj(pv?.duration);
      if (pv && d) add(pv.location, d.startTimestamp ?? ms(d.startTimestampMs), d.endTimestamp ?? ms(d.endTimestampMs));
    }
  } else if (Array.isArray(root?.locations)) {
    return staysFromRecords(root.locations);
  } else throw new Error('not a Google location history file');
  return out.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}

function ms(v: unknown): string | null {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? new Date(n).toISOString() : null;
}

const CELL = 0.1; // degrees; roughly a town
const MAX_GAP_MS = 3 * 3_600_000;

/** Raw records are single points: join consecutive ones that stay in the same cell. */
function staysFromRecords(list: unknown[]): Stay[] {
  const pts: { lat: number; lon: number; t: number }[] = [];
  for (const x of list) {
    const o = obj(x);
    const p = point(o);
    const time = o?.timestamp ?? ms(o?.timestampMs);
    if (p && isTime(time)) pts.push({ ...p, t: Date.parse(time) });
  }
  pts.sort((a, b) => a.t - b.t);
  const out: Stay[] = [];
  let i = 0;
  while (i < pts.length) {
    let j = i;
    while (j + 1 < pts.length && pts[j + 1].t - pts[j].t <= MAX_GAP_MS && Math.abs(pts[j + 1].lat - pts[i].lat) < CELL && Math.abs(pts[j + 1].lon - pts[i].lon) < CELL) j++;
    if (pts[j].t - pts[i].t >= 30 * 60_000) out.push({ lat: pts[i].lat, lon: pts[i].lon, start: new Date(pts[i].t).toISOString(), end: new Date(pts[j].t).toISOString() });
    i = j + 1;
  }
  return out;
}

export interface TownStay {
  key: string;
  start: string; // local day
  end: string;
  hours: number;
}

const day = (iso: string) => iso.slice(0, 10);
const dayNo = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86_400_000);

/**
 * Groups stays that were matched to a town into visits: the same town with no more than
 * one day between stays is one visit. Short stops (under minHours in total) are left out.
 */
export function groupTownStays(stays: (Stay & { key: string })[], minHours = 3): TownStay[] {
  const byKey = new Map<string, (Stay & { key: string })[]>();
  for (const s of stays) byKey.set(s.key, [...(byKey.get(s.key) ?? []), s]);
  const out: TownStay[] = [];
  for (const [key, list] of byKey) {
    list.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    let cur: TownStay | null = null;
    for (const s of list) {
      const hours = (Date.parse(s.end) - Date.parse(s.start)) / 3_600_000;
      if (cur && dayNo(day(s.start)) - dayNo(cur.end) <= 1) {
        if (day(s.end) > cur.end) cur.end = day(s.end);
        cur.hours += hours;
      } else {
        if (cur) out.push(cur);
        cur = { key, start: day(s.start), end: day(s.end), hours };
      }
    }
    if (cur) out.push(cur);
  }
  return out.filter((v) => v.hours >= minHours).sort((a, b) => a.start.localeCompare(b.start));
}
