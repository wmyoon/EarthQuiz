// The only things the reports site can change. Pages only read (src/data.ts).
import type { D1Database } from '../../server/types';

/**
 * A press of one of this site's own buttons. Access's sign-in is a cookie, so without this another website could
 * press one for WM. Browsers send Origin with every form that is posted, and the site's Referrer-Policy lets them.
 */
export const fromThisSite = (request: Request): boolean => request.headers.get('Origin') === new URL(request.url).origin;

/** Marks an account as WM's own, or not. Nothing happens if it has left the beta. */
export const setMine = async (db: D1Database, id: string, mine: boolean): Promise<void> => {
  await db.prepare('UPDATE players SET is_mine = ? WHERE id = ?').bind(mine ? 1 : 0, id).run();
};
