// Adds districts to reference.sqlite (names, region links, lookup polygons) and writes their vector tiles.
// Usage: node build_districts.mjs <snapshot dir> <assets dir> <build dir>
import { createWriteStream, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { gunzipSync, gzipSync } from 'node:zlib';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import GeoJSONVT from 'geojson-vt';
import vtpbf from 'vt-pbf';

const [snap, assets, build] = process.argv.slice(2);
const MINZ = 4;
const MAXZ = 8;
mkdirSync(build, { recursive: true });
const sources = JSON.parse(readFileSync(`${snap}/districts-sources.json`, 'utf8'));
const db = new DatabaseSync(`${assets}/reference.sqlite`);
db.exec(`PRAGMA journal_mode = OFF;
DROP TABLE IF EXISTS districts; DROP TABLE IF EXISTS district_geom; DROP TABLE IF EXISTS district_rtree;
CREATE TABLE districts (fid INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, iso2 TEXT NOT NULL, admin1_code TEXT, name TEXT NOT NULL);
CREATE TABLE district_geom (fid INTEGER PRIMARY KEY, shape TEXT NOT NULL);
CREATE VIRTUAL TABLE district_rtree USING rtree(fid, minx, maxx, miny, maxy);`);

const iso2 = new Map(db.prepare('SELECT iso3, adm0_a3, iso2 FROM countries').all().flatMap((r) => [[r.iso3, r.iso2], [r.adm0_a3, r.iso2]]));
const near = db.prepare("SELECT g.fid, g.code, g.iso2 FROM admin_rtree r JOIN admin_geom g ON g.fid = r.fid WHERE g.level = 'admin1' AND r.minx <= ?1 AND r.maxx >= ?1 AND r.miny <= ?2 AND r.maxy >= ?2");
const geomOf = db.prepare('SELECT geojson FROM admin_geom WHERE fid = ?');
const cache = new Map();
function region(pt, iso) {
  for (const r of near.all(...pt)) {
    if (r.iso2 !== iso) continue;
    if (!cache.has(r.fid)) cache.set(r.fid, JSON.parse(geomOf.get(r.fid).geojson));
    if (booleanPointInPolygon(pt, cache.get(r.fid))) return r.code;
  }
  return null;
}

// Same format as src/core/geo/shape.ts.
const STEP = 1e4;
function encodeShape(g) {
  let out = '';
  const put = (v) => {
    let n = v < 0 ? ~(v << 1) : v << 1;
    while (n >= 32) {
      out += String.fromCharCode((32 | (n & 31)) + 63);
      n >>= 5;
    }
    out += String.fromCharCode(n + 63);
  };
  for (const poly of g.coordinates) {
    for (const ring of poly) {
      let [px, py] = [0, 0];
      for (const [lon, lat] of ring) {
        const [x, y] = [Math.round(lon * STEP), Math.round(lat * STEP)];
        put(x - px);
        put(y - py);
        [px, py] = [x, y];
      }
      out += ' ';
    }
    out += '\n';
  }
  return out;
}

/** A point inside the largest part: the middle of the widest stretch across its centre line. */
function inside(polys) {
  let best = polys[0];
  let bestA = -1;
  for (const p of polys) {
    let a = 0;
    for (let i = 1; i < p[0].length; i++) a += p[0][i - 1][0] * p[0][i][1] - p[0][i][0] * p[0][i - 1][1];
    if (Math.abs(a) > bestA) [best, bestA] = [p, Math.abs(a)];
  }
  const ys = best[0].map((c) => c[1]);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 1e-7;
  const xs = [];
  for (const ring of best)
    for (let i = 1; i < ring.length; i++) {
      const [a, b] = [ring[i - 1], ring[i]];
      if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
  xs.sort((a, b) => a - b);
  let mid = best[0][0];
  let width = -1;
  for (let i = 1; i < xs.length; i += 2) if (xs[i] - xs[i - 1] > width) [mid, width] = [[(xs[i] + xs[i - 1]) / 2, y], xs[i] - xs[i - 1]];
  return mid;
}

const insD = db.prepare('INSERT INTO districts VALUES (?,?,?,?,?)');
const insG = db.prepare('INSERT INTO district_geom VALUES (?,?)');
const insR = db.prepare('INSERT INTO district_rtree VALUES (?,?,?,?,?)');
const features = [];
const boxes = [];
const seen = new Map();
let fid = 500000;
let linked = 0;
db.exec('BEGIN');
for (const line of gunzipSync(readFileSync(`${snap}/districts.ndjson.gz`)).toString('utf8').split('\n')) {
  if (!line) continue;
  const { p, g } = JSON.parse(line);
  const iso = iso2.get(p.iso3);
  if (!iso) continue;
  const polys = (g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : g.type === 'GeometryCollection' ? g.geometries.flatMap((x) => (x.type === 'Polygon' ? [x.coordinates] : x.type === 'MultiPolygon' ? x.coordinates : [])) : []).filter((q) => q[0]?.length >= 4);
  if (!polys.length) continue;
  // Sources write some names in capitals only.
  let name = p.name.replace(/\s+/g, ' ').trim();
  if (!name || /^\d+$/.test(name)) continue;
  if (name.length > 3 && name === name.toLocaleUpperCase() && name !== name.toLocaleLowerCase()) name = name.toLocaleLowerCase().replace(/(^|[\s\-(/.'])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase());
  // Codes follow the name, so they survive a refresh of the source; repeats get a number.
  const stem = `${iso}:${name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-')}`;
  const n = (seen.get(stem) ?? 0) + 1;
  seen.set(stem, n);
  const code = n === 1 ? stem : `${stem}~${n}`;
  const id = ++fid;
  const geometry = { type: 'MultiPolygon', coordinates: polys };
  let [x0, y0, x1, y1] = [180, 90, -180, -90];
  for (const q of polys) for (const [x, y] of q[0]) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
  // Small islands and coastal strips can fall outside the simplified regions: ask the outline instead.
  let a1 = region(inside(polys), iso);
  if (!a1) {
    const votes = new Map();
    const pts = polys.flatMap((q) => q[0]);
    for (let i = 0; i < pts.length; i += Math.max(1, Math.floor(pts.length / 60))) {
      const r = region(pts[i], iso);
      if (r) votes.set(r, (votes.get(r) ?? 0) + 1);
    }
    a1 = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  if (a1) linked++;
  insD.run(id, code, iso, a1, name);
  insG.run(id, encodeShape(geometry));
  insR.run(id, x0, x1, y0, y1);
  features.push({ type: 'Feature', id, properties: { code, name, iso2: iso }, geometry });
  boxes.push([x0, y0, x1, y1]);
}
const meta = db.prepare('INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)');
meta.run('districts_version', `gb-${sources.used.length}-${features.length}`);
db.exec('COMMIT');
db.exec('CREATE INDEX districts_iso2 ON districts(iso2, admin1_code); ANALYZE; VACUUM;');
db.close();
console.log(`${features.length} districts, ${linked} linked to a region`);

// ---------- tiles ----------
const index = new GeoJSONVT({ type: 'FeatureCollection', features }, { maxZoom: MAXZ, indexMaxZoom: 5, indexMaxPoints: 0, tolerance: 2, extent: 4096, buffer: 32 });
const out = createWriteStream(`${build}/districts.tiles`);
const tx = (lon, n) => Math.max(0, Math.min(n - 1, Math.floor(((lon + 180) / 360) * n)));
const ty = (lat, n) => Math.max(0, Math.min(n - 1, Math.floor(((1 - Math.asinh(Math.tan((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180)) / Math.PI) / 2) * n)));
let count = 0;
let bytes = 0;
for (let z = MINZ; z <= MAXZ; z++) {
  const n = 2 ** z;
  const want = new Set();
  for (const [x0, y0, x1, y1] of boxes) for (let x = tx(x0, n); x <= tx(x1, n); x++) for (let y = ty(y1, n); y <= ty(y0, n); y++) want.add(x * n + y);
  for (const k of want) {
    const [x, y] = [Math.floor(k / n), k % n];
    const tile = index.getTile(z, x, y);
    if (!tile?.features.length) continue;
    const data = gzipSync(vtpbf.fromGeojsonVt({ districts: tile }, { version: 2 }), { level: 9 });
    const head = Buffer.alloc(13);
    head.writeUInt8(z, 0);
    head.writeUInt32LE(x, 1);
    head.writeUInt32LE(y, 5);
    head.writeUInt32LE(data.length, 9);
    out.write(head);
    out.write(data);
    count++;
    bytes += data.length;
  }
}
await new Promise((ok) => out.end(ok));
console.log(`${count} tiles, ${Math.round(bytes / 1e6)} MB`);

const lines = ['Districts: geoBoundaries (William & Mary geoLab), www.geoboundaries.org.', 'Simplified and combined for Atlas. Each country keeps the licence of its own source:', ''];
for (const s of sources.used) lines.push(`${s.iso3} ${s.name} (${s.year}): ${s.source}. ${s.licence}. ${s.licence_url ?? ''}`.trim());
lines.push('', 'The combined database is offered under the Open Database License 1.0 (opendatacommons.org/licenses/odbl).');
mkdirSync(`${assets}/licenses`, { recursive: true });
writeFileSync(`${assets}/licenses/DISTRICTS.txt`, `${lines.join('\n')}\n`);
