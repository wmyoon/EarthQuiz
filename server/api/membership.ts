// The beta API: joining and leaving the beta, the welcome text, names, and visit counts.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { VISIT_COUNT_MAX, type ClaimResponse, type MeResponse, type VisitCount } from '../../src/api/contract';
import { deletePlayer } from '../deletePlayer';
import { fail, json, readJson } from '../http';
import { checkPlayerName } from '../names';
import { utcDay } from '../time';
import { boolean, oneOf, onlyKeys, string } from '../validate';
import { randomHex, keyHashOf, findPlayer, playerOf, meOf, movedOf, refuseMoved, limit, iso, touch, countToday, bestEffort, termsVersionOf, type Ctx } from './context';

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

/** Also how a copy finds out, as it opens, that its account has moved (one copy plays): said in the answer, never a refusal. */
export const me = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const moved = movedOf(ctx.request, player);
  return json({ ...meOf(player), ...(moved ? { moved } : {}) } satisfies MeResponse);
};

/**
 * One copy plays (WM, 27 Dec 2026): the copy that asks takes the account. Made by a copy that has just imported it, and
 * by one left behind whose player chose to play there instead. One more move is counted and the copy holds the new
 * count; every other copy still sends an older one, and is told the account has moved. Like leaving, it needs only the
 * key: a file's account may have an older text to accept, which the welcome asks about next.
 */
export const claim = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  await limit(ctx, 'claim', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['home'], 'the request');
  const home = boolean(body.home, 'home');
  let moves = 0;
  try {
    const row = await ctx.db
      .prepare('UPDATE players SET moves = moves + 1, moved_at = ?, moved_home = ? WHERE id = ? RETURNING moves')
      .bind(iso(ctx.now), home ? 1 : 0, player.id)
      .first<{ moves: number }>();
    if (!row) fail('not_joined', "You're not in the beta.");
    moves = Number(row!.moves);
  } catch (error) {
    // A preview ahead of its database, which previews share with staging and which gets these columns when the change
    // is merged there: nothing is counted, so no copy is ever behind, and the import itself still works.
    if (!/no such column/i.test(error instanceof Error ? error.message : String(error))) throw error;
  }
  return json({ ...meOf(player), moves } satisfies ClaimResponse);
};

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
  // A copy left behind may give a first name, which a league's invitation asks for there (leagues.ts, joinLeague). It
  // can't change one: that is for the copy that holds the account.
  const player = await playerOf(ctx, true, 'allowed');
  if (player.name) refuseMoved(ctx, player);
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
