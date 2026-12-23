import { describe, expect, it } from 'vitest';
import { buildPdf, winAnsi } from './pdf';

const latin = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');
const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
const page = { width: 595, height: 842, jpeg, pxWidth: 100, pxHeight: 141, text: [{ x: 40, y: 50, size: 12, width: 80, str: 'Zürich (day 1) \\' }, { x: 40, y: 70, size: 12, width: 80, str: 'मनाली' }] };

describe('buildPdf', () => {
  const s = latin(buildPdf({ title: 'Trip – हिमालय', pages: [page, page] }));
  it('has a header, two pages and an end marker', () => {
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s).toContain('/Count 2');
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
  });
  it('points every cross-reference entry at its object', () => {
    const at = Number(/startxref\n(\d+)/.exec(s)![1]);
    expect(s.slice(at, at + 4)).toBe('xref');
    const rows = [...s.slice(at).matchAll(/^(\d{10}) \d{5} n/gm)].map((m) => Number(m[1]));
    expect(rows.length).toBeGreaterThan(8);
    rows.forEach((o, i) => expect(s.slice(o, o + 12)).toContain(`${i + 1} 0 obj`));
  });
  it('states each stream length exactly', () => {
    for (const m of s.matchAll(/\/Length (\d+)[^>]*>>\nstream\n/g)) expect(s.slice(m.index! + m[0].length + Number(m[1])).startsWith('\nendstream')).toBe(true);
  });
  it('escapes brackets in the searchable text and leaves out what the font cannot hold', () => {
    expect(s).toContain('(Z\xfcrich \\(day 1\\) \\\\) Tj');
    expect(s.match(/ Tj/g)).toHaveLength(2);
  });
  it('refuses an empty document', () => expect(() => buildPdf({ title: '', pages: [] })).toThrow());
});
it('winAnsi maps typographic characters', () => {
  expect(winAnsi('a–€')).toBe('a\x96\x80');
  expect(winAnsi('東京')).toBeNull();
});
