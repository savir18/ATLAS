import { describe, expect, it } from 'vitest';
import { utcOffsetMinutes, offsetRange, formatOffset, parseFactsRow } from './facts';

const JAN = new Date(Date.UTC(2026, 0, 15, 12));
const JUL = new Date(Date.UTC(2026, 6, 15, 12));

describe('time zone offsets', () => {
  it('reads offsets including half hours and DST', () => {
    expect(utcOffsetMinutes('Asia/Kolkata', JAN)).toBe(330);
    expect(utcOffsetMinutes('Europe/London', JAN)).toBe(0);
    expect(utcOffsetMinutes('Europe/London', JUL)).toBe(60);
    expect(utcOffsetMinutes('America/St_Johns', JAN)).toBe(-210);
    expect(utcOffsetMinutes('Asia/Kathmandu', JAN)).toBe(345);
  });

  it('formats offsets', () => {
    expect(formatOffset(330)).toBe('UTC+5:30');
    expect(formatOffset(0)).toBe('UTC');
    expect(formatOffset(-300)).toBe('UTC−5');
    expect(formatOffset(-210)).toBe('UTC−3:30');
  });

  it('collapses many zones to a range', () => {
    const us = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'];
    expect(offsetRange(us, JAN)).toEqual({ min: -600, max: -300, count: 6 });
    expect(offsetRange(['Asia/Kolkata'], JAN)).toEqual({ min: 330, max: 330, count: 1 });
    expect(offsetRange([], JAN)).toBeNull();
    expect(offsetRange(['Not/AZone'], JAN)).toBeNull();
  });
});

describe('parseFactsRow', () => {
  it('decodes JSON columns and tolerates bad data', () => {
    const f = parseFactsRow({ iso2: 'IN', languages: '["Hindi","English"]', timezones: '["Asia/Kolkata"]', currency_code: 'INR', currency_symbol: '₹' });
    expect(f.languages).toEqual(['Hindi', 'English']);
    expect(f.timezones).toEqual(['Asia/Kolkata']);
    expect(f.currency_code).toBe('INR');
    const np = parseFactsRow({ iso2: 'NP', landlocked: 1, neighbors: '["CN","IN"]' });
    expect(np.landlocked).toBe(true);
    expect(np.neighbors).toEqual(['CN', 'IN']);
    expect(f.landlocked).toBe(false);
    const bad = parseFactsRow({ iso2: 'XX', languages: 'not json', timezones: null });
    expect(bad.languages).toEqual([]);
    expect(bad.timezones).toEqual([]);
    expect(bad.plug_types).toBeNull();
  });
});
