import { describe, expect, it } from 'vitest';
import { baggedSet, nextUp, parseUserList, peakStats, progress, sortPeaks, type AscentRow, type PeakRow } from './peaks';

const P = (id: string, name: string, lat: number, lon: number, e: number, position = 0): PeakRow => ({ id, name, lat, lon, elevation_m: e, country_iso2: 'NP', position });
const A = (peak_id: string, deleted = false): AscentRow => ({ id: peak_id + 'a', peak_id, date: '2024-05-01', date_precision: 'day', trek_id: null, detected_from_gpx: 0, notes: null, deleted_at: deleted ? 'x' : null });
const seven = [P('e', 'Everest', 27.99, 86.93, 8849, 0), P('a', 'Aconcagua', -32.65, -70.01, 6961, 1), P('k', 'Kilimanjaro', -3.08, 37.35, 5895, 2)];

describe('peaks', () => {
  it('shows 0 of N and moves when an ascent is logged; deleted ascents do not count', () => {
    expect(progress(seven, baggedSet([]))).toEqual({ done: 0, total: 3, percent: 0 });
    expect(progress(seven, baggedSet([A('k'), A('a', true)]))).toMatchObject({ done: 1, percent: 33.3 });
  });
  it('suggests the nearest unbagged peak', () => {
    const nu = nextUp(seven, baggedSet([A('k')]), { lat: 12.97, lon: 77.59 });
    expect(nu?.name).toBe('Everest');
  });
  it('sorts by elevation, name and list order', () => {
    expect(sortPeaks(seven, 'name', new Map()).map((p) => p.id)).toEqual(['a', 'e', 'k']);
    expect(sortPeaks([...seven].reverse(), 'list', new Map()).map((p) => p.id)).toEqual(['e', 'a', 'k']);
    expect(sortPeaks(seven, 'elevation', new Map())[0].id).toBe('e');
  });
  it('reports the highest bagged summit', () => {
    const s = peakStats([A('k'), A('a')], new Map(seven.map((p) => [p.id, p])));
    expect(s).toMatchObject({ count: 2, highest: { name: 'Aconcagua' } });
  });
  it('parses CSV and JSON user lists', () => {
    const csv = parseUserList('name,lat,lon,elevation_m\nSnowdon,53.0685,-4.0763,1085\nbad,x,1,2', 'Wales');
    expect(csv.peaks).toEqual([{ name: 'Snowdon', lat: 53.0685, lon: -4.0763, elevation_m: 1085, country: null }]);
    const js = parseUserList('{"name":"Mine","peaks":[{"name":"A","lat":1,"lon":2}]}', 'x');
    expect(js.name).toBe('Mine');
    expect(() => parseUserList('nothing here', 'x')).toThrow();
  });
});
