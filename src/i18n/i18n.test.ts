import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import { GOAL_METRICS } from '../core/insights';
import { POSTER_SIZE } from '../core/poster';
import { EXPENSE_CATEGORIES, PACK_TEMPLATES, packingItems } from '../core/tripTools';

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
  it('no hard-coded UI text in component markup', () => {
    // Short symbols and brand terms that are the same in every language.
    const ALLOW = new Set(['3D', 'Esc', 'Ctrl K', 'Atlas', '×', '—', '…', '★', '↑', '↓', '←', '✓', '#']);
    const found: string[] = [];
    for (const f of src.filter((x) => x.endsWith('.svelte'))) {
      let m = readFileSync(f, 'utf8').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '');
      // Drop {expressions} (balanced enough for our templates) and attribute values.
      for (let i = 0; i < 4; i++) m = m.replace(/\{[^{}]*\}/g, '');
      m = m.replace(/"[^"]*"/g, '""');
      for (const t of m.matchAll(/>([^<>]+)</g)) {
        const text = t[1].trim();
        if (!text || ALLOW.has(text) || !/[A-Za-z]{2,}/.test(text)) continue;
        found.push(`${f.split('/src/')[1]}: "${text}"`);
      }
    }
    expect(found).toEqual([]);
  });
  it('dynamic key families for planning, insights and studio are complete', () => {
    for (const k of PACK_TEMPLATES) {
      expect(dict[`pack.tpl.${k}`]).toBeTruthy();
      for (const x of packingItems(k, 5)) {
        expect(dict[`pack.item.${x.key}`], x.key).toBeTruthy();
        expect(dict[`pack.cat.${x.category}`], x.category).toBeTruthy();
      }
    }
    for (const c of EXPENSE_CATEGORIES) expect(dict[`expense.${c}`]).toBeTruthy();
    for (const g of GOAL_METRICS) expect(dict[`goal.${g}`]).toBeTruthy();
    for (const f of Object.keys(POSTER_SIZE)) expect(dict[`poster.format.${f}`]).toBeTruthy();
    for (const k of ['regions', 'routes', 'pins', 'wishlist', 'stats']) expect(dict[`poster.show.${k}`]).toBeTruthy();
    for (const k of ['appearance', 'home', 'terrain', 'export', 'import', 'backup']) expect(dict[`settings.jump.${k}`]).toBeTruthy();
    for (const k of ['photos', 'takeout']) expect(dict[`${k}.choose`]).toBeTruthy();
  });
  it('dynamic key families are complete', () => {
    for (const p of ['day', 'month', 'year', 'unknown']) expect(dict[`precision.${p}`]).toBeTruthy();
    for (const s of ['none', 'visited', 'partial', 'wishlist', 'planned']) expect(dict[`status.${s}`]).toBeTruthy();
    for (const ty of ['country', 'region', 'district', 'town', 'trek', 'peak', 'custom']) expect(dict[`type.${ty}`]).toBeTruthy();
    for (const s of ['map', 'places', 'trips', 'treks', 'peaks', 'timeline', 'countries', 'stats', 'achievements', 'insights', 'studio', 'trash', 'settings', 'about']) expect(dict[`nav.${s}`]).toBeTruthy();
    for (const k of ['all', 'unlocked', 'locked']) expect(dict[`badges.tab.${k}`]).toBeTruthy();
    for (const m of ['explore', 'status', 'scratch', 'heatmap']) expect(dict[`mode.${m}`]).toBeTruthy();
    for (const m of ['flight', 'train', 'road', 'bus', 'ferry', 'trek', 'other']) expect(dict[`legMode.${m}`]).toBeTruthy();
    for (const m of ['idea', 'planned', 'ongoing', 'completed']) expect(dict[`tripStatus.${m}`]).toBeTruthy();
    for (const m of ['camp', 'pass', 'summit', 'village', 'other']) expect(dict[`stopType.${m}`]).toBeTruthy();
    for (const m of ['system', 'light', 'dark', 'vintage', 'minimal', 'high-contrast']) expect(dict[`theme.${m}`]).toBeTruthy();
  });
});
