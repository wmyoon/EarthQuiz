// The beta API: leagues, made, joined, left and shown.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { normaliseCode } from '../../src/api/codes';
import { LEAGUE_MAX_MEMBERS, LEAGUES_PER_PLAYER, type League, type LeagueInvitation, type LeagueSummary } from '../../src/api/contract';
import { dailyBoard, weekBoard } from '../boards';
import { fail, json, readJson } from '../http';
import { checkCustomName, LEAGUE_NAME_MAX, shownName } from '../names';
import { addDays, mondayOf, openDays, utcDay } from '../time';
import { onlyKeys, string } from '../validate';
import { playerOf, needName, limit, iso, type Ctx } from './context';
import { optionalPlayerId } from './boards';

// ---- Leagues -------------------------------------------------------------------------------------

// Crockford's base 32: no I, L, O or U, so a code read aloud or copied by hand is unambiguous.
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const newCode = (): string => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_ALPHABET[b & 31]).join('');

/** A code as typed: case, spaces and dashes ignored; O read as 0, I and L as 1. */
export { normaliseCode };

export const codeOf = (raw: unknown): string => {
  const code = normaliseCode(string(raw, 'code', 20));
  return /^[0-9A-HJKMNP-TV-Z]{6}$/.test(code) ? code : fail('not_found', 'No league has that code.');
};

export type LeagueRow = { id: number; code: string; name: string; members: number };

export const findLeague = (ctx: Ctx, code: string): Promise<LeagueRow | null> =>
  ctx.db
    .prepare('SELECT id, code, name, (SELECT COUNT(*) FROM league_members m WHERE m.league_id = leagues.id) AS members FROM leagues WHERE code = ?')
    .bind(code)
    .first<LeagueRow>();

export const isMember = async (ctx: Ctx, leagueId: number, playerId: string): Promise<boolean> =>
  Boolean(await ctx.db.prepare('SELECT 1 AS yes FROM league_members WHERE league_id = ? AND player_id = ?').bind(leagueId, playerId).first());

export const leagueCount = async (ctx: Ctx, playerId: string): Promise<number> =>
  Number((await ctx.db.prepare('SELECT COUNT(*) AS n FROM league_members WHERE player_id = ?').bind(playerId).first<{ n: number }>())?.n ?? 0);

/**
 * A league shows the players seen in this many days, and counts only them (WM, 18 Dec 2026). An account nobody can reach
 * any more (its browser was erased, or its player moved to another) would otherwise stay on the table for a year. Nobody
 * is removed: they still hold their place towards the league's limit, and are shown again the day they play. Whoever is
 * asking always sees themself.
 */
export const LEAGUE_UNSEEN_DAYS = 30;
const seenSince = (ctx: Ctx): string => addDays(utcDay(ctx.now), -LEAGUE_UNSEEN_DAYS);

/** How many of a league's players are shown to `meId` (null: someone not in the beta, looking at an invitation). */
const shownMembers = async (ctx: Ctx, leagueId: number, meId: string | null): Promise<number> =>
  Number(
    (
      await ctx.db
        .prepare('SELECT COUNT(*) AS n FROM league_members m JOIN players p ON p.id = m.player_id WHERE m.league_id = ? AND (p.last_seen_day >= ? OR p.id = ?)')
        .bind(leagueId, seenSince(ctx), meId ?? '')
        .first<{ n: number }>()
    )?.n ?? 0,
  );

export const leagueView = async (ctx: Ctx, league: LeagueRow, playerId: string): Promise<League> => {
  const today = openDays(ctx.now)[0];
  const monday = mondayOf(today);
  const players = await ctx.db
    .prepare(
      'SELECT p.id, p.name, p.name_kind, p.reported FROM league_members m JOIN players p ON p.id = m.player_id ' +
        'WHERE m.league_id = ? AND (p.last_seen_day >= ? OR p.id = ?) ORDER BY m.joined_at, p.id',
    )
    .bind(league.id, seenSince(ctx), playerId)
    .all<{ id: string; name: string; name_kind: string; reported: number }>();
  const [world, china, points, streak] = await Promise.all([
    dailyBoard(ctx.db, 'world', today, playerId, league.id),
    dailyBoard(ctx.db, 'china', today, playerId, league.id),
    weekBoard(ctx.db, 'points', monday, today, playerId, league.id),
    weekBoard(ctx.db, 'streak', monday, today, playerId, league.id),
  ]);
  return { code: league.code, name: league.name, members: players.results.length, players: players.results.map((p) => ({ playerId: p.id, name: shownName(p) })), daily: { world, china }, week: { points, streak } };
};

