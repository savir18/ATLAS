/**
 * The only way the UI reaches the disk. Two transports with one interface:
 * Tauri invoke in the app, HTTP to atlas-devserver in development.
 */
export type SqlValue = string | number | null | boolean;
export type Row = Record<string, SqlValue>;
export interface Stmt {
  sql: string;
  params?: SqlValue[];
}
export interface ExecResult {
  changes: number;
  last_insert_rowid: number;
}

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** True in the browser-only build made by `npm run build:web`. */
const isWeb = import.meta.env.MODE === 'web';
const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
let invokeFn: Invoke | null = null;

async function getInvoke(): Promise<Invoke> {
  if (!invokeFn) {
    const core = await import('@tauri-apps/api/core');
    invokeFn = core.invoke as Invoke;
  }
  return invokeFn;
}

async function call<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  if (isTauri) return (await getInvoke())<T>(cmd, args);
  if (import.meta.env.MODE === 'web') return (await import('../web/backend')).call(cmd, args) as Promise<T>;
  const res = await fetch(`/api/${cmd}`, { method: 'POST', body: JSON.stringify(args), headers: { 'Content-Type': 'application/json' } });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error ?? `request failed: ${res.status}`);
  return body as T;
}

export const bridge = {
  isTauri,
  isWeb,
  select<T = Row>(sql: string, params: SqlValue[] = []): Promise<T[]> {
    return call<T[]>('db_select', { sql, params });
  },
  execute(sql: string, params: SqlValue[] = []): Promise<ExecResult> {
    return call<ExecResult>('db_execute', { sql, params });
  },
  batch(stmts: Stmt[]): Promise<ExecResult[]> {
    return call<ExecResult[]>('db_batch', { stmts: stmts.map((s) => ({ sql: s.sql, params: s.params ?? [] })) });
  },
  appInfo(): Promise<Record<string, unknown>> {
    return call('app_info', {});
  },
  /** Browser build only: writes pending changes to browser storage now. */
  flush(): Promise<void> {
    return isWeb ? call('web_flush', {}) : Promise.resolve();
  },
  async writeTextFile(path: string, contents: string): Promise<void> {
    return call('write_text_file', { path, contents });
  },
  async writeBinaryFile(path: string, base64: string): Promise<void> {
    return call('write_binary_file', { path, base64 });
  },
  async readTextFile(path: string): Promise<string> {
    return call('read_text_file', { path });
  },
  saveTrekFile(trekId: string, originalName: string, sha256: string, text: string): Promise<void> {
    return call('trek_file_save', { trekId, originalName, sha256, text });
  },
  readTrekFile(trekId: string): Promise<string | null> {
    return call('trek_file_read', { trekId });
  },
  installPack(path: string): Promise<string> {
    return call('pack_install', { path });
  },
  removePack(name: string): Promise<void> {
    return call('pack_remove', { name });
  },
  async backup(path?: string, pass?: string): Promise<string> {
    return call('backup_database', { path: path ?? null, pass: pass || null });
  },
  backupRolling(dir: string | null, keep: number, pass?: string): Promise<string> {
    return call('backup_rolling', { dir, keep, pass: pass || null });
  },
  backupLast(dir: string | null): Promise<string | null> {
    return call('backup_last', { dir });
  },
  restore(path: string, pass?: string): Promise<string | null> {
    return call('restore_backup', { path, pass: pass || null });
  },
};

/** The map archives that came with the app, and the terrain among them. */
export async function mapArchives(kind: 'archives' | 'packs'): Promise<unknown[]> {
  if (import.meta.env.MODE === 'web') {
    const list = await (await import('../web/tiles')).listArchives();
    return kind === 'packs' ? list.filter((a) => a.name === 'terrain') : list;
  }
  return (await fetch(`${assetBase()}/${kind}`)).json() as Promise<unknown[]>;
}

/** Base URL for map assets: the atlas:// protocol in the app, /atlas over HTTP in development. */
export function assetBase(): string {
  // The site's data folder carries a fingerprint in its name, so that browsers can keep it for good.
  if (isWeb) return new URL(document.querySelector<HTMLMetaElement>('meta[name=atlas-data]')?.content ?? 'atlas', document.baseURI).href;
  if (!isTauri) return `${location.origin}/atlas`;
  return navigator.userAgent.includes('Windows') ? 'http://atlas.localhost' : 'atlas://localhost';
}
