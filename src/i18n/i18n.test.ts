import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f: string) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(svelte|ts)$/.test(p) && !p.endsWith('.test.ts') ? [p] : [];
  });
}

describe('i18n', () => {
  const dict = en as Record<string, string>;
  const src = files(join(__dirname, '..'));
  it('every literal key used in the UI exists in en.json', () => {
    const missing = new Set<string>();
    for (const f of src) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) if (!(m[1] in dict)) missing.add(`${m[1]} (${f})`);
      for (const m of text.matchAll(/\btn\(\s*'([a-zA-Z0-9_.]+)'/g)) {
        for (const s of ['one', 'other']) if (!(`${m[1]}.${s}` in dict)) missing.add(`${m[1]}.${s}`);
      }
      for (const m of text.matchAll(/label: '([a-z.]+)'/g)) if (!(m[1] in dict)) missing.add(m[1]);
    }
    expect([...missing]).toEqual([]);
  });
  it('dynamic key families are complete', () => {
    for (const p of ['day', 'month', 'year', 'unknown']) expect(dict[`precision.${p}`]).toBeTruthy();
    for (const s of ['none', 'visited', 'partial', 'wishlist', 'planned']) expect(dict[`status.${s}`]).toBeTruthy();
    for (const ty of ['country', 'region', 'district', 'town', 'trek', 'peak', 'custom']) expect(dict[`type.${ty}`]).toBeTruthy();
    for (const s of ['map', 'places', 'trips', 'treks', 'peaks', 'timeline', 'countries', 'stats', 'achievements', 'trash', 'settings', 'about']) expect(dict[`nav.${s}`]).toBeTruthy();
    for (const k of ['all', 'unlocked', 'locked']) expect(dict[`badges.tab.${k}`]).toBeTruthy();
    for (const m of ['explore', 'status', 'scratch', 'heatmap']) expect(dict[`mode.${m}`]).toBeTruthy();
    for (const m of ['flight', 'train', 'road', 'bus', 'ferry', 'trek', 'other']) expect(dict[`legMode.${m}`]).toBeTruthy();
    for (const m of ['idea', 'planned', 'ongoing', 'completed']) expect(dict[`tripStatus.${m}`]).toBeTruthy();
    for (const m of ['camp', 'pass', 'summit', 'village', 'other']) expect(dict[`stopType.${m}`]).toBeTruthy();
    for (const m of ['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast']) expect(dict[`theme.${m}`]).toBeTruthy();
  });
});
