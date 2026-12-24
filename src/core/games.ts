/** Rules of the map games: seeded choices, scoring, clues, shapes. Pure, no I/O. */
import { haversineKm } from './geo/distance';
import { normalize } from './search/normalize';

export type GameId = 'photo' | 'pin' | 'find' | 'mystery' | 'flags' | 'capitals' | 'shapes' | 'nameall';
export const GAMES: GameId[] = ['photo', 'pin', 'find', 'mystery', 'flags', 'capitals', 'shapes', 'nameall'];
export type Area = 'world' | 'Africa' | 'Asia' | 'Europe' | 'North America' | 'South America' | 'Oceania' | 'IN';
export const AREAS: Area[] = ['world', 'Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'IN'];
export type Level = 'easy' | 'medium' | 'hard';

/** Which areas make sense for a game: the quizzes about flags and capitals have nothing to ask inside one country. */
export function areasFor(game: GameId): Area[] {
  return game === 'photo' || game === 'pin' || game === 'find' || game === 'shapes' || game === 'nameall' ? AREAS : AREAS.filter((a) => a !== 'IN');
}
export const ROUNDS: Record<GameId, number> = { photo: 5, pin: 5, find: 10, mystery: 5, flags: 10, capitals: 10, shapes: 10, nameall: 1 };
export const ROUND_MAX = 5000;
export const QUIZ_MAX = 1000;
export function maxScore(game: GameId, rounds: number, items = 0): number {
  return game === 'nameall' ? items : rounds * (game === 'photo' || game === 'pin' || game === 'find' || game === 'mystery' ? ROUND_MAX : QUIZ_MAX);
}

// ---------- chance that can be repeated ----------
export type Rng = () => number;
export function seeded(seed: string): Rng {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(list: readonly T[], rng: Rng): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** Up to n items, no two from the same group until every group has had a turn. */
export function spread<T>(list: readonly T[], n: number, group: (x: T) => string, rng: Rng): T[] {
  const byGroup = new Map<string, T[]>();
  for (const x of shuffle(list, rng)) byGroup.set(group(x), [...(byGroup.get(group(x)) ?? []), x]);
  const out: T[] = [];
  for (let round = 0; out.length < n; round++) {
    const turn = shuffle([...byGroup.values()].filter((g) => g.length > round), rng);
    if (!turn.length) break;
    for (const g of turn) if (out.length < n) out.push(g[round]);
  }
  return out;
}

// ---------- scoring ----------
/** How far apart things are in each area: a 200 km miss is good for the world and poor inside one country. */
const SCALE_KM: Record<Area, number> = { world: 1700, Africa: 1000, Asia: 1200, Europe: 600, 'North America': 1000, 'South America': 850, Oceania: 1200, IN: 380 };
export function distanceScore(km: number, area: Area): number {
  if (!Number.isFinite(km) || km < 0) return 0;
  const free = SCALE_KM[area] * 0.012;
  return Math.round(ROUND_MAX * Math.exp(-Math.max(0, km - free) / SCALE_KM[area]));
}
/** Three tries to find a country on the map. */
export const FIND_TRIES = 3;
export function findScore(wrongTries: number, solved: boolean): number {
  return solved ? [ROUND_MAX, 3000, 1500][wrongTries] ?? 0 : 0;
}
export function mysteryScore(cluesShown: number, wrongTries: number, solved: boolean): number {
  return solved ? Math.max(500, ROUND_MAX - Math.max(0, cluesShown - 1) * 700 - wrongTries * 1000) : 0;
}
export type Grade = 'great' | 'good' | 'fair' | 'miss';
export function grade(score: number, max: number): Grade {
  const s = max > 0 ? score / max : 0;
  return s >= 0.9 ? 'great' : s >= 0.6 ? 'good' : s >= 0.2 ? 'fair' : 'miss';
}
const SQUARE: Record<Grade, string> = { great: '🟩', good: '🟨', fair: '🟧', miss: '⬛' };
export function shareText(title: string, scores: number[], max: number): string {
  const each = scores.length ? max / scores.length : 1;
  return `${title}\n${scores.reduce((a, b) => a + b, 0)} / ${max}\n${scores.map((s) => SQUARE[grade(s, each)]).join('')}`;
}

/** Days in a row with a daily game, counting back from today, or from yesterday if today is still open. */
export function streak(days: Iterable<string>, today: string): number {
  const have = new Set(days);
  const back = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  let d = have.has(today) ? today : back(today);
  let n = 0;
  while (have.has(d)) {
    n++;
    d = back(d);
  }
  return n;
}

// ---------- multiple choice ----------
export interface QuizCountry {
  iso2: string;
  name: string;
  continent: string | null;
  subregion: string | null;
}
/** The answer and three others, from the same part of the world where there are enough. */
export function choices<T extends QuizCountry>(answer: T, pool: readonly T[], rng: Rng, n = 4): T[] {
  const rest = shuffle(pool.filter((c) => c.iso2 !== answer.iso2), rng);
  const near = (c: T) => (c.subregion && c.subregion === answer.subregion ? 0 : c.continent === answer.continent ? 1 : 2);
  // One stranger keeps it from always being "which neighbour".
  const close = [...rest].sort((a, b) => near(a) - near(b)).slice(0, n - 2);
  const far = rest.find((c) => !close.includes(c));
  return shuffle([answer, ...close, ...(far ? [far] : [])].slice(0, n), rng);
}

/** Capitals where the source is out of date, lists several, or gives the local spelling. Null: left out of the quiz. */
export const CAPITALS: Record<string, string | null> = {
  KZ: 'Astana', CI: 'Yamoussoukro', DK: 'Copenhagen', SS: 'Juba', PW: 'Ngerulmud', TT: 'Port of Spain', ZA: 'Pretoria, Cape Town and Bloemfontein', BO: 'Sucre and La Paz',
  AD: 'Andorra la Vella', BJ: 'Porto-Novo', BI: 'Gitega', LK: 'Sri Jayawardenepura Kotte', TZ: 'Dodoma', CO: 'Bogotá',
  // No capital, a disputed one, or one that is being moved.
  NR: null, PS: null, IL: null, GQ: null,
};
export function capitalOf(iso2: string, fact: string | null): string | null {
  return iso2 in CAPITALS ? CAPITALS[iso2] : fact;
}
/** A capital that contains the country's name gives itself away ("Mexico City", "Singapore"). */
export function tellsItself(country: string, capital: string): boolean {
  const c = normalize(country);
  const k = normalize(capital);
  return k.includes(c) || c.includes(k);
}

// ---------- mystery country ----------
export interface ClueSource extends QuizCountry {
  population: number | null;
  area_km2: number | null;
  capital: string | null;
  currency: string | null;
  languages: string[];
  neighbors: string[];
  landlocked: boolean;
  driving: 'left' | 'right' | null;
  /** Average of the warmest and coldest month's day high, and rain in a year, at the capital. */
  climate: { warm: number; cold: number; rain: number } | null;
}
export type Clue =
  | { kind: 'climate'; warm: number; cold: number; rain: number }
  | { kind: 'size'; area: number; population: number }
  | { kind: 'coast'; landlocked: boolean; neighbors: number; driving: 'left' | 'right' | null }
  | { kind: 'language'; languages: string[] }
  | { kind: 'region'; region: string }
  | { kind: 'neighbors'; names: string[] }
  | { kind: 'capital'; name: string };
/** From vague to nearly giving it away. */
export function clues(c: ClueSource, nameOf: (iso2: string) => string | undefined): Clue[] {
  const out: Clue[] = [];
  if (c.climate) out.push({ kind: 'climate', ...c.climate });
  if (c.area_km2 && c.population) out.push({ kind: 'size', area: c.area_km2, population: c.population });
  out.push({ kind: 'coast', landlocked: c.landlocked, neighbors: c.neighbors.length, driving: c.driving });
  if (c.subregion) out.push({ kind: 'region', region: c.subregion });
  // "Icelandic" would end the round.
  const stem = normalize(c.name).slice(0, 4);
  const langs = c.languages.filter((l) => !normalize(l).startsWith(stem));
  if (langs.length) out.push({ kind: 'language', languages: langs.slice(0, 3) });
  const names = c.neighbors.map(nameOf).filter((x): x is string => !!x);
  if (names.length) out.push({ kind: 'neighbors', names: names.slice(0, 4) });
  if (c.capital && !tellsItself(c.name, c.capital)) out.push({ kind: 'capital', name: c.capital });
  return out;
}

// ---------- name them all ----------
/** Everyday and former names that should count, by country code. */
const ALSO: Record<string, string[]> = {
  US: ['usa', 'america', 'united states of america'], GB: ['uk', 'britain', 'great britain', 'england'], AE: ['uae', 'emirates'], CD: ['drc', 'dr congo', 'democratic republic of the congo', 'congo kinshasa'],
  CG: ['congo', 'republic of the congo', 'congo brazzaville'], KR: ['korea', 'south korea'], KP: ['north korea'], CZ: ['czech republic', 'czechia'], MM: ['burma', 'myanmar'], SZ: ['swaziland', 'eswatini'],
  CI: ['cote divoire', 'ivory coast'], CV: ['cape verde', 'cabo verde'], TL: ['east timor', 'timor leste'], MK: ['macedonia', 'north macedonia'], TR: ['turkiye', 'turkey'], VA: ['vatican', 'holy see', 'vatican city'],
  BA: ['bosnia'], PG: ['png'], CF: ['car', 'central african republic'], TT: ['trinidad'], AG: ['antigua'], KN: ['st kitts', 'st kitts and nevis', 'saint kitts'], LC: ['st lucia'], VC: ['st vincent', 'saint vincent', 'st vincent and the grenadines'],
  ST: ['sao tome'], FM: ['federated states of micronesia'], RU: ['russian federation'], NL: ['holland'], GM: ['the gambia', 'gambia'], BS: ['the bahamas', 'bahamas'], RS: ['republic of serbia', 'serbia'], TZ: ['tanzania'], PS: ['palestine'],
};
const key = (s: string) => normalize(s.replace(/['’‘ʻʼ`]/g, ''));
export function nameIndex(items: { code: string; name: string }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const i of items) for (const n of [i.name, ...(ALSO[i.code] ?? [])]) if (!m.has(key(n))) m.set(key(n), i.code);
  return m;
}
/** The code a typed text names. `done` keeps "Niger" from being taken while "Nigeria" may still be coming. */
export function matchName(text: string, index: Map<string, string>, found: ReadonlySet<string>, done = false): string | null {
  const k = key(text);
  const code = index.get(k);
  if (!code || found.has(code)) return null;
  if (!done) for (const [other, c] of index) if (c !== code && !found.has(c) && other.startsWith(k)) return null;
  return code;
}

// ---------- outlines ----------
type Ring = number[][];
/**
 * An SVG path of a country or state, filling a square of `size`. Far-off islands are left out so that the
 * outline people know stays large; outlines over the date line are joined up.
 */
export function outline(polygons: Ring[][], size: number): string {
  const areaOf = (r: Ring) => {
    let a = 0;
    for (let i = 1; i < r.length; i++) a += r[i - 1][0] * r[i][1] - r[i][0] * r[i - 1][1];
    return Math.abs(a / 2) * Math.cos((r[0][1] * Math.PI) / 180);
  };
  const parts = polygons.filter((p) => p[0]?.length > 3).map((p) => ({ p, a: areaOf(p[0]) })).sort((a, b) => b.a - a.a);
  if (!parts.length) return '';
  const main = parts[0].p[0];
  const mid = (r: Ring) => [r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length];
  const [mx, my] = mid(main);
  const span = Math.max(...main.map((q) => q[0])) - Math.min(...main.map((q) => q[0])) + Math.max(...main.map((q) => q[1])) - Math.min(...main.map((q) => q[1]));
  const keep = parts.filter(({ p, a }) => {
    if (a < parts[0].a * 0.0006) return false;
    const [x, y] = mid(p[0]);
    const dx = Math.abs(((x - mx + 540) % 360) - 180);
    return dx + Math.abs(y - my) < span * 0.9 + 2 || a > parts[0].a * 0.25;
  });
  const k = Math.cos((my * Math.PI) / 180);
  const pts = keep.map(({ p }) => p.slice(0, 1).map((r) => r.map(([x, y]) => [((((x - mx) % 360) + 540) % 360) - 180, y - my]).map(([x, y]) => [x * k, -y])));
  const all = pts.flat(2);
  const x0 = Math.min(...all.map((q) => q[0]));
  const x1 = Math.max(...all.map((q) => q[0]));
  const y0 = Math.min(...all.map((q) => q[1]));
  const y1 = Math.max(...all.map((q) => q[1]));
  const f = size / Math.max(x1 - x0, y1 - y0, 1e-6);
  const ox = (size - (x1 - x0) * f) / 2;
  const oy = (size - (y1 - y0) * f) / 2;
  let d = '';
  for (const poly of pts)
    for (const ring of poly) {
      let last = '';
      ring.forEach(([x, y], i) => {
        const s = `${((x - x0) * f + ox).toFixed(1)} ${((y - y0) * f + oy).toFixed(1)}`;
        if (s !== last) d += (i ? 'L' : 'M') + s;
        last = s;
      });
      d += 'Z';
    }
  return d;
}

/** Cities fair to ask for: no boroughs or suburbs of a bigger one, and only the `per` largest of each country. */
export function askable<C extends { name: string; lat: number; lon: number; population: number; country_iso2: string }>(cities: C[], per: number, apartKm = 35): C[] {
  const kept = new Map<string, C[]>();
  for (const c of [...cities].sort((a, b) => b.population - a.population || a.name.localeCompare(b.name))) {
    if (NOT_A_CITY.has(c.name)) continue;
    const mine = kept.get(c.country_iso2) ?? [];
    if (mine.length >= per || mine.some((k) => haversineKm(k.lat, k.lon, c.lat, c.lon) < apartKm)) continue;
    kept.set(c.country_iso2, [...mine, c]);
  }
  return [...kept.values()].flat();
}
/** Parts of cities that the source counts as larger than the city itself. */
const NOT_A_CITY = new Set(['Al Mawşil al Jadīdah', 'New Territories', 'Puxi', "Bao'an", 'Rasapūdipalem', 'Nowrangapur', 'Aihara', 'Honchō', 'Budta', 'Malingao', 'Wuzhong', 'Nanhai']);
