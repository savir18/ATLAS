/**
 * The browser-only build: the same commands the Rust core offers, over SQLite compiled to
 * WebAssembly. Everything the user enters stays in this browser (IndexedDB). Files are read
 * only from the site the page itself came from.
 */
import initSqlite, { type Database, type SqlValue as WasmValue, type Sqlite3Static } from '@sqlite.org/sqlite-wasm';
import { assetBase, type ExecResult, type SqlValue, type Stmt } from '../data/bridge';
import { route, type Part } from './parts';

const MIGRATIONS = Object.entries(import.meta.glob('../../migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>)
  .map(([path, sql]) => ({ name: path.split('/').pop()!.replace('.sql', ''), sql }))
  .sort((a, b) => a.name.localeCompare(b.name))
  .map((m) => ({ ...m, version: Number(m.name.slice(0, 4)) }));

const demo = new URLSearchParams(location.search).has('demo');
const KEY = demo ? 'demo.sqlite' : 'atlas.sqlite';

// ---------- keeping the file in the browser ----------
function idb<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((ok, no) => {
    const open = indexedDB.open('atlas', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('files');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('files', mode);
      const req = run(tx.objectStore('files'));
      tx.oncomplete = () => {
        open.result.close();
        ok(req.result);
      };
      tx.onerror = tx.onabort = () => {
        open.result.close();
        no(tx.error ?? req.error);
      };
    };
  });
}

/** One tab at a time: two would overwrite each other's file. */
function claimTab(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((ok) => {
    void navigator.locks.request(`atlas:${KEY}`, { ifAvailable: true }, (lock) => {
      ok(!!lock);
      return lock ? new Promise(() => {}) : undefined;
    });
  });
}

export async function gunzip(res: Response, onProgress: (share: number) => void): Promise<Uint8Array> {
  if (!res.ok || !res.body) throw new Error(`could not load ${res.url} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  let seen = 0;
  const counted = res.body.pipeThrough(
    new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
      transform(chunk, c) {
        seen += chunk.length;
        if (total) onProgress(Math.min(1, seen / total));
        c.enqueue(chunk);
      },
    }),
  );
  return new Uint8Array(await new Response(counted.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

export class WebDb {
  constructor(readonly db: Database) {}
  select(sql: string, params: SqlValue[]): Record<string, unknown>[] {
    const rows = this.db.exec({ sql, bind: params.length ? params : undefined, rowMode: 'object', returnValue: 'resultRows' }) as Record<string, WasmValue>[];
    for (const r of rows) for (const k in r) if (r[k] instanceof Uint8Array) r[k] = (r[k] as Uint8Array).length;
    return rows;
  }
  execute(sql: string, params: SqlValue[]): ExecResult {
    this.db.exec({ sql, bind: params.length ? params : undefined });
    return { changes: this.db.changes(), last_insert_rowid: Number(this.db.selectValue('SELECT last_insert_rowid()') ?? 0) };
  }
  batch(stmts: Stmt[]): ExecResult[] {
    return this.db.transaction(() => stmts.map((s) => this.execute(s.sql, s.params ?? [])));
  }
}

export function migrate(db: Database): number {
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL, checksum TEXT NOT NULL)');
  const now = Number(db.selectValue('SELECT COALESCE(MAX(version),0) FROM schema_migrations'));
  if (now > MIGRATIONS[MIGRATIONS.length - 1].version) throw new Error('this data was saved by a newer version of Atlas');
  for (const m of MIGRATIONS)
    if (m.version > now)
      db.transaction(() => {
        db.exec(m.sql);
        db.exec({ sql: "INSERT INTO schema_migrations(version,name,applied_at,checksum) VALUES (?1,?2,datetime('now'),'web')", bind: [m.version, m.name] });
      });
  return MIGRATIONS[MIGRATIONS.length - 1].version;
}

/** Puts a database file from memory under a schema name of an open connection. */
export function loadInto(s: Sqlite3Static, db: Database, schema: string, bytes: Uint8Array): void {
  const p = s.wasm.allocFromTypedArray(bytes);
  const rc = s.capi.sqlite3_deserialize(db.pointer!, schema, p, bytes.length, bytes.length, s.capi.SQLITE_DESERIALIZE_FREEONCLOSE | s.capi.SQLITE_DESERIALIZE_RESIZEABLE);
  if (rc) throw new Error(`could not open the ${schema} data (code ${rc})`);
}

let ready: Promise<{ s: Sqlite3Static; w: WebDb; version: number }> | null = null;
let dirty = false;
let saving: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | undefined;
const progress = (share: number) => dispatchEvent(new CustomEvent('atlas-load', { detail: share }));

async function start() {
  if (!(await claimTab())) throw new Error('Atlas is already open in another tab. Close that tab, then reload this one.');
  const s = await initSqlite();
  const [saved, ref] = await Promise.all([idb<Uint8Array | undefined>('readonly', (f) => f.get(KEY)), fetch(`${assetBase()}/reference.sqlite.gz`).then((r) => gunzip(r, progress))]);
  const db = new s.oo1.DB(':memory:');
  if (saved?.length) loadInto(s, db, 'main', saved);
  db.exec('PRAGMA foreign_keys = ON');
  const version = migrate(db);
  db.exec("ATTACH DATABASE ':memory:' AS ref");
  loadInto(s, db, 'ref', ref);
  warmUp();
  void navigator.storage?.persist?.();
  addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && void flush());
  addEventListener('pagehide', () => void flush());
  return { s, w: new WebDb(db), version };
}

const parts = new Map<Part, Promise<void>>();
/** Fetches a part of the reference data the first time something needs it. */
function part(name: Part): Promise<void> {
  let p = parts.get(name);
  if (!p) {
    p = (async () => {
      const { s, w } = await ready!;
      const bytes = await gunzip(await fetch(`${assetBase()}/reference-${name}.sqlite.gz`), () => {});
      w.db.exec(`ATTACH DATABASE ':memory:' AS ref_${name}`);
      loadInto(s, w.db, `ref_${name}`, bytes);
    })();
    p.catch(() => parts.delete(name)); // try again next time, for example when the connection is back
    parts.set(name, p);
  }
  return p;
}
async function routed(sql: string): Promise<string> {
  const r = route(sql);
  if (r.parts.length) await Promise.all(r.parts.map(part));
  return r.sql;
}
/** Soon after opening, quietly gets what adding a first place and misspelt searches need. */
function warmUp(): void {
  if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return;
  const go = () => {
    clearTimeout(latest);
    removeEventListener('atlas-drawn', go);
    void part('geom').then(() => part('search')).catch(() => {});
  };
  // After the map is drawn, so it never competes with the map for a slow connection.
  addEventListener('atlas-drawn', go);
  const latest = setTimeout(go, 60_000);
}

async function flush(): Promise<void> {
  clearTimeout(timer);
  if (!dirty || !ready) return saving;
  dirty = false;
  const { s, w } = await ready;
  const bytes = s.capi.sqlite3_js_db_export(w.db.pointer!);
  saving = saving.then(() => idb('readwrite', (f) => f.put(bytes, KEY))).then(
    () => undefined,
    (e) => {
      dirty = true;
      dispatchEvent(new CustomEvent('atlas-save-failed', { detail: String(e) }));
    },
  );
  return saving;
}

function changed(): void {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(() => void flush(), 300);
}

async function gzip(text: string): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

export async function call(cmd: string, a: Record<string, unknown>): Promise<unknown> {
  const { w, version } = await (ready ??= start());
  switch (cmd) {
    case 'db_select':
      return w.select(await routed(a.sql as string), a.params as SqlValue[]);
    case 'db_execute': {
      const r = w.execute(await routed(a.sql as string), a.params as SqlValue[]);
      changed();
      return r;
    }
    case 'db_batch': {
      const r = w.batch(await Promise.all((a.stmts as Stmt[]).map(async (x) => ({ ...x, sql: await routed(x.sql) }))));
      changed();
      return r;
    }
    case 'trek_file_save': {
      const gz = await gzip(a.text as string);
      w.db.exec({ sql: 'INSERT OR REPLACE INTO trek_files(trek_id, gpx_gzip, original_name, sha256) VALUES (?1,?2,?3,?4)', bind: [a.trekId as string, gz, a.originalName as string, a.sha256 as string] });
      changed();
      return null;
    }
    case 'trek_file_read': {
      const gz = w.db.selectValue('SELECT gpx_gzip FROM trek_files WHERE trek_id = ?1', [a.trekId as string]) as Uint8Array<ArrayBuffer> | undefined;
      return gz ? new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : null;
    }
    case 'app_info':
      return { demo, web: true, version: __APP_VERSION__, db: { user_db: '', reference_attached: true, schema_version: version, read_only: false, backup_written: null } };
    case 'web_flush':
      await flush();
      return null;
    default:
      throw new Error('This needs the desktop app.');
  }
}
