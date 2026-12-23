import { describe, expect, it } from 'vitest';

import { nearestIn, type Candidate as Shore } from './locate';
describe('nearestIn', () => {
  const box = (code: string, x: number): Shore => ({ fid: x, level: 'admin1', code, iso2: 'XX', geometry: { type: 'Polygon', coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] } });
  it('picks the closest shore within the limit, and nothing out at sea', () => {
    const a = box('A', 0);
    const b = box('B', 1.1);
    expect(nearestIn(1.03, 0.5, [a, b], 12)?.code).toBe('A');
    expect(nearestIn(1.08, 0.5, [a, b], 12)?.code).toBe('B');
    expect(nearestIn(3, 0.5, [a, b], 12)).toBeNull();
  });
});
