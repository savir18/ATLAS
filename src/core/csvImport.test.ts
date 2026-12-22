import { describe, expect, it } from 'vitest';
import { buildRows, CSV_TEMPLATE, guessMapping, parseCsv } from './csvImport';

const countries = [{ iso2: 'IN', name: 'India' }, { iso2: 'PT', name: 'Portugal' }, { iso2: 'IS', name: 'Iceland' }];

describe('CSV import', () => {
  it('parses quotes, escaped quotes, embedded newlines and CRLF', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi""\nthere"\r\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"\nthere']]);
  });
  it('detects semicolons and strips a BOM', () => {
    expect(parseCsv('\uFEFFname;lat\nA;1')).toEqual([['name', 'lat'], ['A', '1']]);
  });
  it('guesses the mapping from common header names', () => {
    expect(guessMapping(['Place Name', 'Latitude', 'Lng', 'Country', 'Visited', 'Stars'])).toEqual({ name: 0, lat: 1, lon: 2, country: 3, start_date: 4, rating: 5 });
  });
  it('builds rows from the template, with fuzzy dates and country names', () => {
    const rows = parseCsv(CSV_TEMPLATE);
    const out = buildRows(rows, guessMapping(rows[0]), countries, []);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ name: 'Kochi', country: 'IN', start: '2023-12-24', end: '2023-12-28', precision: 'day', rating: 5, companions: ['Asha', 'Ravi'], errors: [] });
    expect(out[1]).toMatchObject({ start: '2019-05-01', precision: 'month' });
    expect(out[2]).toMatchObject({ type: 'country', wishlist: true, errors: [] });
  });
  it('flags bad rows and duplicates', () => {
    const rows = parseCsv('name,lat,lon,country\nKochi,9.93,76.26,India\nKochi,9.931,76.267,IN\n,1,1,\nX,200,1,\nY,1,1,Narnia');
    const out = buildRows(rows, guessMapping(rows[0]), countries, [{ id: 'p1', name: 'Kochi', lat: 9.9312, lon: 76.2673 }]);
    expect(out[0].duplicateOf).toBe('p1');
    expect(out[1].duplicateOf).toBe('p1');
    expect(out[2].errors).toContain('missing name');
    expect(out[3].errors).toContain('bad coordinates');
    expect(out[4].errors[0]).toMatch(/unknown country/);
  });
});
