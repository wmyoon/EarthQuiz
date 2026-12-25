// The only things the reports site can change: an account marked as WM's own, an account deleted, and the reports of a
// question deleted once it has been dealt with. Pages only read (src/data.ts).
import { deletePlayer } from '../../server/deletePlayer';
import type { D1Database } from '../../server/types';
import { deletable, nameOf, type Player, type Reader } from './data';

/**
 * A press of one of this site's own buttons. Access's sign-in is a cookie, so without this another website could
 * press one for WM. Browsers send Origin with every form that is posted, and the site's Referrer-Policy lets them.
 */
export const fromThisSite = (request: Request): boolean => request.headers.get('Origin') === new URL(request.url).origin;

/** Marks an account as WM's own, or not. Nothing happens if it has left the beta. */
export const setMine = async (db: D1Database, id: string, mine: boolean): Promise<void> => {
  await db.prepare('UPDATE players SET is_mine = ? WHERE id = ?').bind(mine ? 1 : 0, id).run();
};

/** Names are compared as typed, but for spaces at the ends and how an accent is encoded. */
const tidy = (name: string): string => name.normalize('NFC').trim();

/**
 * Deletes one account, exactly as Leave the beta does, if its name was typed to confirm (for one with no name yet, what
 * this site calls it: nameOf). Everything is looked up again
 * here: the page may have been open for a while, and its player may have come back. `kept`: it may not be deleted (any
 * more). It isn't counted as someone leaving.
 */
export const deleteAccount = async (db: D1Database, r: Reader, id: string, typed: string): Promise<'deleted' | 'name' | 'kept' | 'gone'> => {
  const [player] = await r.all<Pick<Player, 'id' | 'name' | 'last_seen_day' | 'is_mine'> & { key_hash: string }>('SELECT id, name, key_hash, last_seen_day, is_mine FROM players WHERE id = ?', id);
  if (!player) return 'gone';
  if (!(await deletable(r, player))) return 'kept';
  if (tidy(typed) !== tidy(nameOf(player.id, player.name))) return 'name';
  await deletePlayer(db, player.id, player.key_hash);
  return 'deleted';
};

/** A question as a report of a mistake names it: its game, its map, the place and what was asked about it. */
export type Question = { mode: string; scope: string; place: string; asking: string };

/**
 * A reported question has been dealt with: deletes the reports of it, whoever sent them, and says how many went. Only
 * those sent up to `until`, the time of the latest one the page showed: a report that has come in since hasn't been
 * read, so it stays, and its question stays listed. No record is kept that it happened.
 */
export const dealtWith = async (db: D1Database, q: Question, until: string): Promise<number> => {
  // The table is in order of account, so this reads all of it: it is small, and this is one press of a button.
  const done = await db.prepare('DELETE FROM question_reports WHERE mode = ? AND scope = ? AND place = ? AND asking = ? AND at <= ?').bind(q.mode, q.scope, q.place, q.asking, until).run();
  return done.meta.changes;
};
