import { describe, expect, it } from 'vitest';
import { route } from './parts';

describe('reference parts of the browser build', () => {
  it('leaves everyday tables alone', () => {
    const sql = 'SELECT * FROM ref.cities c JOIN ref.districts d ON 1 JOIN ref.peak_lists l ON 1 JOIN ref.peak_list_items i ON 1 WHERE cities_fts MATCH ?1';
    expect(route(sql)).toEqual({ sql, parts: [] });
  });
  it('points a table at the file that holds it, and joins across files', () => {
    expect(route('SELECT p.* FROM ref.peak_list_items i JOIN ref.peaks p ON p.id = i.peak_id')).toEqual({ sql: 'SELECT p.* FROM ref.peak_list_items i JOIN ref_peaks.peaks p ON p.id = i.peak_id', parts: ['peaks'] });
    expect(route('FROM ref.peaks_fts f JOIN ref.peaks p WHERE peaks_fts MATCH ?1').sql).toBe('FROM ref_peaks.peaks_fts f JOIN ref_peaks.peaks p WHERE peaks_fts MATCH ?1');
    expect(route('FROM ref.district_rtree r JOIN ref.districts d').parts).toEqual(['districts']);
    expect(route('FROM ref.admin_rtree r JOIN ref.admin_geom g').parts).toEqual(['geom']);
    expect(route('FROM ref.cities_tri f JOIN ref.cities c')).toEqual({ sql: 'FROM ref_search.cities_tri f JOIN ref.cities c', parts: ['search'] });
  });
});
