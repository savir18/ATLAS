import { expect, it } from 'vitest';
import { decodeShape, encodeShape } from './shape';

const square = [[[77.1234, 28.5], [77.2, 28.5], [77.2, 28.6001], [77.1234, 28.5]], [[77.15, 28.52], [77.16, 28.52], [77.16, 28.53], [77.15, 28.52]]];
it('round-trips polygons with holes, negative numbers and the date line', () => {
  const g = { type: 'MultiPolygon' as const, coordinates: [square, [[[-179.9999, -16.5], [180, -16.5], [179.5, -17.25], [-179.9999, -16.5]]]] };
  expect(decodeShape(encodeShape(g))).toEqual(g);
});
it('is much shorter than GeoJSON', () => {
  const ring = Array.from({ length: 400 }, (_, i) => [Math.round((77 + Math.cos(i / 63.66) * 0.3) * 1e4) / 1e4, Math.round((28 + Math.sin(i / 63.66) * 0.3) * 1e4) / 1e4]);
  const g = { type: 'MultiPolygon' as const, coordinates: [[ring]] };
  expect(encodeShape(g).length).toBeLessThan(JSON.stringify(g).length / 3);
});
