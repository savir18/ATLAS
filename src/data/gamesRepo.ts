/** Questions for the games, taken from the reference data, and the results of finished ones. */
import type { Position } from 'geojson';
import { climateAt } from '../core/climate';
import { parseFactsRow } from '../core/facts';
import {
  askable, capitalOf, choices, clues, outline, seeded, shuffle, spread, tellsItself, ROUNDS,
  type Area, type Clue, type ClueSource, type GameId, type Level, type Rng,
} from '../core/games';
import { nowIso, uuidv7 } from '../core/ids';
import { assetBase, bridge } from './bridge';
import { climateGrid } from './climateRepo';
import { emitChange } from './events';
import type { RefData } from './repo';

export interface GameResultRow {
  id: string;
  game: GameId;
  area: Area;
  level: Level;
  daily: string | null;
  score: number;
  max: number;
  scores: string;
  seconds: number;
  played_at: string;
}
export const loadResults = (): Promise<GameResultRow[]> => bridge.select<GameResultRow>('SELECT * FROM game_results ORDER BY played_at DESC');

/** A daily game counts once: the first finished try of the day. */
export async function saveResult(r: Omit<GameResultRow, 'id' | 'played_at' | 'scores'> & { scores: number[] }): Promise<void> {
  await bridge.execute(
    'INSERT OR IGNORE INTO game_results(id, game, area, level, daily, score, max, scores, seconds, played_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)',
    [uuidv7(), r.game, r.area, r.level, r.daily, r.score, r.max, JSON.stringify(r.scores), Math.round(r.seconds), nowIso()],
  );
  emitChange(['games']);
}
export async function clearResults(): Promise<void> {
  await bridge.execute('DELETE FROM game_results');
  emitChange(['games']);
}

// ---------- photos ----------
export interface GamePhoto {
  id: string;
  name: string;
  iso2: string;
  lat: number;
  lon: number;
  w: number;
  h: number;
  author: string;
  licence: string;
  licence_url: string;
  page: string;
}
let photoList: Promise<GamePhoto[]> | null = null;
/** Empty when this build has no photo pack. */
export function photos(): Promise<GamePhoto[]> {
  photoList ??= fetch(`${assetBase()}/photos/photos.json`)
    .then((r) => (r.ok ? (r.json() as Promise<GamePhoto[]>) : []))
    .catch(() => []);
  return photoList;
}
export const photoUrl = (p: GamePhoto, width: 480 | 1920 | 3840) => `${assetBase()}/photos/${p.id}-${width}.webp`;

// ---------- rounds ----------
export interface PointRound {
  kind: 'point';
  name: string;
  detail: string;
  lat: number;
  lon: number;
  photo?: GamePhoto;
}
export interface AreaRound {
  kind: 'area';
  level: 'country' | 'region';
  code: string;
  name: string;
  lat: number;
  lon: number;
  clues?: Clue[];
}
export interface ChoiceRound {
  kind: 'choice';
  flag?: string;
  shape?: string;
  /** The country whose capital is asked for. */
  of?: string;
  options: { code: string; label: string }[];
  answer: string;
}
export interface NamesRound {
  kind: 'names';
  level: 'country' | 'region';
  items: { code: string; name: string }[];
}
export type Round = PointRound | AreaRound | ChoiceRound | NamesRound;

let sources: Promise<ClueSource[]> | null = null;
/** Independent countries (UN members and observers) with their facts. */
function countries(ref: RefData): Promise<ClueSource[]> {
  return (sources ??= (async () => {
    const facts = new Map((await bridge.select('SELECT * FROM ref.country_facts')).map((r) => [String(r.iso2), parseFactsRow(r)]));
    return ref.countries
      .filter((c) => c.un_member || c.un_observer)
      .map((c) => {
        const f = facts.get(c.iso2);
        return {
          iso2: c.iso2, name: c.name, continent: c.continent, subregion: c.subregion ?? null, population: c.population ?? null, area_km2: c.area_km2, capital: capitalOf(c.iso2, f?.capital ?? null),
          currency: f?.currency_name ?? null, languages: f?.languages ?? [], neighbors: f?.neighbors ?? [], landlocked: f?.landlocked ?? false, driving: f?.driving_side ?? null, climate: null,
        };
      });
  })());
}

