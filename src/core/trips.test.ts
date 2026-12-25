import { describe, expect, it } from 'vitest';
import { arcGeometry, curvedLine, greatCirclePoints, splitAntimeridian } from './geo/arc';
import { haversineKm } from './geo/distance';
import { legDurationH, plannedPlaceIds, shorterOrder, summarize, tripBox, visitsForCompletion, type LegRow, type StopRow, type TripRow } from './trips';

const delhi = { stopId: 's1', placeId: 'p1', lat: 28.6139, lon: 77.209, country: 'IN', region: 'IN-DL' };
const london = { stopId: 's2', placeId: 'p2', lat: 51.5074, lon: -0.1278, country: 'GB', region: 'GB-ENG' };
const paris = { stopId: 's3', placeId: 'p3', lat: 48.8566, lon: 2.3522, country: 'FR', region: 'FR-IDF' };

describe('tripBox', () => {
  it('is the box around the stops', () => {
    expect(tripBox([delhi, london, paris])).toEqual([-0.1278, 28.6139, 77.209, 51.5074]);
    expect(tripBox([paris])).toEqual([2.3522, 48.8566, 2.3522, 48.8566]);
    expect(tripBox([])).toBeNull();
  });
  it('goes the short way round over the date line', () => {
    const tokyo = { lat: 35.69, lon: 139.69 }, la = { lat: 34.05, lon: -118.24 }, fiji = { lat: -18.14, lon: 178.44 };
    expect(tripBox([tokyo, la])).toEqual([139.69, 34.05, -118.24, 35.69]);
    expect(tripBox([la, fiji, tokyo])).toEqual([139.69, -18.14, -118.24, 35.69]);
  });
  it('keeps a trip round the world whole', () => {
    const box = tripBox([{ lat: 0, lon: -120 }, { lat: 0, lon: 0 }, { lat: 0, lon: 120 }])!;
    expect(box[0]).toBeLessThan(box[2]);
  });
});

describe('arcs', () => {
  it('Tokyo to Los Angeles splits into two parts at the antimeridian', () => {
    const g = arcGeometry([139.69, 35.69], [-118.24, 34.05]);
    expect(g.coordinates).toHaveLength(2);
    expect(g.coordinates[0].at(-1)![0]).toBe(180);
    expect(g.coordinates[1][0][0]).toBe(-180);
    expect(g.coordinates[0].at(-1)![1]).toBeCloseTo(g.coordinates[1][0][1], 6);
  });
  it('Delhi to London stays in one part and starts and ends at the stops', () => {
    const pts = greatCirclePoints([77.209, 28.6139], [-0.1278, 51.5074]);
    expect(pts).toHaveLength(65);
    expect(pts[0][0]).toBeCloseTo(77.209, 6);
    expect(pts[64][1]).toBeCloseTo(51.5074, 6);
    expect(splitAntimeridian(pts)).toHaveLength(1);
  });
  it('great circles bulge toward the pole', () => {
    const pts = greatCirclePoints([-74, 40.7], [139.7, 35.7]);
    expect(Math.max(...pts.map((p) => p[1]))).toBeGreaterThan(60);
  });
  it('curved lines handle the antimeridian too', () => {
    expect(curvedLine([178, -18], [-178, -17]).coordinates.length).toBe(2);
  });
});

