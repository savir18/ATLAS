import { labelColors } from '../map/style';
import { describe, expect, it } from 'vitest';
import { contrast, minSeparation, readableOn, VISION_TYPES } from '../core/color';
import { isDarkTheme, resolveTheme, THEME_NAMES, THEMES } from './index';

describe('themes', () => {
  for (const [name, th] of Object.entries(THEMES)) {
    it(`${name}: text tokens meet WCAG AA contrast`, () => {
      for (const surface of [th.ui.bg, th.ui.panel, th.ui.panelAlt]) {
        expect(contrast(th.ui.text, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(th.ui.muted, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(th.ui.accent, surface)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(th.ui.danger, surface)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast(th.ui.accentText, th.ui.accent)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(th.map.label, th.map.labelHalo)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: wishlist, partial and visited stay distinguishable`, () => {
      const cols = [th.map.wishlist, th.map.partial, th.map.visited];
      expect(minSeparation(cols, 'normal')).toBeGreaterThan(15);
      // Colour-blind viewers: at least clearly separable under every common deficiency.
      for (const v of VISION_TYPES) expect(minSeparation(cols, v)).toBeGreaterThan(8);
    });
    it(`${name}: defines every token`, () => {
      expect(Object.keys(th.map).sort()).toEqual(Object.keys(THEMES.light.map).sort());
      expect(Object.keys(th.ui).sort()).toEqual(Object.keys(THEMES.light.ui).sort());
    });
  }
  it('the colour-blind-safe palette separates well under every vision type', () => {
    const th = resolveTheme('light', true);
    for (const v of VISION_TYPES) expect(minSeparation([th.map.wishlist, th.map.partial, th.map.visited], v)).toBeGreaterThan(20);
  });
  it('status chips are readable in every theme, with and without the colour-blind option', () => {
    for (const n of THEME_NAMES)
      for (const cb of [false, true]) {
        const th = resolveTheme(n, cb);
        for (const k of ['visited', 'partial', 'wishlist', 'planned'] as const) expect(contrast(readableOn(th.map[k]), th.map[k]), `${n} ${k}`).toBeGreaterThanOrEqual(4.5);
      }
  });
  it('the colour-blind option keeps a dark theme dark', () => {
    expect(isDarkTheme(resolveTheme('dark', true))).toBe(true);
    expect(isDarkTheme(resolveTheme('light', true))).toBe(false);
  });
  it('map names stand out from their outline in every theme', () => {
    for (const n of THEME_NAMES) {
      const c = labelColors(resolveTheme(n));
      expect(contrast(c.place, c.halo), `${n} towns`).toBeGreaterThanOrEqual(7);
      expect(contrast(c.minor, c.halo), `${n} regions`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c.water, c.waterHalo), `${n} seas`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
