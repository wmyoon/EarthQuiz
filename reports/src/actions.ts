// The only things the reports site can change. Pages only read (src/data.ts).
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
