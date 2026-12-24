/** One change event for every write. Stores, map layers and stats listen here. */
export type Table = 'places' | 'visits' | 'region_overrides' | 'settings' | 'trips' | 'treks' | 'peaks' | 'photos' | 'goals' | 'games';
type Listener = (tables: Set<Table>) => void;

const listeners = new Set<Listener>();
let pending = new Set<Table>();
let scheduled = false;

export function onChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Batches changes made in the same tick into one event. */
export function emitChange(tables: Table[]): void {
  for (const t of tables) pending.add(t);
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(() => {
    const t = pending;
    pending = new Set();
    scheduled = false;
    for (const l of listeners) l(t);
  });
}
