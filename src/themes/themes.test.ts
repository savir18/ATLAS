import { describe, expect, it } from 'vitest';
import { contrast, minSeparation, VISION_TYPES } from '../core/color';
import { resolveTheme, THEMES } from './index';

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
});
