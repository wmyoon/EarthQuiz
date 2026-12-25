// Deleting one player and everything linked to them, in one transaction. Used by Leave the beta (api/membership.ts) and by
// the reports site's Delete account (reports/src/actions.ts), so the two always remove the same things.
import type { D1Database } from './types';

export const deletePlayer = async (db: D1Database, id: string, keyHash: string): Promise<void> => {
  await db.batch([
    // Leagues this player is the last member of go too.
    db
      .prepare(
        'DELETE FROM leagues WHERE id IN (SELECT league_id FROM league_members WHERE player_id = ?1) ' +
          'AND (SELECT COUNT(*) FROM league_members m WHERE m.league_id = leagues.id) = 1',
      )
      .bind(id),
    db.prepare('UPDATE leagues SET owner_id = NULL WHERE owner_id = ?').bind(id),
    db.prepare('DELETE FROM league_members WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM events WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM unfinished_rounds WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM opens WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM visits WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM daily_starts WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM daily_scores WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM name_reports WHERE player_id = ?1 OR reporter_id = ?1').bind(id),
    db.prepare('DELETE FROM feedback WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM question_reports WHERE player_id = ?').bind(id),
    // instr, not LIKE: D1 caps LIKE patterns at 50 characters.
    db.prepare('DELETE FROM rate_counters WHERE instr(key, ?) > 0').bind(`:k:${keyHash}`),
    db.prepare('DELETE FROM players WHERE id = ?').bind(id),
  ]);
};
