export type DistanceUnit = 'km' | 'mi';
export type HeightUnit = 'm' | 'ft';

export function formatDistance(km: number, unit: DistanceUnit, locale?: string): string {
  const v = unit === 'mi' ? km * 0.621371 : km;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v)} ${unit}`;
}

export function formatHeight(m: number, unit: HeightUnit, locale?: string): string {
  const v = unit === 'ft' ? m * 3.28084 : m;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(v)} ${unit}`;
}

export function formatArea(km2: number, unit: DistanceUnit, locale?: string): string {
  const v = unit === 'mi' ? km2 * 0.386102 : km2;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(v)} ${unit}²`;
}

export function formatNumber(n: number, locale?: string, digits = 0): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: digits }).format(n);
}

export function formatCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}° ${ns}, ${Math.abs(lon).toFixed(4)}° ${ew}`;
}

/** Parses "12.97, 77.59" or "12.97 77.59". Returns null when out of range. */
export function parseCoords(s: string): { lat: number; lon: number } | null {
  const m = /^\s*(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon };
}
