// The beta API: leagues, made, joined, left and shown.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { normaliseCode } from '../../src/api/codes';
import { LEAGUE_MAX_MEMBERS, LEAGUES_PER_PLAYER, type League, type LeagueDay, type LeagueInvitation, type LeagueSummary, type LeagueWeek, type Scope } from '../../src/api/contract';
import { DAILY_MARKS } from '../../src/engine/dailyResult';
import { DAYS_IN_WEEK, weekOf } from '../../src/engine/leagueWeek';
import { markOf } from '../../src/engine/scoring';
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

type PostRow = { player_id: string; scope: Scope; day: string; score: number; per_question: string; tenths: number | null };

/**
 * Everyone's Dailies this week, as a league shows them. A time is sent only where it is shown: today's on a perfect day,
 * and today's or the week's total for players level on both marks and exact score, whose places it settles. `rows` are in
 * the order the players joined, which is how those who share a place are listed.
 */
const leagueScores = (rows: PostRow[], scope: Scope, monday: string, today: string): { today: LeagueDay[]; week: LeagueWeek[] } => {
  const posts = rows
    .filter((row) => row.scope === scope)
    .map((row) => {
      const answers = (JSON.parse(row.per_question) as number[]).map(markOf);
      return { playerId: row.player_id, day: row.day, exact: row.score, answers, marks: answers.reduce((sum, mark) => sum + mark, 0), tenths: row.tenths };
    });
  type Level = { playerId: string; marks: number; exact: number };
  const isLevel = (all: Level[], one: Level): boolean => all.some((other) => other.playerId !== one.playerId && other.marks === one.marks && other.exact === one.exact);
  const seconds = (tenths: number | null, shown: boolean): { seconds?: number } => (tenths !== null && shown ? { seconds: Math.round(tenths / 10) } : {});
  const now = posts.filter((post) => post.day === today);
  const dates = Array.from({ length: DAYS_IN_WEEK }, (_, at) => addDays(monday, at));
  const weeks = [...new Set(posts.map((post) => post.playerId))].map((playerId) => {
    const days = dates.map((date) => posts.find((post) => post.playerId === playerId && post.day === date) ?? null);
    const week = weekOf(days);
    // The days that count, added in tenths and rounded once; null if any of them has no time.
    const tenths = days.reduce<number | null>((sum, day, at) => (!day || at === week.dropped ? sum : sum === null || day.tenths === null ? null : sum + day.tenths), 0);
    return { tenths, week: { playerId, ...week, days: days.map((day) => day?.marks ?? null) } };
  });
  const totals = weeks.map(({ week }) => week);
  return {
    today: now.map((post) => ({
      playerId: post.playerId,
      marks: post.marks,
      exact: post.exact,
      answers: post.answers,
      ...seconds(post.tenths, post.marks >= DAILY_MARKS || isLevel(now, post)),
    })),
    week: weeks.map(({ tenths, week }) => ({ ...week, ...seconds(tenths, isLevel(totals, week)) })),
  };
};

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
  // One read for both tables and both Dailies: at most 50 players' seven days, by the scores' own key (CROSS JOIN: the
  // members first). The five answers' own times are added in tenths, as the phone adds them.
  const posts = await ctx.db
    .prepare(
      'SELECT s.player_id, s.scope, s.day, s.score, s.per_question, ' +
        "(SELECT SUM(CAST(ROUND(json_extract(answer.value, '$.seconds') * 10) AS INTEGER)) FROM json_each(s.answers) AS answer) AS tenths " +
        "FROM league_members m CROSS JOIN daily_scores s ON s.player_id = m.player_id AND s.scope IN ('world', 'china') AND s.day BETWEEN ?2 AND ?3 WHERE m.league_id = ?1 ORDER BY m.joined_at, m.player_id",
    )
    .bind(league.id, monday, today)
    .all<PostRow>();
  const shown = new Set(players.results.map((p) => p.id));
  const rows = posts.results.filter((row) => shown.has(row.player_id));
  const world = leagueScores(rows, 'world', monday, today);
  const china = leagueScores(rows, 'china', monday, today);
  return {
    code: league.code,
    name: league.name,
    members: players.results.length,
    players: players.results.map((p) => ({ playerId: p.id, name: shownName(p) })),
    day: today,
    today: { world: world.today, china: china.today },
    week: { world: world.week, china: china.week },
  };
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
  // Also from a copy the account has moved away from (one copy plays): on an iPhone a link opens in Safari, never in
  // the app on the Home Screen, so an invitation could otherwise not be accepted at all. A league is the account's,
  // not a copy's: the copy that holds it shows the league from then on.
  const player = await playerOf(ctx, true, 'allowed');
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
  // Only for a player who has agreed to the current text: since version 3 it is what a league sees that changed, and a
  // copy of the app from before then couldn't draw these tables. It says it needs updating instead.
  const player = await playerOf(ctx);
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  if (!(await isMember(ctx, league.id, player.id))) fail('not_found', "You're not in that league.");
  return json(await leagueView(ctx, league, player.id));
};
