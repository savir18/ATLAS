/** Throws random and damaged input at everything that reads a file or a typed value. Seeded, so failures repeat. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRows, guessMapping, parseCsv } from './csvImport';
import { compareFuzzy, dayCount, formatFuzzy, fuzzy, lastDay, overlaps, parseFuzzy } from './dates';
import { placesCsv, visitsCsv } from './export';
import { processGpx } from './gpx/gpx';
import { arcGeometry } from './geo/arc';
import { haversineKm } from './geo/distance';
import { gapFinder, onThisDay, yearReview } from './insights';
import { planMerge, TABLES, type AnyRow, type Bundle } from './merge';
import { buildTimeline, frameAt } from './replay';
import { computeStatus } from './status';
import { computeStats } from './stats';
import { parseTakeout } from './takeout';
import { place, visit } from './testkit';
import type { OverrideRow, PlaceRow, VisitRow } from './types';

function rng(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const NASTY = ['', ' ', '"', '""', ',', ';', '\n', '\r\n', '\t', '\u0000', '\ufeff', '0', '-1', '1e999', 'NaN', '2024-02-30', '2023-02-29', '0000-00-00', '9999-12-31', '12/13/2020', '=1+1', "'; DROP TABLE places;--", '<script>', 'São', 'दिल्ली', '東京', '🏔️', 'a'.repeat(5000), '__proto__', 'constructor'];

describe('fuzz', () => {
  it('fuzzy dates: any text gives a valid date or none, and round-trips', () => {
    const r = rng(1);
    for (let i = 0; i < 20000; i++) {
      const s = r() < 0.2 ? NASTY[Math.floor(r() * NASTY.length)] : `${Math.floor(r() * 10000)}${r() < 0.8 ? '-' + Math.floor(r() * 14) : ''}${r() < 0.6 ? '-' + Math.floor(r() * 34) : ''}`;
      const d = parseFuzzy(s);
      if (d.precision === 'unknown') expect(d.iso).toBeNull();
      else {
        expect(d.iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(new Date(`${d.iso}T00:00:00Z`).toISOString().slice(0, 10)).toBe(d.iso);
        expect(fuzzy(d.iso, d.precision)).toEqual(d);
        expect(lastDay(d)! >= d.iso!).toBe(true);
        expect(formatFuzzy(d)).not.toMatch(/undefined|NaN/);
      }
    }
  });

  it('date order and overlap are consistent', () => {
    const r = rng(2);
    const d = () => parseFuzzy(`${1990 + Math.floor(r() * 40)}${r() < 0.8 ? '-' + (1 + Math.floor(r() * 12)) : ''}`);
    for (let i = 0; i < 3000; i++) {
      const [a, b, c] = [d(), d(), d()];
      expect(Math.sign(compareFuzzy(a, b))).toBe(-Math.sign(compareFuzzy(b, a)) || 0);
      if (compareFuzzy(a, b) <= 0 && compareFuzzy(b, c) <= 0) expect(compareFuzzy(a, c)).toBeLessThanOrEqual(0);
      expect(overlaps(a, null, b, null)).toBe(overlaps(b, null, a, null));
      const n = dayCount(a, b);
      if (n !== null) expect(n).toBeGreaterThan(0);
    }
  });

  it('CSV: never throws, and quoted values survive export and re-import', () => {
    const r = rng(3);
    for (let i = 0; i < 1500; i++) {
      const text = Array.from({ length: 1 + Math.floor(r() * 8) }, () => Array.from({ length: 1 + Math.floor(r() * 6) }, () => NASTY[Math.floor(r() * NASTY.length)]).join(',')).join('\n');
      const rows = parseCsv(`Name,Latitude,Longitude,Visited\n${text}`);
      buildRows(rows, guessMapping(rows[0]), [], []);
    }
    const names = NASTY.filter((x) => x.trim() && !x.includes('\u0000') && !x.includes('\ufeff'));
    const places = names.map((name) => place({ name, lat: 1, lon: 2 }));
    const back = parseCsv(placesCsv(places, new Map()));
    const col = back[0].findIndex((h) => /name/i.test(h));
    // Spreadsheet formulas may be prefixed with an apostrophe on export; the text itself must still be there.
    names.forEach((n, i) => expect(back[i + 1][col].replace(/^'/, '')).toBe(n.replace(/^'/, '')));
    expect(visitsCsv(places.map((p) => visit({ place_id: p.id, notes: 'a,"b"\nc' })), places)).toContain('"a,""b""\nc"');
  });

  it('GPX: damaged files give a clear error or finite numbers', () => {
    const good = readFileSync('tests/fixtures/kilimanjaro.gpx', 'utf8').slice(0, 6000) + '</trkseg></trk></gpx>';
    const r = rng(4);
    let ok = 0;
    for (let i = 0; i < 400; i++) {
      let s = good;
      for (let k = 0; k < 1 + r() * 5; k++) {
        const at = Math.floor(r() * s.length);
        s = r() < 0.5 ? s.slice(0, at) + NASTY[Math.floor(r() * 24)] + s.slice(at) : s.slice(0, at) + s.slice(at + Math.floor(r() * 200));
      }
      try {
        const t = processGpx(s);
        ok++;
        for (const v of Object.values(t.stats)) if (typeof v === 'number') expect(Number.isFinite(v)).toBe(true);
        for (const seg of t.segments) for (const p of seg) expect(Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180).toBe(true);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
        expect((e as Error).name, (e as Error).stack).not.toBe('TypeError');
      }
    }
    expect(ok).toBeGreaterThan(100);
  });

  it('Google history: random JSON never breaks the reader', () => {
    const r = rng(5);
    const junk = (d: number): unknown => {
      const k = Math.floor(r() * (d > 3 ? 5 : 8));
      if (k < 3) return [null, true, 1e400, -7, 'x', 'geo:91,200', '12°, 13°'][Math.floor(r() * 7)];
      if (k < 5) return NASTY[Math.floor(r() * NASTY.length)];
      if (k === 5) return Array.from({ length: 3 }, () => junk(d + 1));
      const keys = ['semanticSegments', 'timelineObjects', 'locations', 'visit', 'placeVisit', 'topCandidate', 'placeLocation', 'latLng', 'latitudeE7', 'longitudeE7', 'timestamp', 'startTime', 'endTime', 'location', 'duration'];
      return Object.fromEntries(Array.from({ length: 4 }, () => [keys[Math.floor(r() * keys.length)], junk(d + 1)]));
    };
    for (let i = 0; i < 5000; i++) {
      try {
        for (const s of parseTakeout(junk(0))) expect(Math.abs(s.lat) <= 90 && Math.abs(s.lon) <= 180).toBe(true);
      } catch (e) {
        expect((e as Error).message).toContain('not a Google');
      }
    }
  });

  it('great circles stay on the map for any two points', () => {
    const r = rng(6);
    const pts = [[-180, 0], [180, 0], [0, 90], [0, -90], [179.9, 10], [-179.9, -10], [0, 0]];
    for (let i = 0; i < 2000; i++) {
      const p = () => (r() < 0.3 ? pts[Math.floor(r() * pts.length)] : [r() * 360 - 180, r() * 180 - 90]) as [number, number];
      const [a, b] = [p(), p()];
      for (const line of arcGeometry(a, b).coordinates)
        for (let k = 0; k < line.length; k++) {
          expect(Number.isFinite(line[k][0]) && Math.abs(line[k][0]) <= 180.0001 && Math.abs(line[k][1]) <= 90.0001).toBe(true);
          if (k) expect(Math.abs(line[k][0] - line[k - 1][0])).toBeLessThanOrEqual(180);
        }
      expect(haversineKm(a[1], a[0], b[1], b[0])).toBeCloseTo(haversineKm(b[1], b[0], a[1], a[0]), 6);
    }
  });

  it('random travel histories keep every rule that ties the numbers together', () => {
    for (let seed = 10; seed < 150; seed++) {
      const r = rng(seed);
      const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
      const countries = ['IN', 'FR', 'BR', 'JP'].map((iso2) => ({ iso2, name: iso2, continent: iso2, area_km2: 1, region_count: 3, un_member: 1, un_observer: 0, lat: 0, lon: 0 }));
      const admin1 = countries.flatMap((c) => [1, 2, 3].map((n) => ({ code: `${c.iso2}-${n}`, fid: n, iso2: c.iso2, name: '', area_km2: 1, lat: n, lon: n })));
      const places: PlaceRow[] = Array.from({ length: 30 }, (_, i) => {
        const a = pick(admin1);
        return place({ id: `p${i}`, lat: r() * 100 - 50, lon: r() * 300 - 150, country_iso2: r() < 0.9 ? a.iso2 : null, admin1_code: r() < 0.8 ? a.code : null, wishlist: r() < 0.3 ? 1 : 0, deleted_at: r() < 0.1 ? 'x' : null });
      });
      const visits: VisitRow[] = Array.from({ length: 60 }, () => {
        const precision = pick(['day', 'month', 'year', 'unknown'] as const);
        const iso = `${2015 + Math.floor(r() * 10)}-${pick(['01', '06', '12'])}-${pick(['01', '15', '28'])}`;
        const d = fuzzy(iso, precision);
        return visit({ place_id: `p${Math.floor(r() * 31)}`, start_date: d.iso, end_date: precision === 'day' && r() < 0.4 ? pick([iso, '2026-01-01', '2001-01-01']) : null, date_precision: precision, deleted_at: r() < 0.1 ? 'x' : null, companions: r() < 0.3 ? ['A'] : [] });
      });
      const overrides: OverrideRow[] = r() < 0.5 ? [{ level: 'admin1', code: pick(admin1).code, state: pick(['visited', 'not_visited', 'wishlist'] as const), note: null, updated_at: '' }] : [];
      const status = computeStatus({ places, visits, overrides, admin1, countries });
      for (const [iso, c] of status.countries) {
        const n = admin1.filter((a) => a.iso2 === iso && status.regions.get(a.code)?.status === 'visited').length;
        expect(c.regionsVisited).toBe(n);
        expect(c.regionsVisited).toBeLessThanOrEqual(c.regionsTotal);
      }
      const stats = computeStats({ status, countries, admin1, places, visits, denominator: 'all', home: null, trips: [] });
      expect(JSON.stringify(stats)).not.toContain('NaN');
      const byId = new Map(places.map((p) => [p.id, p]));
      let firsts = 0;
      for (let y = 2001; y <= 2026; y++) {
        const rv = yearReview(y, { visits, places: byId, treks: [], ascents: [], home: { lat: 0, lon: 0 } });
        expect(rv.daysAway).toBeLessThanOrEqual(366);
        expect(rv.newPlaces.length).toBeLessThanOrEqual(rv.places);
        firsts += rv.newPlaces.length;
      }
      const undated = new Set(visits.filter((v) => !v.deleted_at && !v.start_date).map((v) => v.place_id));
      const dated = new Set(visits.filter((v) => !v.deleted_at && v.start_date && byId.get(v.place_id) && !byId.get(v.place_id)!.deleted_at && !undated.has(v.place_id)).map((v) => v.place_id));
      expect(firsts).toBe(dated.size);
      onThisDay(visits, byId, '2026-06-15').forEach((m) => expect(m.yearsAgo).toBeGreaterThan(0));
      gapFinder(status, admin1, places).forEach((g) => expect(g.remaining).toBeGreaterThan(0));
      const tl = buildTimeline(visits, places);
      if (tl.events.length) expect(frameAt(tl, tl.end + 1).counters.visits).toBe(tl.events.length);
    }
  });

  it('merging random files always leaves a consistent database, and doing it twice adds nothing', () => {
    for (let seed = 100; seed < 600; seed++) {
      const r = rng(seed);
      const make = (tag: string): Bundle => {
        const id = (t: string, n: number) => (r() < 0.3 ? `shared-${t}-${n}` : `${tag}-${t}-${n}`);
        const uniq = (rows: AnyRow[]) => [...new Map(rows.map((x) => [x.id ?? JSON.stringify(x), x])).values()];
        const n = 12;
        const places = uniq(Array.from({ length: n }, (_, i) => {
          const city = Math.floor(r() * 8);
          const known = city < 4;
          return { id: id('p', i), type: 'town', name: `Town ${city}`, lat: city, lon: 1, ref_kind: known ? 'city' : null, ref_id: known ? String(city) : null, deleted_at: r() < 0.15 ? 'x' : null };
        }));
        const ref = (rows: AnyRow[]) => (r() < 0.05 ? 'nowhere' : rows[Math.floor(r() * rows.length)].id);
        const trips = uniq(Array.from({ length: 4 }, (_, i) => ({ id: id('t', i), name: `Trip ${i % 2}`, start_date: r() < 0.7 ? '2020-01-01' : null, end_date: null, deleted_at: null })));
        const visits = uniq(Array.from({ length: n }, (_, i) => ({ id: id('v', i), place_id: ref(places), trip_id: r() < 0.3 ? ref(trips) : null, start_date: `202${Math.floor(r() * 3)}-01-01`, end_date: null, date_precision: 'day', deleted_at: null })));
        const stops = uniq(Array.from({ length: 8 }, (_, i) => ({ id: id('s', i), trip_id: ref(trips), place_id: ref(places), deleted_at: null })));
        const companions = uniq([0, 1, 2].map((i) => ({ id: id('c', i), name: `Friend ${i}` })));
        return { places, trips, visits, trip_stops: stops, companions, trip_legs: uniq([{ id: id('l', 0), trip_id: ref(trips), from_stop_id: ref(stops), to_stop_id: ref(stops), deleted_at: null }]), visit_companions: [{ visit_id: ref(visits), companion_id: ref(companions) }], photos: uniq([{ id: id('ph', 0), place_id: ref(places), visit_id: ref(visits), sha256: 'z', deleted_at: null }]) };
      };
      const mine = planMerge({}, make('m')).rows; // drops rows that were broken to begin with
      const inc = make('i');
      const plan = planMerge(mine, inc);
      const all: Bundle = {};
      for (const t of TABLES) all[t] = [...(mine[t] ?? []), ...(plan.rows[t] ?? [])];
      const ids = (t: string) => new Set((all[t] ?? []).map((x) => x.id));
      for (const t of ['places', 'trips', 'visits', 'companions', 'trip_stops']) expect(ids(t).size, `${t} ids unique, seed ${seed}`).toBe(all[t]!.length);
      const links: [string, string, string][] = [['visits', 'place_id', 'places'], ['visits', 'trip_id', 'trips'], ['trip_stops', 'trip_id', 'trips'], ['trip_stops', 'place_id', 'places'], ['trip_legs', 'from_stop_id', 'trip_stops'], ['trip_legs', 'to_stop_id', 'trip_stops'], ['visit_companions', 'visit_id', 'visits'], ['visit_companions', 'companion_id', 'companions'], ['photos', 'visit_id', 'visits'], ['photos', 'place_id', 'places']];
      for (const [t, col, to] of links) for (const row of all[t] ?? []) if (row[col] != null) expect(ids(to).has(row[col]), `${t}.${col} seed ${seed}`).toBe(true);
      const again = planMerge(all, inc);
      expect(Object.values(again.rows).flat(), `second import, seed ${seed}`).toEqual([]);
    }
  });
});