/** Bigger and more populous countries first; the hard level has all of them. */
function byLevel(list: ClueSource[], level: Level): ClueSource[] {
  if (level === 'hard') return list;
  const known = (c: ClueSource) => (c.population ?? 0) + (c.area_km2 ?? 0) * 25;
  const out = list.filter((c) => known(c) >= (level === 'easy' ? 25e6 : 5e6));
  // Small continents would run dry.
  return out.length >= 10 ? out : [...list].sort((a, b) => known(b) - known(a)).slice(0, Math.max(10, out.length));
}
const inArea = (area: Area) => (c: { continent: string | null }) => area === 'world' || c.continent === area;

async function outlines(kind: 'admin0' | 'admin1'): Promise<Map<string, Position[][][]>> {
  const g = (await (await fetch(`${assetBase()}/data/${kind}.geojson`)).json()) as { features: { properties: { iso2: string; code?: string }; geometry: { type: string; coordinates: Position[][][] | Position[][] } }[] };
  const m = new Map<string, Position[][][]>();
  for (const f of g.features) {
    const k = kind === 'admin0' ? f.properties.iso2 : f.properties.code!;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates as Position[][]] : (f.geometry.coordinates as Position[][][]);
    m.set(k, [...(m.get(k) ?? []), ...polys]);
  }
  return m;
}

/** The everyday weather in a country's largest city, as a clue. */
async function climateClue(iso2: string): Promise<ClueSource['climate']> {
  const [c] = await bridge.select<{ lat: number; lon: number; elevation: number | null }>('SELECT lat, lon, elevation FROM ref.cities WHERE country_iso2 = ?1 ORDER BY population DESC LIMIT 1', [iso2]);
  const g = c && (await climateGrid());
  const m = g ? climateAt(g, c.lat, c.lon, c.elevation) : null;
  return m && { warm: Math.max(...m.hi), cold: Math.min(...m.hi), rain: m.rain.reduce((a, b) => a + b, 0) };
}

