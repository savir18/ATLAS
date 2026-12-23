/** Colour checks for themes: WCAG contrast and colour-vision deficiency simulation. Pure. */
export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const unlin = (c: number) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function luminance([r, g, b]: RGB): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(hexToRgb(a));
  const lb = luminance(hexToRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Machado, Oliveira and Fernandes (2009) matrices at full severity. */
const CVD: Record<string, number[][]> = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};

export function simulate(rgb: RGB, kind: keyof typeof CVD | 'normal'): RGB {
  if (kind === 'normal') return rgb;
  const l = rgb.map(lin);
  const m = CVD[kind];
  return m.map((row) => Math.max(0, Math.min(255, unlin(Math.max(0, Math.min(1, row[0] * l[0] + row[1] * l[1] + row[2] * l[2])))))) as RGB;
}

function toLab([r, g, b]: RGB): [number, number, number] {
  const [R, G, B] = [lin(r), lin(g), lin(b)];
  const x = (0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047;
  const y = 0.2126 * R + 0.7152 * G + 0.0722 * B;
  const z = (0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** Perceptual distance (CIE76 ΔE). About 10 is clearly distinguishable at map sizes. */
export function deltaE(a: RGB, b: RGB): number {
  const A = toLab(a);
  const B = toLab(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/** Smallest pairwise ΔE among colours under a vision type. */
export function minSeparation(hexes: string[], kind: keyof typeof CVD | 'normal'): number {
  const cs = hexes.map((h) => simulate(hexToRgb(h), kind));
  let min = Infinity;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) min = Math.min(min, deltaE(cs[i], cs[j]));
  return min;
}

export const VISION_TYPES = ['normal', 'protanopia', 'deuteranopia', 'tritanopia'] as const;

/** Okabe–Ito colours: safe for all common colour-vision types. */
export const CB_SAFE = { visited: '#0072B2', partial: '#56B4E9', wishlist: '#E69F00', planned: '#CC79A7' };

/** Black or white, whichever reads better on the colour. The better one always reaches at least 4.5:1. */
export function readableOn(hex: string): '#000000' | '#ffffff' {
  return contrast('#000000', hex) >= contrast('#ffffff', hex) ? '#000000' : '#ffffff';
}

/** Mixes two colours; share 0 gives a, 1 gives b. */
export function mix(a: string, b: string, share: number): string {
  const [x, y] = [hexToRgb(a), hexToRgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * share).toString(16).padStart(2, '0')).join('')}`;
}
