/**
 * A small PDF writer. Each page is a picture drawn by the app's own text engine, so every
 * script is shaped correctly, with invisible Latin text on top for searching and copying. Pure.
 */
export interface PdfText {
  /** Points from the top left corner, to the baseline. */
  x: number;
  y: number;
  size: number;
  width: number;
  str: string;
}
export interface PdfPage {
  width: number;
  height: number;
  jpeg: Uint8Array;
  pxWidth: number;
  pxHeight: number;
  text: PdfText[];
}

const CP1252 = '€\u0000‚ƒ„…†‡ˆ‰Š‹Œ\u0000Ž\u0000\u0000‘’“”•–—˜™š›œ\u0000žŸ';
/** Text in the standard PDF encoding, or null if a character is outside it. */
export function winAnsi(s: string): string | null {
  let out = '';
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if ((c >= 32 && c < 127) || (c >= 160 && c < 256)) out += String.fromCharCode(c);
    else {
      const i = c ? CP1252.indexOf(ch) : -1;
      if (i < 0) return null;
      out += String.fromCharCode(128 + i);
    }
  }
  return out;
}

const n = (v: number) => String(Math.round(v * 100) / 100);

export function buildPdf(doc: { title: string; pages: PdfPage[] }): Uint8Array<ArrayBuffer> {
  if (!doc.pages.length) throw new Error('a PDF needs at least one page');
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let size = 0;
  const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
  const push = (b: Uint8Array | string) => {
    const u = typeof b === 'string' ? bytes(b) : b;
    parts.push(u);
    size += u.length;
  };
  const obj = (id: number, dict: string, stream?: Uint8Array) => {
    offsets[id] = size;
    push(`${id} 0 obj\n`);
    if (stream) {
      push(`<< ${dict} /Length ${stream.length} >>\nstream\n`);
      push(stream);
      push('\nendstream');
    } else push(`<< ${dict} >>`);
    push('\nendobj\n');
  };
  push('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n');
  const first = 5;
  const utf16 = [...Array(doc.title.length).keys()].map((i) => doc.title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
  obj(1, '/Type /Catalog /Pages 2 0 R');
  obj(2, `/Type /Pages /Count ${doc.pages.length} /Kids [${doc.pages.map((_, i) => `${first + i * 3} 0 R`).join(' ')}]`);
  obj(3, '/Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding');
  obj(4, `/Title <feff${utf16}> /Producer (Atlas)`);
  doc.pages.forEach((p, i) => {
    const id = first + i * 3;
    let c = `q ${n(p.width)} 0 0 ${n(p.height)} 0 0 cm /Im Do Q\nBT 3 Tr\n`;
    for (const x of p.text) {
      const s = winAnsi(x.str);
      if (!s?.trim()) continue;
      const stretch = Math.max(20, Math.min(300, (x.width / (s.length * x.size * 0.5)) * 100));
      c += `/F1 ${n(x.size)} Tf ${n(stretch)} Tz 1 0 0 1 ${n(x.x)} ${n(p.height - x.y)} Tm (${s.replace(/[\\()]/g, '\\$&')}) Tj\n`;
    }
    c += 'ET';
    obj(id, `/Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.width)} ${n(p.height)}] /Contents ${id + 1} 0 R /Resources << /XObject << /Im ${id + 2} 0 R >> /Font << /F1 3 0 R >> >>`);
    obj(id + 1, '', bytes(c));
    obj(id + 2, `/Type /XObject /Subtype /Image /Width ${p.pxWidth} /Height ${p.pxHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`, p.jpeg);
  });
  const start = size;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${start}\n%%EOF\n`);
  const out = new Uint8Array(size);
  let o = 0;
  for (const b of parts) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
