import { describe, expect, it } from 'vitest';
import { compareFuzzy, dayCount, formatFuzzy, fuzzy, lastDay, overlaps, parseFuzzy, sortKey } from './dates';

describe('fuzzy dates', () => {
  it('stores "2019" as 2019-01-01 and shows "2019"', () => {
    const d = parseFuzzy('2019');
    expect(d).toEqual({ iso: '2019-01-01', precision: 'year' });
    expect(formatFuzzy(d)).toBe('2019');
  });
  it('handles month precision', () => {
    const d = parseFuzzy('2019-3');
    expect(d).toEqual({ iso: '2019-03-01', precision: 'month' });
    expect(formatFuzzy(d)).toBe('Mar 2019');
    expect(lastDay(d)).toBe('2019-03-31');
  });
  it('sorts unknown dates last', () => {
    const list = [parseFuzzy(''), parseFuzzy('2020'), parseFuzzy('2019-12-31')];
    list.sort(compareFuzzy);
    expect(list.map((d) => d.iso)).toEqual(['2019-12-31', '2020-01-01', null]);
    expect(sortKey(parseFuzzy('nonsense'))).toBe('9999-99-99');
  });
  it('counts days across a year end, inclusive', () => {
    expect(dayCount(parseFuzzy('2019-12-30'), parseFuzzy('2020-01-02'))).toBe(4);
    expect(dayCount(parseFuzzy('2020-05-01'), null)).toBe(1);
  });
  it('handles 29 February', () => {
    expect(parseFuzzy('2020-02-29').precision).toBe('day');
    expect(parseFuzzy('2019-02-29').precision).toBe('unknown');
    expect(dayCount(parseFuzzy('2020-02-28'), parseFuzzy('2020-03-01'))).toBe(3);
  });
  it('does not count days for fuzzy ranges', () => {
    expect(dayCount(parseFuzzy('2019-03'), parseFuzzy('2019-04'))).toBeNull();
    expect(dayCount(parseFuzzy('2019'), null)).toBeNull();
  });
  it('detects overlap using the widest reading', () => {
    expect(overlaps(parseFuzzy('2019'), null, parseFuzzy('2019-06-01'), null)).toBe(true);
    expect(overlaps(parseFuzzy('2019-01'), null, parseFuzzy('2019-02-01'), null)).toBe(false);
  });
  it('normalises stored values by precision', () => {
    expect(fuzzy('2019-07-14', 'month')).toEqual({ iso: '2019-07-01', precision: 'month' });
    expect(fuzzy(null, 'day')).toEqual({ iso: null, precision: 'unknown' });
  });
});
