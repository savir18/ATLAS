import { describe, expect, it } from 'vitest';
import { clean, computeStats, detectPeaks, parseGpx, processGpx, profile, simplify, type TrackPoint } from './gpx';

const R = 6371008.8;
function pt(lat: number, lon: number, ele?: number, t?: number): string {
  return `<trkpt lat="${lat.toFixed(7)}" lon="${lon.toFixed(7)}">${ele !== undefined ? `<ele>${ele}</ele>` : ''}${t !== undefined ? `<time>${new Date(t).toISOString()}</time>` : ''}</trkpt>`;
}
function gpx(segs: string[][], extra = ''): string {
  return `<?xml version="1.0"?><gpx version="1.1" creator="test" xmlns="http://www.topografix.com/GPX/1/1"><metadata><name>Meta</name></metadata>${extra}<trk><name>Loop &amp; back</name>${segs.map((s) => `<trkseg>${s.join('')}</trkseg>`).join('')}</trk></gpx>`;
}
/** A circle of radius r metres around (lat0, lon0), n points, closed. */
function loop(r: number, n: number, withTime = true, ele = (i: number) => 1000 + 50 * Math.sin((i / n) * 2 * Math.PI)): string[] {
  const out: string[] = [];
  const lat0 = 27.98, lon0 = 86.92, t0 = Date.UTC(2024, 4, 1, 6);
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * 2 * Math.PI;
    const dLat = ((r * Math.sin(a)) / R) * (180 / Math.PI);
    const dLon = ((r * Math.cos(a)) / (R * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI);
    out.push(pt(lat0 + dLat, lon0 + dLon, ele(i), withTime ? t0 + i * 10_000 : undefined));
  }
  return out;
}

describe('gpx', () => {
  it('a loop of known length measures within 1%', () => {
    const track = processGpx(gpx([loop(1000, 720)]));
    const expected = (2 * Math.PI * 1000) / 1000;
    expect(Math.abs(track.stats.distanceKm - expected) / expected).toBeLessThan(0.01);
    expect(track.name).toBe('Loop & back');
    expect(track.stats.maxEleM).toBeGreaterThan(1040);
    expect(track.stats.ascentM).toBeGreaterThan(80);
    expect(track.stats.ascentM).toBeLessThan(110);
    expect(track.stats.movingTimeS).toBe(7200);
    expect(track.stats.avgSpeedKmh).toBeCloseTo(3.1, 1);
  });
  it('drops a GPS spike', () => {
    const pts = loop(500, 100);
    pts.splice(50, 0, pt(28.5, 86.92, 1000, Date.UTC(2024, 4, 1, 6) + 50 * 10_000 + 5000));
    const withSpike = computeStats(parseGpx(gpx([pts])).segments);
    const cleaned = processGpx(gpx([pts]));
    expect(withSpike.distanceKm).toBeGreaterThan(100);
    expect(cleaned.stats.distanceKm).toBeLessThan(3.3);
  });
  it('drops an out-and-back spike without timestamps', () => {
    const seg: TrackPoint[] = [
      { lat: 0, lon: 0, ele: null, time: null },
      { lat: 0, lon: 0.0001, ele: null, time: null },
      { lat: 0.5, lon: 0.0002, ele: null, time: null },
      { lat: 0, lon: 0.0003, ele: null, time: null },
    ];
    expect(clean(seg)).toHaveLength(3);
  });
  it('handles a file with no elevation', () => {
    const t = processGpx(gpx([loop(300, 60, true, () => NaN).map((s) => s.replace(/<ele>NaN<\/ele>/, ''))]));
    expect(t.stats.ascentM).toBeNull();
    expect(t.stats.maxEleM).toBeNull();
    expect(t.stats.distanceKm).toBeGreaterThan(1.8);
  });
  it('handles a file with no timestamps', () => {
    const t = processGpx(gpx([loop(300, 60, false)]));
    expect(t.stats.durationS).toBeNull();
    expect(t.stats.movingTimeS).toBeNull();
    expect(t.stats.avgSpeedKmh).toBeNull();
  });
  it('adds no distance across the gap between segments', () => {
    const a = loop(200, 40);
    const b = loop(200, 40).map((s) => s.replace(/lat="(\d+\.\d+)"/, (_, x) => `lat="${(Number(x) + 1).toFixed(7)}"`));
    const one = processGpx(gpx([a])).stats.distanceKm;
    const two = processGpx(gpx([a, b]));
    expect(two.segments).toHaveLength(2);
    expect(two.stats.distanceKm).toBeCloseTo(one * 2, 1);
  });
  it('reads waypoints and routes', () => {
    const x = `<gpx><wpt lat="1" lon="2"><ele>3000</ele><name>Camp 1</name><type>camp</type></wpt><rte><rtept lat="1" lon="2"/><rtept lat="1.01" lon="2"/></rte></gpx>`;
    const p = parseGpx(x);
    expect(p.waypoints[0]).toMatchObject({ name: 'Camp 1', type: 'camp', ele: 3000 });
    expect(p.segments).toHaveLength(1);
    expect(() => parseGpx('<kml></kml>')).toThrow();
  });
  it('parses and processes 50,000 points in under 2 seconds', () => {
    const big = gpx([loop(20_000, 50_000)]);
    const t0 = performance.now();
    const t = processGpx(big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(t.stats.points).toBeGreaterThan(49_000);
    expect(t.display[0].length).toBeLessThan(t.segments[0].length / 5);
    expect(profile(t.segments).km.length).toBeLessThanOrEqual(1600);
  });
  it('simplify keeps the ends', () => {
    const seg: TrackPoint[] = Array.from({ length: 100 }, (_, i) => ({ lat: 0, lon: i * 0.0001, ele: null, time: null }));
    const s = simplify(seg, 5);
    expect(s).toHaveLength(2);
    expect(s[1].lon).toBeCloseTo(0.0099, 6);
  });
  it('detects a summit passed within 60 m, not one 300 m away or far above a pass', () => {
    const track = processGpx(gpx([loop(1000, 720, true, () => 5000)]));
    const onTrack = { name: 'Near', lat: 27.98 + 1000 / 111_195 - 0.00054, lon: 86.92, elevation_m: 5030 };
    const far = { name: 'Far', lat: 27.98, lon: 86.92, elevation_m: 5000 };
    const above = { name: 'Above', lat: 27.98 + 1000 / 111_195, lon: 86.92, elevation_m: 6200 };
    const found = detectPeaks(track.segments, [onTrack, far, above]).map((d) => d.peak.name);
    expect(found).toEqual(['Near']);
  });
});