export const createLeague = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  needName(player);
  await limit(ctx, 'leagueCreate', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name'], 'the request');
  const name = checkCustomName(string(body.name, 'name', 100), LEAGUE_NAME_MAX);
  const now = iso(ctx.now);
  // In one batch, each step guarded in SQL rather than checked beforehand (audit C-06, 13 Dec 2026): a code
  // already taken inserts nothing, and neither does a player at the league limit, even with requests at once.
  // The member row goes only into the league just made: this owner's, with no members yet.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newCode();
    const [made] = await ctx.db.batch([
      ctx.db
        .prepare(
          'INSERT INTO leagues (code, name, owner_id, created_at) SELECT ?1, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM league_members WHERE player_id = ?3) < ?5 ON CONFLICT (code) DO NOTHING',
        )
        .bind(code, name, player.id, now, LEAGUES_PER_PLAYER),
      ctx.db
        .prepare(
          'INSERT INTO league_members (league_id, player_id, joined_at) SELECT id, ?1, ?2 FROM leagues WHERE code = ?3 AND owner_id = ?1 AND NOT EXISTS (SELECT 1 FROM league_members m WHERE m.league_id = leagues.id)',
        )
        .bind(player.id, now, code),
    ]);
    if (!made.meta.changes) {
      if ((await leagueCount(ctx, player.id)) >= LEAGUES_PER_PLAYER) fail('too_many_leagues', `You can be in at most ${LEAGUES_PER_PLAYER} leagues.`);
      continue; // the code was taken
    }
    const league = await findLeague(ctx, code);
    if (league) return json(await leagueView(ctx, league, player.id));
  }
  return fail('server_error', "Couldn't make a league code. Please try again.");
};

export const joinLeague = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  needName(player);
  await limit(ctx, 'leagueJoin', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['code'], 'the request');
  const league = (await findLeague(ctx, codeOf(body.code))) ?? fail('not_found', 'No league has that code.');
  if (!(await isMember(ctx, league.id, player.id))) {
    // Both limits in the one INSERT, so joins at once can't pass either (audit C-06, 13 Dec 2026); a second
    // join of the same league at once inserts nothing and is already a member.
    const added = await ctx.db
      .prepare(
        'INSERT INTO league_members (league_id, player_id, joined_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM league_members WHERE league_id = ?1) < ?4 AND (SELECT COUNT(*) FROM league_members WHERE player_id = ?2) < ?5 ON CONFLICT DO NOTHING',
      )
      .bind(league.id, player.id, iso(ctx.now), LEAGUE_MAX_MEMBERS, LEAGUES_PER_PLAYER)
      .run();
    if (!added.meta.changes && !(await isMember(ctx, league.id, player.id))) {
      if ((await leagueCount(ctx, player.id)) >= LEAGUES_PER_PLAYER) fail('too_many_leagues', `You can be in at most ${LEAGUES_PER_PLAYER} leagues.`);
      fail('league_full', `That league is full (${LEAGUE_MAX_MEMBERS} players).`);
    }
  }
  return json(await leagueView(ctx, (await findLeague(ctx, league.code))!, player.id));
};

/**
 * An invite link: the league's name, for anyone with its code. Asked before joining the beta too (WM, 11 Dec 2026:
 * the invitation says which league), with no key and nothing about whoever asks.
 */
export const inviteRoute = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  await limit(ctx, 'leagueInvite');
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  const playerId = await optionalPlayerId(ctx);
  const joined = playerId !== null && (await isMember(ctx, league.id, playerId));
  const invitation: LeagueInvitation = { code: league.code, name: league.name, members: await shownMembers(ctx, league.id, playerId), joined };
  return json(invitation);
};

export const leaveLeague = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM league_members WHERE league_id = ? AND player_id = ?').bind(league.id, player.id),
    ctx.db.prepare('DELETE FROM leagues WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM league_members WHERE league_id = ?1)').bind(league.id),
  ]);
  return json({ left: true });
};

export const myLeagues = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const rows = await ctx.db
    .prepare(
      'SELECT l.code, l.name, (SELECT COUNT(*) FROM league_members x JOIN players p ON p.id = x.player_id ' +
        'WHERE x.league_id = l.id AND (p.last_seen_day >= ?1 OR p.id = ?2)) AS members ' +
        'FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE m.player_id = ?2 ORDER BY m.joined_at, l.code',
    )
    .bind(seenSince(ctx), player.id)
    .all<LeagueSummary>();
  return json({ leagues: rows.results.map((r) => ({ code: r.code, name: r.name, members: Number(r.members) })) });
};

export const leagueRoute = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  if (!(await isMember(ctx, league.id, player.id))) fail('not_found', "You're not in that league.");
  return json(await leagueView(ctx, league, player.id));
};
