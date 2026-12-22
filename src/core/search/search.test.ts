import { describe, expect, it } from 'vitest';
import { normalize, prefixQuery, rankCities, similarity, trigramQuery } from './normalize';

describe('search normalisation', () => {
  it('removes diacritics and case', () => {
    expect(normalize('São Paulo')).toBe('sao paulo');
    expect(normalize('München')).toBe('munchen');
    expect(normalize('Kraków')).toBe('krakow');
    expect(normalize('  Ålesund!! ')).toBe('alesund');
  });
  it('builds prefix queries', () => {
    expect(prefixQuery('sao pau')).toBe('"sao" "pau"*');
    expect(prefixQuery('   ')).toBeNull();
  });
  it('builds trigram queries for typos', () => {
    expect(trigramQuery('ab')).toBeNull();
    expect(trigramQuery('bangalroe')).toContain('"ban"');
  });
  it('finds Bengaluru from a typo of Bangalore', () => {
    const hits = [
      { geonameid: 1, name: 'Bengaluru', search_text: 'bangalore bengaluru', population: 8443675 },
      { geonameid: 2, name: 'Bangor', search_text: 'bangor', population: 16000 },
      { geonameid: 3, name: 'Galle', search_text: 'galle', population: 99000 },
    ];
    expect(similarity('bangalroe', ['bangalore'])).toBeGreaterThan(similarity('bangalroe', ['bangor']));
    expect(rankCities('bangalroe', hits, true)[0].name).toBe('Bengaluru');
  });
  it('ranks exact matches over bigger prefix matches', () => {
    const hits = [
      { geonameid: 1, name: 'Parisot', search_text: 'parisot', population: 9_000_000 },
      { geonameid: 2, name: 'Paris', search_text: 'paris', population: 2_000_000 },
    ];
    expect(rankCities('paris', hits, false)[0].name).toBe('Paris');
  });
});
