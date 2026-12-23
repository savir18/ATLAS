import { expect, it } from 'vitest';
import { wrap } from './itineraryPdf';
const m = (s: string) => [...s].length;
it('wraps at spaces, keeps paragraphs, and splits only over-long words', () => {
  expect(wrap('one two three', 7, m)).toEqual(['one two', 'three']);
  expect(wrap('a\n\nb', 5, m)).toEqual(['a', '', 'b']);
  expect(wrap('abcdefghij', 4, m)).toEqual(['abcd', 'efgh', 'ij']);
  // A Devanagari syllable is never cut in half.
  expect(wrap('किकिकि', 3, m).join('|')).toBe('कि|कि|कि');
});
