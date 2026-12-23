/** Reads GPS position and capture time from a JPEG's EXIF block. Pure: bytes in, values out. */
export interface PhotoInfo {
  lat: number | null;
  lon: number | null;
  /** Local camera time as YYYY-MM-DDTHH:MM:SS; EXIF carries no reliable zone. */
  takenAt: string | null;
}

const NONE: PhotoInfo = { lat: null, lon: null, takenAt: null };

export function readExif(buf: ArrayBuffer): PhotoInfo {
  try {
    return parse(new DataView(buf));
  } catch {
    return { ...NONE }; // truncated or malformed metadata: treat as a photo without any
  }
}

function parse(v: DataView): PhotoInfo {
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return { ...NONE };
  let p = 2;
  while (p + 4 <= v.byteLength) {
    const marker = v.getUint16(p);
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    const len = v.getUint16(p + 2);
    if (marker === 0xffe1 && len >= 8 && v.getUint32(p + 4) === 0x45786966) return tiff(v, p + 10);
    if (len < 2) break;
    p += 2 + len;
  }
  return { ...NONE };
}

function tiff(v: DataView, base: number): PhotoInfo {
  const le = v.getUint16(base) === 0x4949;
  const u16 = (o: number) => v.getUint16(base + o, le);
  const u32 = (o: number) => v.getUint32(base + o, le);
  if (u16(2) !== 42) return { ...NONE };
  const entries = (ifd: number) => {
    const m = new Map<number, { count: number; at: number }>();
    const n = u16(ifd);
    const size = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      const count = u32(e + 4);
      const bytes = (size[u16(e + 2)] ?? 1) * count;
      m.set(u16(e), { count, at: bytes <= 4 ? e + 8 : u32(e + 8) });
    }
    return m;
  };
  const ascii = (e?: { count: number; at: number }) => {
    if (!e) return '';
    let s = '';
    for (let i = 0; i < Math.min(e.count, 64); i++) {
      const c = v.getUint8(base + e.at + i);
      if (!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const ratio = (o: number) => {
    const d = u32(o + 4);
    return d === 0 ? NaN : u32(o) / d;
  };
  const ifd0 = entries(u32(4));
  const exif = ifd0.has(0x8769) ? entries(u32(ifd0.get(0x8769)!.at)) : new Map();
  const gps = ifd0.has(0x8825) ? entries(u32(ifd0.get(0x8825)!.at)) : new Map();
  const dms = (tag: number, refTag: number, neg: string, max: number) => {
    const e = gps.get(tag);
    if (!e || e.count < 3) return null;
    const deg = ratio(e.at) + ratio(e.at + 8) / 60 + ratio(e.at + 16) / 3600;
    if (!Number.isFinite(deg) || deg > max) return null;
    return ascii(gps.get(refTag)).toUpperCase() === neg ? -deg : deg;
  };
  let lat = dms(2, 1, 'S', 90);
  let lon = dms(4, 3, 'W', 180);
  // Many cameras write 0,0 when they had no fix.
  if (lat === null || lon === null || (lat === 0 && lon === 0)) lat = lon = null;
  const raw = ascii(exif.get(0x9003)) || ascii(exif.get(0x9004)) || ascii(ifd0.get(0x0132));
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw);
  const ok = m && +m[1] >= 1826 && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31;
  return { lat, lon, takenAt: ok ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}` : null };
}
