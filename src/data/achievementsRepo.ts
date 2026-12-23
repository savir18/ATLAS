/** Stored unlocks. The rules decide; this only records what changed. */
import type { Result } from '../core/achievements/rules';
import { nowIso } from '../core/ids';
import { bridge, type Stmt } from './bridge';

export interface Unlocked {
  achievement_id: string;
  unlocked_at: string;
  approximate: number;
}

export async function loadUnlocked(): Promise<Unlocked[]> {
  return bridge.select<Unlocked>('SELECT achievement_id, unlocked_at, approximate FROM achievements_unlocked');
}

/** Inserts newly met rules and removes ones no longer met. Returns the ids newly unlocked. */
export async function sync(results: Map<string, Result>, current: Unlocked[]): Promise<{ added: string[]; removed: string[] }> {
  const have = new Map(current.map((u) => [u.achievement_id, u]));
  const stmts: Stmt[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const today = nowIso().slice(0, 10);
  for (const [id, r] of results) {
    const cur = have.get(id);
    if (r.met && !cur) {
      added.push(id);
      stmts.push({ sql: 'INSERT INTO achievements_unlocked(achievement_id, unlocked_at, approximate, context_json) VALUES (?1,?2,?3,?4)', params: [id, r.date ?? today, r.approximate || !r.date ? 1 : 0, JSON.stringify({ progress: r.progress, target: r.target })] });
    } else if (r.met && cur && r.date && cur.unlocked_at !== r.date && !r.approximate) {
      // Data edited: keep the unlock date in step with the qualifying event.
      stmts.push({ sql: 'UPDATE achievements_unlocked SET unlocked_at = ?2, approximate = 0 WHERE achievement_id = ?1', params: [id, r.date] });
    } else if (!r.met && cur) {
      removed.push(id);
      stmts.push({ sql: 'DELETE FROM achievements_unlocked WHERE achievement_id = ?1', params: [id] });
      stmts.push({ sql: "INSERT INTO activity_log(at, kind, detail) VALUES (?1, 'achievement_revoked', ?2)", params: [nowIso(), id] });
    }
  }
  if (stmts.length) await bridge.batch(stmts);
  return { added, removed };
}

/** Peak ids per list: bundled lists from reference data plus the user's lists. */
export async function loadListMembership(): Promise<Map<string, string[]>> {
  const m = new Map<string, string[]>();
  const rows = await bridge.select<{ list_id: string; peak_id: string }>('SELECT list_id, peak_id FROM ref.peak_list_items ORDER BY list_id, position').catch(() => []);
  const user = await bridge.select<{ list_id: string; peak_id: string }>('SELECT i.list_id, i.peak_id FROM user_peak_list_items i JOIN user_peak_lists l ON l.id = i.list_id WHERE l.deleted_at IS NULL');
  for (const r of [...rows, ...user]) {
    if (!m.has(r.list_id)) m.set(r.list_id, []);
    m.get(r.list_id)!.push(r.peak_id);
  }
  return m;
}
