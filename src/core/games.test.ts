import { describe, expect, it } from 'vitest';
import { askable, AREAS, areasFor, capitalOf, choices, clues, distanceScore, findScore, GAMES, grade, matchName, mysteryScore, nameIndex, outline, seeded, shareText, shuffle, spread, streak, tellsItself, type ClueSource } from './games';

const c = (iso2: string, name: string, continent = 'Asia', subregion = 'Southern Asia') => ({ iso2, name, continent, subregion });
describe('askable', () => {
  const c = (name: string, lat: number, lon: number, population: number, country_iso2 = 'US') => ({ name, lat, lon, population, country_iso2 });
  const list = [c('Brooklyn', 40.65, -73.95, 2.7e6), c('New York City', 40.71, -74.01, 8.8e6), c('Los Angeles', 34.05, -118.24, 3.9e6), c('Chicago', 41.85, -87.65, 2.7e6), c('Paris', 48.85, 2.35, 2.1e6, 'FR'), c('New Territories', 22.4, 114.1, 3.9e6, 'HK')];
  it('leaves out boroughs and areas that are no city', () => expect(askable(list, 9).map((x) => x.name)).toEqual(['New York City', 'Los Angeles', 'Chicago', 'Paris']));
  it('keeps the largest few of each country', () => expect(askable(list, 1).map((x) => x.name)).toEqual(['New York City', 'Paris']));
});