describe('trips', () => {
  const trip: Pick<TripRow, 'start_date' | 'end_date' | 'date_precision'> = { start_date: '2025-05-01', end_date: '2025-05-10', date_precision: 'day' };
  it('Delhi to London is about 6,700 km and defaults to a flight', () => {
    const s = summarize([delhi, london], [], trip);
    expect(Math.abs(s.totalKm - 6716) / 6716).toBeLessThan(0.01);
    expect(s.legs[0].mode).toBe('flight');
    expect(s.days).toBe(10);
    expect(s.countries).toEqual(['IN', 'GB']);
  });
  it('uses the chosen mode and speed', () => {
    const legs: LegRow[] = [{ id: 'l', trip_id: 't', from_stop_id: 's2', to_stop_id: 's3', mode: 'train', notes: null, deleted_at: null }];
    const s = summarize([london, paris], legs, trip);
    expect(s.legs[0].mode).toBe('train');
    expect(s.legs[0].hours).toBeCloseTo(s.legs[0].km! / 80, 6);
    expect(legDurationH(750, 'flight')).toBeCloseTo(3, 6);
  });
  it('completion dates come from stops, then the trip, then nothing', () => {
    const stops = [
      { id: 'a', place_id: 'p1', arrive_date: '2025-05-01', depart_date: '2025-05-03' },
      { id: 'b', place_id: 'p2', arrive_date: null, depart_date: null },
    ];
    const v = visitsForCompletion(stops, trip);
    expect(v[0]).toMatchObject({ start_date: '2025-05-01', end_date: '2025-05-03', date_precision: 'day' });
    expect(v[1]).toMatchObject({ start_date: '2025-05-01', end_date: '2025-05-10' });
    expect(visitsForCompletion(stops.slice(1), { start_date: null, end_date: null, date_precision: 'unknown' })[0].date_precision).toBe('unknown');
  });
  it('only planned and ongoing trips mark places as planned', () => {
    const t = (id: string, status: TripRow['status']): TripRow => ({ id, name: id, status, start_date: null, end_date: null, date_precision: 'unknown', notes: null, created_at: '', updated_at: '', deleted_at: null });
    const st = (trip_id: string, place_id: string): StopRow => ({ id: trip_id + place_id, trip_id, position: 0, place_id, arrive_date: null, depart_date: null, notes: null, links: null, deleted_at: null });
    const ids = plannedPlaceIds([t('a', 'planned'), t('b', 'idea'), t('c', 'completed')], [st('a', 'x'), st('b', 'y'), st('c', 'z')]);
    expect([...ids]).toEqual(['x']);
  });
});

describe('a shorter order for the stops', () => {
  const line = (...lons: number[]) => lons.map((lon) => ({ lat: 0, lon }));
  it('untangles a zigzag and keeps the first stop', () => {
    const r = shorterOrder(line(0, 30, 10, 40, 20))!;
    expect(r.order).toEqual([0, 2, 4, 1, 3]);
    expect(r.savedKm).toBeGreaterThan(5000);
  });
  it('says nothing when the order is already good', () => {
    expect(shorterOrder(line(0, 10, 20, 30))).toBeNull();
    expect(shorterOrder(line(0, 10))).toBeNull();
    expect(shorterOrder([])).toBeNull();
  });
  it('keeps a round trip round', () => {
    const r = shorterOrder([...line(0, 30, 10, 40, 20), { lat: 0, lon: 0 }])!;
    expect(r.order[0]).toBe(0);
    expect(r.order[5]).toBe(5);
  });
  it('knows that the shortest way can cross the date line', () => {
    expect(shorterOrder(line(170, -170, 175, -175))!.order).toEqual([0, 2, 3, 1]);
  });
  it('never returns something longer, for many random trips', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 60; k++) {
      const pts = Array.from({ length: 3 + Math.floor(rnd() * 22) }, () => ({ lat: rnd() * 140 - 70, lon: rnd() * 360 - 180 }));
      const len = (o: number[]) => o.slice(1).reduce((s, j, i) => s + haversineKm(pts[o[i]].lat, pts[o[i]].lon, pts[j].lat, pts[j].lon), 0);
      const r = shorterOrder(pts);
      if (!r) continue;
      expect([...r.order].sort((a, b) => a - b)).toEqual(pts.map((_, i) => i));
      expect(len(pts.map((_, i) => i)) - len(r.order)).toBeCloseTo(r.savedKm, 3);
      expect(r.savedKm).toBeGreaterThan(0);
    }
  });
});
