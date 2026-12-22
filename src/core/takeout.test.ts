import { describe, expect, it } from 'vitest';
import { groupTownStays, parseTakeout } from './takeout';

describe('parseTakeout', () => {
  it('reads the Android phone export', () => {
    const r = parseTakeout({ semanticSegments: [
      { startTime: '2024-05-01T10:00:00.000+05:30', endTime: '2024-05-01T18:00:00.000+05:30', visit: { topCandidate: { placeLocation: { latLng: '27.1751°, 78.0421°' } } } },
      { startTime: '2024-05-01T18:00:00.000+05:30', endTime: '2024-05-01T19:00:00.000+05:30', timelinePath: [] },
    ] });
    expect(r).toEqual([{ lat: 27.1751, lon: 78.0421, start: '2024-05-01T10:00:00.000+05:30', end: '2024-05-01T18:00:00.000+05:30' }]);
  });
  it('reads the iPhone export', () => {
    const r = parseTakeout([{ startTime: '2024-05-01T10:00:00Z', endTime: '2024-05-01T12:00:00Z', visit: { topCandidate: { placeLocation: 'geo:-33.856800,151.215300' } } }]);
    expect(r[0]).toMatchObject({ lat: -33.8568, lon: 151.2153 });
  });
  it('reads monthly semantic files and fixes 32-bit overflow', () => {
    const r = parseTakeout({ timelineObjects: [{ placeVisit: { location: { latitudeE7: 407000000, longitudeE7: 4294967296 - 740000000 }, duration: { startTimestamp: '2020-01-01T00:00:00Z', endTimestamp: '2020-01-01T05:00:00Z' } } }] });
    expect(r[0].lon).toBeCloseTo(-74);
  });
  it('turns raw records into stays and drops points passed on the move', () => {
    const at = (min: number, lat: number) => ({ latitudeE7: lat * 1e7, longitudeE7: 77e7, timestamp: new Date(Date.UTC(2021, 0, 1, 0, min)).toISOString() });
    const r = parseTakeout({ locations: [at(0, 12), at(20, 12.01), at(60, 12.02), at(70, 13), at(75, 14), at(80, 15), at(200, 15)] });
    expect(r.map((s) => Math.round(s.lat))).toEqual([12, 15]);
  });
  it('rejects other files and skips broken entries', () => {
    expect(() => parseTakeout({ hello: 1 })).toThrow();
    expect(() => parseTakeout(null)).toThrow();
    expect(parseTakeout({ semanticSegments: [null, 3, { visit: {} }, { visit: { topCandidate: { placeLocation: { latLng: 'x' } } }, startTime: 'bad', endTime: 'bad' }] })).toEqual([]);
  });
});

describe('groupTownStays', () => {
  const s = (key: string, start: string, end: string) => ({ key, lat: 0, lon: 0, start, end });
  it('joins neighbouring days, splits separate trips, drops brief stops', () => {
    const r = groupTownStays([
      s('goa', '2024-01-01T20:00:00Z', '2024-01-02T08:00:00Z'), s('goa', '2024-01-03T10:00:00Z', '2024-01-03T12:00:00Z'),
      s('goa', '2024-06-01T10:00:00Z', '2024-06-01T20:00:00Z'), s('pune', '2024-01-05T10:00:00Z', '2024-01-05T11:00:00Z'),
    ]);
    expect(r.map((x) => [x.key, x.start, x.end])).toEqual([['goa', '2024-01-01', '2024-01-03'], ['goa', '2024-06-01', '2024-06-01']]);
  });
});
