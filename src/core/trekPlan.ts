/** Trek planning on top of a recorded or planned track: walking times, day stages, sleeping-height checks, comparisons. Pure. */
export interface Profile {
  km: number[];
  ele: (number | null)[];
}
export interface Pace {
  kmh: number;
  /** Extra hours per 1,000 m climbed. Naismith's rule is 5 km/h plus 1 h per 600 m, i.e. about 1.67. */
  hoursPer1000m: number;
}
export const NAISMITH: Pace = { kmh: 5, hoursPer1000m: 1000 / 600 };

const NOISE_M = 5; // climbs smaller than this are treated as noise

/** Cumulative hours, ascent and descent along the profile. */
export function cumulative(p: Profile, pace: Pace): { h: number[]; up: number[]; down: number[] } {
  const h = [0];
  const up = [0];
  const down = [0];
  let ref = p.ele.find((e) => e !== null) ?? 0;
  let u = 0;
  let d = 0;
  for (let i = 1; i < p.km.length; i++) {
    const e = p.ele[i];
    if (e !== null) {
      const dz = e - ref;
      if (Math.abs(dz) >= NOISE_M) {
        if (dz > 0) u += dz;
        else d -= dz;
        ref = e;
      }
    }
    up.push(u);
    down.push(d);
    h.push(p.km[i] / Math.max(0.5, pace.kmh) + (u / 1000) * pace.hoursPer1000m);
  }
  return { h, up, down };
}

export function walkingHours(km: number, ascentM: number, pace: Pace = NAISMITH): number {
  return km / Math.max(0.5, pace.kmh) + (ascentM / 1000) * pace.hoursPer1000m;
}

export interface Stage {
  day: number;
  from: number; // profile index
  to: number;
  km: number;
  up: number;
  down: number;
  hours: number;
  sleepM: number | null;
}

/** Splits the walk into days of roughly equal effort, none longer than maxHours. */
export function planStages(p: Profile, maxHours: number, pace: Pace = NAISMITH): Stage[] {
  const n = p.km.length;
  if (n < 2) return [];
  const c = cumulative(p, pace);
  const total = c.h[n - 1];
  if (total <= 0) return [];
  const days = Math.min(n - 1, Math.max(1, Math.ceil(total / Math.max(1, maxHours) - 1e-9)));
  const out: Stage[] = [];
  let from = 0;
  for (let d = 1; d <= days; d++) {
    let to = n - 1;
    if (d < days) {
      const goal = (total * d) / days;
      to = from + 1;
      // Leave at least one step for each remaining day.
      while (to < n - 1 - (days - d) && c.h[to] < goal) to++;
    }
    out.push({ day: d, from, to, km: p.km[to] - p.km[from], up: c.up[to] - c.up[from], down: c.down[to] - c.down[from], hours: c.h[to] - c.h[from], sleepM: p.ele[to] });
    from = to;
  }
  return out;
}

export type AltitudeWarning = { day: number; kind: 'gain'; gain: number; sleepM: number } | { day: number; kind: 'rest'; nights: number };

/**
 * Wilderness Medical Society guidance for healthy trekkers: above 3,000 m raise the sleeping
 * height by no more than 500 m a night, and add a rest day every 3 to 4 days.
 */
export function altitudeWarnings(sleep: (number | null)[], startM: number | null): AltitudeWarning[] {
  const out: AltitudeWarning[] = [];
  let prev = startM;
  let climbing = 0;
  sleep.forEach((m, i) => {
    if (m === null) return;
    if (m > 3000) {
      const gain = m - Math.max(prev ?? 3000, 3000);
      if (gain > 500) out.push({ day: i + 1, kind: 'gain', gain: Math.round(gain), sleepM: Math.round(m) });
      if (prev !== null && m > prev + 50) climbing++;
      else climbing = 0;
      if (climbing > 0 && climbing % 4 === 0) out.push({ day: i + 1, kind: 'rest', nights: climbing });
    } else climbing = 0;
    prev = m;
  });
  return out;
}

/** Resamples several profiles onto one distance axis so they can share a chart. */
export function overlay(profiles: Profile[], points = 300): { km: number[]; series: (number | null)[][] } {
  const max = Math.max(0, ...profiles.map((p) => p.km[p.km.length - 1] ?? 0));
  const km = Array.from({ length: points }, (_, i) => (max * i) / (points - 1));
  const series = profiles.map((p) => {
    let j = 0;
    const last = p.km[p.km.length - 1] ?? -1;
    return km.map((x) => {
      if (x > last + 1e-9) return null;
      while (j < p.km.length - 1 && p.km[j + 1] < x) j++;
      const a = p.ele[j];
      const b = p.ele[Math.min(j + 1, p.ele.length - 1)];
      if (a === null || b === null) return a ?? b;
      const span = p.km[Math.min(j + 1, p.km.length - 1)] - p.km[j];
      return span > 0 ? a + (b - a) * Math.min(1, Math.max(0, (x - p.km[j]) / span)) : a;
    });
  });
  return { km, series };
}
