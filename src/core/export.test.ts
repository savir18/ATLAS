import { describe, expect, it } from 'vitest';
import { csvCell, placesCsv, placesGeoJson, visitsCsv } from './export';
import { place, visit } from './testkit';

describe('exports', () => {
  it('escapes CSV cells', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell(null)).toBe('');
  });
  it('writes places and visits without deleted rows', () => {
    const p = place({ name: 'Kochi, Kerala', lat: 9.93, lon: 76.26 });
    const gone = place({ deleted_at: 'x' });
    const csv = placesCsv([p, gone], new Map([[p.id, 'visited']]));
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(2);
    expect(csv).toContain('"Kochi, Kerala"');
    const v = visitsCsv([visit({ place_id: p.id, start_date: '2020', date_precision: 'year', companions: ['A', 'B'] }), visit({ place_id: gone.id })], [p, gone]);
    expect(v).toContain('A; B');
    expect(v.split('\r\n').filter(Boolean)).toHaveLength(2);
  });
  it('writes valid GeoJSON points', () => {
    const p = place({ name: 'X', lat: 1, lon: 2 });
    const gj = JSON.parse(placesGeoJson([p, place({})], new Map(), new Map([[p.id, 3]])));
    expect(gj.features).toHaveLength(1);
    expect(gj.features[0].geometry.coordinates).toEqual([2, 1]);
    expect(gj.features[0].properties.visits).toBe(3);
  });
});
