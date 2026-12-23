import { describe, expect, it } from 'vitest';
import { planMerge, type Bundle } from './merge';

const place = (id: string, name: string, lat: number | null, lon: number | null, extra = {}) => ({ id, type: 'town', name, lat, lon, ref_kind: null, ref_id: null, deleted_at: null, ...extra });
const visit = (id: string, place_id: string, start_date: string | null, extra = {}) => ({ id, place_id, start_date, end_date: null, date_precision: start_date ? 'day' : 'unknown', trip_id: null, deleted_at: null, ...extra });
const empty: Bundle = {};

describe('planMerge', () => {
  it('keeps every row unchanged when merging into an empty database', () => {
    const inc: Bundle = { places: [place('a', 'Goa', 15, 74), place('b', 'Goa', 15, 74)], visits: [visit('v', 'a', '2020-01-01'), visit('w', 'a', '2020-01-01')] };
    const r = planMerge(empty, inc);
    expect(r.rows).toEqual(inc);
    expect(r.merged).toBe(0);
  });

  it('is a no-op when the same file is imported twice', () => {
    const inc: Bundle = {
      companions: [{ id: 'c', name: 'Asha' }], places: [place('a', 'Goa', 15, 74)], visits: [visit('v', 'a', '2020-01-01')], visit_companions: [{ visit_id: 'v', companion_id: 'c' }],
      place_tags: [{ place_id: 'a', tag: 'Beach' }], region_overrides: [{ level: 'country', code: 'IN', state: 'visited' }],
    };
    const r = planMerge(inc, inc);
    expect(Object.values(r.rows).flat()).toHaveLength(0);
  });

  it('links the same city, companion and visit instead of duplicating them', () => {
    const mine: Bundle = {
      companions: [{ id: 'c1', name: 'Asha' }],
      places: [place('p1', 'Paris', 48.85, 2.35, { ref_kind: 'city', ref_id: '2988507' })],
      visits: [visit('v1', 'p1', '2022-05-01')],
    };
    const theirs: Bundle = {
      companions: [{ id: 'x1', name: 'asha' }, { id: 'x2', name: 'Ravi' }],
      places: [place('q1', 'Paris', 48.85, 2.35, { ref_kind: 'city', ref_id: '2988507' }), place('q2', 'Lyon', 45.7, 4.8)],
      visits: [visit('w1', 'q1', '2022-05-01'), visit('w2', 'q1', '2023-01-01'), visit('w3', 'q2', null)],
      visit_companions: [{ visit_id: 'w1', companion_id: 'x1' }, { visit_id: 'w2', companion_id: 'x2' }],
      photos: [{ id: 'ph', place_id: 'q1', visit_id: 'w1' }],
    };
    const r = planMerge(mine, theirs);
    expect(r.rows.companions!.map((c) => c.id)).toEqual(['x2']);
    expect(r.rows.places!.map((p) => p.id)).toEqual(['q2']);
    expect(r.rows.visits!.map((v) => [v.id, v.place_id])).toEqual([['w2', 'p1'], ['w3', 'q2']]);
    expect(r.rows.visit_companions).toEqual([{ visit_id: 'v1', companion_id: 'c1' }, { visit_id: 'w2', companion_id: 'x2' }]);
    expect(r.rows.photos![0]).toMatchObject({ place_id: 'p1', visit_id: 'v1' });
    expect(r.merged).toBe(3);
  });

  it('matches places without a reference by name and distance only when close', () => {
    const mine: Bundle = { places: [place('p1', 'Café Müller', 10, 10)] };
    const theirs: Bundle = { places: [place('q1', 'cafe muller', 10.005, 10), place('q2', 'Café Müller', 11, 10)] };
    expect(planMerge(mine, theirs).rows.places!.map((p) => p.id)).toEqual(['q2']);
  });

  it('never links to something in the trash', () => {
    const mine: Bundle = { places: [place('p1', 'Goa', 15, 74, { deleted_at: '2024' })] };
    expect(planMerge(mine, { places: [place('q1', 'Goa', 15, 74)] }).rows.places).toHaveLength(1);
  });

  it('drops rows that point at something missing from both files', () => {
    const r = planMerge(empty, { places: [], visits: [visit('v', 'ghost', '2020-01-01')], trip_items: [{ id: 'i', trip_id: 'ghost' }] });
    expect(r.rows.visits).toEqual([]);
    expect(r.rows.trip_items).toEqual([]);
    expect(r.dropped).toBe(2);
  });
});