export async function buildRounds(game: GameId, area: Area, level: Level, seed: string, ref: RefData): Promise<Round[]> {
  const rng: Rng = seeded(`${game}:${area}:${level}:${seed}`);
  const n = ROUNDS[game];
  const all = await countries(ref);
  const nameOf = new Map(ref.countries.map((c) => [c.iso2, c.name]));
  const continentOf = new Map(ref.countries.map((c) => [c.iso2, c.continent]));
  const states = ref.admin1.filter((r) => r.iso2 === 'IN');

  if (game === 'photo') {
    const list = (await photos()).filter((p) => area === 'world' || (area === 'IN' ? p.iso2 === 'IN' : continentOf.get(p.iso2) === area));
    return spread(list, n, (p) => p.iso2, rng).map((p) => ({ kind: 'point', name: p.name, detail: nameOf.get(p.iso2) ?? '', lat: p.lat, lon: p.lon, photo: p }));
  }
  if (game === 'pin') {
    const least = area === 'IN' ? { easy: 1.2e6, medium: 4e5, hard: 1e5 }[level] : { easy: 2e6, medium: 6e5, hard: 1.5e5 }[level];
    const rows = await bridge.select<{ name: string; lat: number; lon: number; population: number; country_iso2: string; admin1_code: string | null }>(
      `SELECT name, lat, lon, population, country_iso2, admin1_code FROM ref.cities WHERE population >= ?1 ${area === 'IN' ? "AND country_iso2 = 'IN'" : ''} ORDER BY geonameid`,
      [area === 'Oceania' ? least / 20 : least],
    );
    const pool = askable(rows, area === 'IN' ? 60 : { easy: 4, medium: 12, hard: 60 }[level]).filter((r) => area === 'IN' || inArea(area)({ continent: continentOf.get(r.country_iso2) ?? null }));
    const region = new Map(states.map((r) => [r.code, r.name]));
    return spread(pool, n, (r) => (area === 'IN' ? (r.admin1_code ?? '') : r.country_iso2), rng).map((r) => ({
      kind: 'point', name: r.name, detail: area === 'IN' ? (region.get(r.admin1_code ?? '') ?? '') : (nameOf.get(r.country_iso2) ?? ''), lat: r.lat, lon: r.lon,
    }));
  }
  if (area === 'IN') {
    const list = states.map((r) => ({ code: r.code, name: r.name, lat: r.lat ?? 22, lon: r.lon ?? 79, big: r.area_km2 ?? 0 }));
    if (game === 'nameall') return [{ kind: 'names', level: 'region', items: list }];
    const pool = level === 'hard' ? list : list.filter((r) => r.big > (level === 'easy' ? 50000 : 3000));
    const picks = shuffle(pool, rng).slice(0, n);
    if (game === 'find') return picks.map((r) => ({ kind: 'area', level: 'region', ...r }));
    const shapes = await outlines('admin1');
    return picks.map((r) => ({
      kind: 'choice', shape: outline(shapes.get(r.code) ?? [], 400), answer: r.code,
      options: shuffle([r, ...shuffle(pool.filter((x) => x.code !== r.code), rng).slice(0, 3)], rng).map((x) => ({ code: x.code, label: x.name })),
    }));
  }

  const here = all.filter(inArea(area));
  if (game === 'nameall') return [{ kind: 'names', level: 'country', items: here.map((c) => ({ code: c.iso2, name: c.name })) }];
  const pool = byLevel(here, level);
  const at = new Map(ref.countries.map((c) => [c.iso2, c]));
  const group = (c: ClueSource) => (area === 'world' ? (c.continent ?? '') : c.iso2);

  if (game === 'find') return spread(pool, n, group, rng).map((c) => ({ kind: 'area', level: 'country', code: c.iso2, name: c.name, lat: at.get(c.iso2)?.lat ?? 0, lon: at.get(c.iso2)?.lon ?? 0 }));
  if (game === 'mystery')
    return Promise.all(
      spread(pool, n, group, rng).map(async (c) => ({
        kind: 'area' as const, level: 'country' as const, code: c.iso2, name: c.name, lat: at.get(c.iso2)?.lat ?? 0, lon: at.get(c.iso2)?.lon ?? 0,
        clues: clues({ ...c, climate: await climateClue(c.iso2) }, (i) => nameOf.get(i)),
      })),
    );
  if (game === 'capitals') {
    const ok = pool.filter((c) => c.capital && !tellsItself(c.name, c.capital));
    return spread(ok, n, group, rng).map((c) => ({ kind: 'choice', of: c.name, answer: c.iso2, options: choices(c, ok, rng).map((x) => ({ code: x.iso2, label: x.capital! })) }));
  }
  if (game === 'flags') return spread(pool, n, group, rng).map((c) => ({ kind: 'choice', flag: c.iso2.toLowerCase(), answer: c.iso2, options: choices(c, pool, rng).map((x) => ({ code: x.iso2, label: x.name })) }));
  const shapes = await outlines('admin0');
  // Dots on the map make poor outlines.
  const drawable = pool.filter((c) => (c.area_km2 ?? 0) > 1500);
  return spread(drawable, n, group, rng).map((c) => ({ kind: 'choice', shape: outline(shapes.get(c.iso2) ?? [], 400), answer: c.iso2, options: choices(c, drawable, rng).map((x) => ({ code: x.iso2, label: x.name })) }));
}