describe('chance', () => {
  it('repeats for the same seed and differs for another', () => {
    const run = (s: string) => shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], seeded(s)).join('');
    expect(run('2026-12-24')).toBe(run('2026-12-24'));
    expect(run('2026-12-24')).not.toBe(run('2026-12-25'));
  });
  it('is even enough', () => {
    const r = seeded('x');
    const n = Array.from({ length: 4 }, () => 0);
    for (let i = 0; i < 40000; i++) n[Math.floor(r() * 4)]++;
    for (const k of n) expect(Math.abs(k - 10000)).toBeLessThan(400);
  });
  it('spreads picks over groups and never repeats', () => {
    const list = [...Array(20)].map((_, i) => ({ i, g: i < 17 ? 'big' : `g${i}` }));
    const p = spread(list, 5, (x) => x.g, seeded('a'));
    expect(new Set(p.map((x) => x.g)).size).toBe(4);
    expect(new Set(p.map((x) => x.i)).size).toBe(5);
    expect(spread(list, 99, (x) => x.g, seeded('a'))).toHaveLength(20);
  });
});
describe('scores', () => {
  it('gives full marks close by and falls with distance', () => {
    expect(distanceScore(10, 'world')).toBe(5000);
    expect(distanceScore(1000, 'world')).toBeGreaterThan(2500);
    expect(distanceScore(15000, 'world')).toBeLessThan(5);
    expect(distanceScore(500, 'IN')).toBeLessThan(distanceScore(500, 'world'));
    expect(distanceScore(NaN, 'world')).toBe(0);
    for (const a of AREAS) for (let k = 0; k < 5000; k += 100) expect(distanceScore(k + 100, a)).toBeLessThanOrEqual(distanceScore(k, a));
  });
  it('find and mystery reward fewer tries and clues', () => {
    expect([findScore(0, true), findScore(1, true), findScore(2, true), findScore(2, false)]).toEqual([5000, 3000, 1500, 0]);
    expect(mysteryScore(1, 0, true)).toBe(5000);
    expect(mysteryScore(7, 3, true)).toBe(500);
    expect(mysteryScore(1, 0, false)).toBe(0);
  });
  it('shares without giving answers away', () => {
    expect(shareText('Atlas daily', [5000, 3500, 1200, 0], 20000)).toBe('Atlas daily\n9700 / 20000\n🟩🟨🟧⬛');
    expect(grade(0, 0)).toBe('miss');
  });
  it('counts days in a row, with today still open', () => {
    expect(streak(['2026-12-22', '2026-12-23'], '2026-12-24')).toBe(2);
    expect(streak(['2026-12-22', '2026-12-23', '2026-12-24'], '2026-12-24')).toBe(3);
    expect(streak(['2026-12-21'], '2026-12-24')).toBe(0);
    expect(streak(['2026-02-28', '2026-03-01'], '2026-03-01')).toBe(2);
  });
});
describe('questions', () => {
  const pool = [c('IN', 'India'), c('PK', 'Pakistan'), c('NP', 'Nepal'), c('BD', 'Bangladesh'), c('JP', 'Japan', 'Asia', 'Eastern Asia'), c('FR', 'France', 'Europe', 'Western Europe')];
  it('offers four different options with the answer among them, mostly neighbours', () => {
    for (let i = 0; i < 50; i++) {
      const o = choices(pool[0], pool, seeded(`s${i}`));
      expect(new Set(o.map((x) => x.iso2)).size).toBe(4);
      expect(o).toContain(pool[0]);
      expect(o.filter((x) => x.subregion === 'Southern Asia').length).toBeGreaterThanOrEqual(3);
    }
  });
  it('copes with a tiny pool', () => expect(choices(pool[0], pool.slice(0, 2), seeded('a'))).toHaveLength(2));
  it('knows current capitals and skips giveaways', () => {
    expect(capitalOf('KZ', 'Nur-Sultan')).toBe('Astana');
    expect(capitalOf('IL', 'Jerusalem')).toBeNull();
    expect(capitalOf('FR', 'Paris')).toBe('Paris');
    expect(tellsItself('Mexico', 'Mexico City')).toBe(true);
    expect(tellsItself('Tunisia', 'Tunis')).toBe(true);
    expect(tellsItself('India', 'New Delhi')).toBe(false);
  });
  it('clues never contain the name', () => {
    const x: ClueSource = { ...c('IS', 'Iceland', 'Europe', 'Northern Europe'), population: 380000, area_km2: 103000, capital: 'Reykjavík', currency: 'Icelandic Króna', languages: ['Icelandic'], neighbors: [], landlocked: false, driving: 'right', climate: { warm: 14, cold: 2, rain: 900 } };
    expect(JSON.stringify(clues(x, () => undefined))).not.toMatch(/icel/i);
    expect(clues(x, () => undefined).map((k) => k.kind)).toEqual(['climate', 'size', 'coast', 'region', 'capital']);
  });
  it('every game has areas', () => {
    for (const g of GAMES) expect(areasFor(g)).toContain('world');
    expect(areasFor('flags')).not.toContain('IN');
  });
});
describe('name them all', () => {
  const idx = nameIndex([{ code: 'NE', name: 'Niger' }, { code: 'NG', name: 'Nigeria' }, { code: 'US', name: 'United States' }, { code: 'CI', name: "Ivory Coast" }, { code: 'ST', name: 'São Tomé and Príncipe' }]);
  it('accepts everyday names and any accents', () => {
    expect(matchName(' usa ', idx, new Set())).toBe('US');
    expect(matchName("Côte d'Ivoire", idx, new Set(), true)).toBe('CI');
    expect(matchName('sao tome and principe', idx, new Set())).toBe('ST');
  });
  it('waits while a longer name is possible, until Enter', () => {
    expect(matchName('niger', idx, new Set())).toBeNull();
    expect(matchName('niger', idx, new Set(), true)).toBe('NE');
    expect(matchName('niger', idx, new Set(['NG']))).toBe('NE');
    expect(matchName('nigeria', idx, new Set())).toBe('NG');
    expect(matchName('nigeria', idx, new Set(['NG']))).toBeNull();
  });
});
describe('outline', () => {
  const sq = (x: number, y: number, s: number) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
  it('fits the box and drops far specks', () => {
    const d = outline([sq(10, 10, 5), sq(80, 0, 0.1)], 100);
    const n = d.match(/-?[\d.]+/g)!.map(Number);
    expect(Math.min(...n)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...n)).toBeLessThanOrEqual(100);
    expect(d.match(/M/g)).toHaveLength(1);
  });
  it('joins a country across the date line', () => {
    const d = outline([sq(170, -20, 9.9), sq(-179.9, -20, 9)], 100);
    expect(d.match(/M/g)).toHaveLength(2);
  });
  it('is empty without polygons', () => expect(outline([], 100)).toBe(''));
});
