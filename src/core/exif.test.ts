import { describe, expect, it } from 'vitest';
import { readExif } from './exif';

/** Builds a minimal JPEG with an EXIF block. */
export function jpeg(o: { lat?: number; lon?: number; date?: string; le?: boolean }): ArrayBuffer {
  const le = o.le ?? true;
  const b = new ArrayBuffer(400);
  const v = new DataView(b);
  v.setUint16(0, 0xffd8);
  v.setUint16(2, 0xffe1);
  v.setUint16(4, 390);
  v.setUint32(6, 0x45786966);
  const T = 12;
  const u16 = (p: number, x: number) => v.setUint16(T + p, x, le);
  const u32 = (p: number, x: number) => v.setUint32(T + p, x, le);
  const str = (p: number, s: string) => [...s].forEach((c, i) => v.setUint8(T + p + i, c.charCodeAt(0)));
  v.setUint16(T, le ? 0x4949 : 0x4d4d);
  u16(2, 42);
  u32(4, 8);
  const ent = (p: number, tag: number, type: number, count: number) => { u16(p, tag); u16(p + 2, type); u32(p + 4, count); };
  u16(8, 2);
  ent(10, 0x8769, 4, 1); u32(18, 60);
  ent(22, 0x8825, 4, 1); u32(30, 110);
  if (o.date) { u16(60, 1); ent(62, 0x9003, 2, 20); u32(70, 80); str(80, o.date); }
  if (o.lat !== undefined && o.lon !== undefined) {
    u16(110, 4);
    ent(112, 1, 2, 2); str(120, o.lat < 0 ? 'S' : 'N');
    ent(124, 2, 5, 3); u32(132, 180);
    ent(136, 3, 2, 2); str(144, o.lon < 0 ? 'W' : 'E');
    ent(148, 4, 5, 3); u32(156, 220);
    for (const [at, val] of [[180, Math.abs(o.lat)], [220, Math.abs(o.lon)]] as const) {
      const d = Math.floor(val), m = Math.floor((val - d) * 60), s = Math.round(((val - d) * 60 - m) * 60 * 100);
      [d, 1, m, 1, s, 100].forEach((x, i) => u32(at + i * 4, x));
    }
  }
  return b;
}

describe('readExif', () => {
  it('reads position and time in both byte orders and all hemispheres', () => {
    for (const le of [true, false])
      for (const [lat, lon] of [[27.1751, 78.0421], [-33.8568, 151.2153], [40.6892, -74.0445], [-22.9519, -43.2105]]) {
        const r = readExif(jpeg({ lat, lon, date: '2024:03:14 09:26:53', le }));
        expect(r.lat).toBeCloseTo(lat, 4);
        expect(r.lon).toBeCloseTo(lon, 4);
        expect(r.takenAt).toBe('2024-03-14T09:26:53');
      }
  });
  it('treats 0,0 and blank dates as missing', () => {
    expect(readExif(jpeg({ lat: 0, lon: 0, date: '0000:00:00 00:00:00' }))).toEqual({ lat: null, lon: null, takenAt: null });
  });
  it('never throws, whatever the bytes', () => {
    const good = new Uint8Array(jpeg({ lat: 10, lon: 20, date: '2024:03:14 09:26:53' }));
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    for (let i = 0; i < 3000; i++) {
      const b = good.slice(0, 4 + (rnd() % (good.length - 4)));
      for (let k = 0; k < 6; k++) b[4 + (rnd() % (b.length - 3 || 1))] = rnd() & 255;
      const r = readExif(b.buffer);
      if (r.lat !== null) expect(Math.abs(r.lat)).toBeLessThanOrEqual(90);
      if (r.lon !== null) expect(Math.abs(r.lon)).toBeLessThanOrEqual(180);
    }
    expect(readExif(new ArrayBuffer(0)).lat).toBeNull();
  });
});
