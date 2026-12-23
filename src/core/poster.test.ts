import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { naturalEarth, POSTER_SIZE, renderPoster, type PosterInput } from './poster';

const colors = { bg: '#fff', water: '#abc', land: '#eee', border: '#999', visited: '#0a0', partial: '#8c8', wishlist: '#fa0', text: '#111', muted: '#555', accent: '#06c' };
const sq = (x: number, y: number, s: number) => ({ type: 'Polygon' as const, coordinates: [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]] });
const base: PosterInput = { format: 'landscape', title: 'My <travels> & more', subtitle: 'since "2010"', stats: [{ value: '22', label: 'countries' }], colors, countries: [{ geometry: sq(70, 10, 15), status: 'visited' }, { geometry: sq(0, 40, 10), status: 'none' }], regions: [], routes: [[[77, 12], [139, 35]]], pins: [{ lon: 77, lat: 12, visited: true }], bbox: null };

describe('renderPoster', () => {
  it('escapes text, stays offline, and never writes NaN', () => {
    for (const format of ['landscape', 'portrait', 'square'] as const)
      for (const bbox of [null, [68, 6, 98, 36] as [number, number, number, number], [10, 10, 10, 10] as [number, number, number, number]]) {
        const s = renderPoster({ ...base, format, bbox });
        expect(s).toContain('My &lt;travels&gt; &amp; more');
        expect(s).not.toMatch(/NaN|Infinity|undefined/);
        expect(s.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:/);
        expect(s).toContain(`viewBox="0 0 ${POSTER_SIZE[format].join(' ')}"`);
      }
  });
  it('leaves out shapes outside a country view', () => {
    const s = renderPoster({ ...base, bbox: [68, 6, 98, 36] });
    expect(s).toContain('fill="#0a0"');
    expect(s).not.toContain('fill="#eee"');
  });
  it('projects symmetrically', () => {
    expect(naturalEarth(0, 0)).toEqual([0, 0]);
    const [x, y] = naturalEarth(100, 50);
    expect(naturalEarth(-100, -50)).toEqual([-x, -y]);
    expect(naturalEarth(180, 0)[0]).toBeGreaterThan(naturalEarth(180, 60)[0]);
  });
  it('draws the real world map at a sensible size and speed', () => {
    let g;
    try {
      g = JSON.parse(readFileSync('assets/data/admin0.geojson', 'utf8'));
    } catch {
      return; // reference data not built here
    }
    const t0 = performance.now();
    const s = renderPoster({ ...base, countries: g.features.map((f: { geometry: PosterInput['countries'][0]['geometry'] }) => ({ geometry: f.geometry, status: 'none' as const })) });
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(s.length).toBeGreaterThan(100_000);
    expect(s.length).toBeLessThan(3_000_000);
  });
});
