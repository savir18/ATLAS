import { describe, expect, it } from 'vitest';
import { enlarge, globeZoom, scaleText } from './style';

describe('scaleText', () => {
  it('scales plain sizes', () => expect(scaleText(12, 1.5)).toBe(18));
  it('scales outputs and leaves zooms alone', () => {
    expect(scaleText(['interpolate', ['linear'], ['zoom'], 2, 10, 6, 14], 2)).toEqual(['interpolate', ['linear'], ['zoom'], 2, 20, 6, 28]);
    expect(scaleText(['step', ['zoom'], 10, 5, 12], 2)).toEqual(['step', ['zoom'], 20, 5, 24]);
  });
  it('scales every result of a case and a match, not the conditions', () => {
    expect(scaleText(['case', ['>', ['get', 'n'], 3], 10, 8], 2)).toEqual(['case', ['>', ['get', 'n'], 3], 20, 16]);
    expect(scaleText(['match', ['get', 'n'], 3, 10, 4, 11, 8], 2)).toEqual(['match', ['get', 'n'], 3, 20, 4, 22, 16]);
  });
  it('reaches nested values', () => {
    expect(scaleText(['interpolate', ['linear'], ['zoom'], 2, ['case', ['has', 'x'], 10, 6], 6, 14], 2)).toEqual(['interpolate', ['linear'], ['zoom'], 2, ['case', ['has', 'x'], 20, 12], 6, 28]);
  });
});

describe('enlarge', () => {
  it('scales names, dots and lines but nothing else', () => {
    const c = enlarge({ id: 'a', type: 'circle', source: 's', paint: { 'circle-radius': 5, 'circle-opacity': 0.5 } }, 2);
    expect(c.paint).toEqual({ 'circle-radius': 10, 'circle-opacity': 0.5 });
    expect(enlarge({ id: 'b', type: 'symbol', source: 's', layout: { 'text-field': 'x' } }, 2).layout).toEqual({ 'text-field': 'x', 'text-size': 32 });
    const f = { id: 'f', type: 'fill', source: 's' } as const;
    expect(enlarge(f, 2)).toEqual(f);
  });
});

describe('globeZoom', () => {
  it('makes the globe 84% of the shorter side', () => {
    const z = globeZoom(1400, 880);
    expect((512 * 2 ** z) / Math.PI).toBeCloseTo(880 * 0.84);
  });
  it('allows for latitude and never zooms out to nothing', () => {
    expect(globeZoom(1400, 880, 35)).toBeLessThan(globeZoom(1400, 880));
    expect(globeZoom(100, 100)).toBe(0.5);
  });
});
