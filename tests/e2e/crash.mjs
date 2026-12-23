#!/usr/bin/env node
// Power-cut test: kills the app's database process in the middle of writes, again and again, and checks
// that the file opens, is sound, and holds every change that had been confirmed. No browser needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BIN = process.env.SERVER ?? 'target/release/atlas-devserver';
const ROUNDS = Number(process.env.ROUNDS ?? 25);
const dir = mkdtempSync(join(tmpdir(), 'atlas-crash-'));
const PORT = Number(process.env.PORT ?? 8795);
const call = async (cmd, args) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api/${cmd}`, { method: 'POST', body: JSON.stringify(args) });
  const b = await r.json();
  if (!r.ok) throw new Error(b.error);
  return b;
};
const sql = (q, params = []) => call('db_select', { sql: q, params });
async function boot() {
  const p = spawn(BIN, { env: { ...process.env, ATLAS_DATA_DIR: dir, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    try { await call('app_info', {}); return p; } catch { await new Promise((r) => setTimeout(r, 50)); }
  }
  throw new Error('the server did not start');
}
const confirmed = new Set();
let killed = 0;
let halves = 0;
for (let round = 0; round < ROUNDS; round++) {
  const p = await boot();
  assert.equal((await sql('PRAGMA integrity_check'))[0].integrity_check, 'ok');
  assert.deepEqual(await sql('PRAGMA foreign_key_check'), []);
  const have = new Set((await sql('SELECT id FROM places')).map((r) => r.id));
  for (const id of confirmed) assert.ok(have.has(id), `round ${round}: a confirmed place is missing`);
  // Each batch writes a place and two visits: all three or nothing.
  const partial = await sql('SELECT p.id FROM places p LEFT JOIN visits v ON v.place_id = p.id GROUP BY p.id HAVING count(v.id) <> 2');
  halves += partial.length;
  let stop = false;
  const writers = [0, 1, 2].map(async (w) => {
    for (let i = 0; !stop; i++) {
      const id = `r${round}w${w}i${i}`;
      const visit = (n) => ({ sql: "INSERT INTO visits(id, place_id, date_precision, created_at, updated_at) VALUES (?1, ?2, 'unknown', 't', 't')", params: [`${id}v${n}`, id] });
      try {
        await call('db_batch', { stmts: [{ sql: "INSERT INTO places(id, type, name, lat, lon, created_at, updated_at) VALUES (?1, 'town', ?2, 1, 2, 't', 't')", params: [id, `Town ${'x'.repeat(200)}`] }, visit(1), visit(2)] });
        confirmed.add(id);
      } catch { return; }
    }
  });
  await new Promise((r) => setTimeout(r, 40 + Math.random() * 260));
  p.kill('SIGKILL');
  stop = true;
  killed++;
  await Promise.all(writers);
}
assert.equal(halves, 0, 'half-written changes');
console.log(`killed ${killed} times mid-write: ${confirmed.size} confirmed changes, all present; no half-written ones; file sound every time`);
