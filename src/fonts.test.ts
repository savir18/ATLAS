import { describe, expect, it } from 'vitest';
import { FACES, fontsFor, stack } from './fonts';

describe('fonts', () => {
  it('house style: a face for each part, and an older look for the vintage theme', () => {
    expect(fontsFor('mix', 'light')).toEqual({ text: 'onest', head: 'unbounded', holo: 'chakra-petch' });
    expect(fontsFor('mix', 'vintage+cb').head).toBe('instrument-serif');
  });
  it('one chosen face is used throughout, unless it only suits headings', () => {
    expect(fontsFor('geist', 'dark')).toEqual({ text: 'geist', head: 'geist', holo: 'geist' });
    expect(fontsFor('italiana', 'dark')).toEqual({ text: 'onest', head: 'italiana', holo: 'onest' });
  });
  it('a setting this version does not know falls back to the house style', () => expect(fontsFor('comic', 'light').text).toBe('onest'));
  it('every face has something behind it for letters it lacks', () => {
    for (const id of Object.keys(FACES) as (keyof typeof FACES)[]) expect(stack(id).split(',').length).toBeGreaterThan(2);
  });
});
