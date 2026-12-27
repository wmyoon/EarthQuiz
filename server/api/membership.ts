// The beta API: joining and leaving the beta, the welcome text, names, and visit counts.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { VISIT_COUNT_MAX, type VisitCount } from '../../src/api/contract';
import { deletePlayer } from '../deletePlayer';
import { fail, json, readJson } from '../http';
import { checkPlayerName } from '../names';
import { utcDay } from '../time';
import { oneOf, onlyKeys, string } from '../validate';
import { randomHex, keyHashOf, findPlayer, playerOf, meOf, limit, iso, touch, countToday, bestEffort, termsVersionOf, type Ctx } from './context';

// ---- Beta membership -----------------------------------------------------------------------------

export const join = async (ctx: Ctx): Promise<Response> => {
  const keyHash = await keyHashOf(ctx);
  await limit(ctx, 'join');
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name', 'nameKind', 'termsVersion'], 'the request');
  const termsVersion = termsVersionOf(body.termsVersion);
  // No name on joining (WM, 20 Dec 2026): it's chosen when a league is started or joined, and the reports site shows
  // the player's id until then. One that is sent (from a league's invitation, or by an older app) is taken as before.
  const { name, kind } =
    body.name === undefined && body.nameKind === undefined
      ? { name: '', kind: 'madeup' as const }
      : checkPlayerName(string(body.name, 'name', 100), oneOf(body.nameKind, ['madeup', 'own'] as const, 'nameKind'));
  const existing = await findPlayer(ctx.db, keyHash);
  // Joining twice with the same key (a retry after a lost answer) returns the same player.
  if (existing) return json(meOf(existing));
  const now = iso(ctx.now);
  const id = randomHex(8);
  // ON CONFLICT: two joins with one key at once (the app retries after a second) make one player, and the
  // later one is answered with it, not a 500 (audit C-06, 13 Dec 2026).
  const added = await ctx.db
    .prepare(
      'INSERT INTO players (id, key_hash, name, name_kind, terms_version, terms_accepted_at, created_at, last_seen_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (key_hash) DO NOTHING',
    )
    .bind(id, keyHash, name, kind, termsVersion, now, now, utcDay(ctx.now))
    .run();
  if (!added.meta.changes) {
    const other = await findPlayer(ctx.db, keyHash);
    if (other) return json(meOf(other));
    fail('server_error', "Couldn't join. Please try again.");
  }
  await bestEffort(countToday(ctx, 'joined'));
  return json(meOf({ id, name, name_kind: kind, terms_version: termsVersion }));
};

export const me = async (ctx: Ctx): Promise<Response> => json(meOf(await playerOf(ctx, false)));

export const accept = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['termsVersion'], 'the request');
  const termsVersion = termsVersionOf(body.termsVersion);
  await ctx.db.batch([
    ctx.db.prepare('UPDATE players SET terms_version = ?, terms_accepted_at = ? WHERE id = ?').bind(termsVersion, iso(ctx.now), player.id),
    touch(ctx, player.id),
  ]);
  return json(meOf({ ...player, terms_version: termsVersion }));
};

/**
 * A first name, for a player who joined without one, isn't a change: no time is kept for it, so the free change is still
 * to come. The first change after joining is free (WM, 16 Dec 2026: the name offered may have been taken by mistake). Its time is
 * kept with this after it, so the next change can follow at once, and counts. (The reports site shows the time.)
 */
const FREE = ' (free)';

export const rename = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name', 'nameKind'], 'the request');
  const { name, kind } = checkPlayerName(string(body.name, 'name', 100), oneOf(body.nameKind, ['madeup', 'own'] as const, 'nameKind'));
  if (name === player.name && kind === player.name_kind) return json(meOf(player));
  const last = player.name_changed_at;
  if (last && !last.endsWith(FREE) && last.slice(0, 10) === utcDay(ctx.now)) {
    fail('rate_limited', 'You can change your name once a day. Try again tomorrow.');
  }
  // A made-up name needs no review; a new own name of a reported player stays hidden until reviewed.
  await ctx.db
    .prepare('UPDATE players SET name = ?, name_kind = ?, name_changed_at = ?, reported = CASE WHEN ? = \'madeup\' THEN 0 ELSE reported END WHERE id = ?')
    .bind(name, kind, !player.name ? null : last ? iso(ctx.now) : iso(ctx.now) + FREE, kind, player.id)
    .run();
  return json(meOf({ ...player, name, name_kind: kind }));
};

/** Leave the beta: everything for this player, in one transaction. */
export const leave = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  await deletePlayer(ctx.db, player.id, player.keyHash);
  // That someone left, not who: a plain total for the day.
  await bestEffort(countToday(ctx, 'left'));
  return json({ deleted: true });
};

/**
 * Someone not in the beta opened the data policy, saw the join window, or chose Not now (WM, 10 Dec 2026), or came
 * by a league's invitation or a shared result:
 * one more in the day's total. No key, and deliberately no rate limit by address, as that would keep a
 * scrambled address for someone who hasn't joined; the day's total just stops at VISIT_COUNT_MAX.
 */
export const countVisit = async (ctx: Ctx, what: string): Promise<Response> => {
  if (!Object.hasOwn(VISIT_COUNT_MAX, what)) fail('not_found', 'No such API route.');
  const kind = what as VisitCount;
  try {
    const { meta } = await countToday(ctx, kind, VISIT_COUNT_MAX[kind]).run();
    return json({ counted: meta.changes > 0 });
  } catch (error) {
    // Nobody is shown an error over a count (a preview can be ahead of its database).
    console.error('Not counted:', error);
    return json({ counted: false });
  }
};
