// Daily, weekly and league boards (plan: "Boards"). Each board is one ranked set (a SQL CTE with
// RANK(), so ties share a rank), read as the top 100, the row count and the player's own row in one
// D1 batch. Untimed Dailies stay off the public boards and weekly points; leagues show them, flagged.
import type { Board, BoardRow, Scope, WeekBoardKind } from '../src/api/contract';
import { MARK_POINTS } from '../src/engine/scoring';
import { shownName } from './names';
import { addDays } from './time';
import type { D1Database, D1Value } from './types';

export const BOARD_SIZE = 100;

type RankedRow = { id: string; score: number; marks: number | null; untimed: number; rank: number; name: string; name_kind: string; reported: number };

/**
 * A posted Daily's marks: each answer's exact score over 500, rounded down, then added (the app's marksOf). A post
 * is scored once and kept, so a day posted before the marks came keeps the scores it was given.
 */
const DAY_MARKS = `(SELECT COALESCE(SUM(CAST(answer.value AS INTEGER) / ${MARK_POINTS}), 0) FROM json_each(per_question) AS answer)`;
/**
 * The week's rule, in one place: every day's marks added, both Dailies. (The plan's release 3 changes it to the
 * best six days, a table for each Daily.)
 */
const WEEK_MARKS = `SUM(${DAY_MARKS})`;

const toRow = (row: RankedRow): BoardRow => ({
  rank: row.rank,
  playerId: row.id,
  name: shownName(row),
  score: row.score,
  ...(row.marks === null || row.marks === undefined ? {} : { marks: Number(row.marks) }),
  ...(row.untimed ? { untimed: true } : {}),
});

/** A ranked set: SQL selecting id, score, marks (null where there are none), untimed, tiebreak and rank, with its bound values. */
type Ranked = { sql: string; binds: D1Value[] };

const boardOf = async (db: D1Database, ranked: Ranked, meId: string | null): Promise<Board> => {
  // One query for the top rows, with the whole count beside each (audit P-01, 13 Dec 2026: was three, each
  // ranking the set again). The player's own row needs a second only when the board is longer than the top 100
  // and they aren't in it.
  const withRanked = `WITH ranked AS (${ranked.sql}), counted AS (SELECT ranked.*, COUNT(*) OVER () AS total FROM ranked) `;
  const rowsSql =
    withRanked +
    'SELECT r.id, r.score, r.marks, r.untimed, r.rank, r.total, p.name, p.name_kind, p.reported FROM counted r JOIN players p ON p.id = r.id';
  const top = await db.prepare(`${rowsSql} ORDER BY r.rank, r.tiebreak, r.id LIMIT ${BOARD_SIZE}`).bind(...ranked.binds).all<RankedRow & { total: number }>();
  const rows = top.results;
  let mine = meId ? rows.find((row) => row.id === meId) : undefined;
  if (meId && !mine && rows.length === BOARD_SIZE) {
    mine = (await db.prepare(`${rowsSql} WHERE r.id = ?`).bind(...ranked.binds, meId).first<RankedRow & { total: number }>()) ?? undefined;
  }
  return {
    rows: rows.map(toRow),
    me: mine ? toRow(mine) : null,
    count: rows.length ? Number(rows[0].total) : 0,
  };
};

const inLeague = (column: string, leagueId: number | null): { sql: string; binds: D1Value[] } =>
  leagueId === null ? { sql: '', binds: [] } : { sql: ` AND ${column} IN (SELECT player_id FROM league_members WHERE league_id = ?)`, binds: [leagueId] };

/** Today's (or any day's) Daily board for a scope. Public: timed posts only. League: everyone, untimed flagged. */
export const dailyBoard = async (db: D1Database, scope: Scope, day: string, meId: string | null, leagueId: number | null = null): Promise<Board> => {
  const league = inLeague('player_id', leagueId);
  const board = await boardOf(
    db,
    {
      sql:
        `SELECT player_id AS id, score, ${DAY_MARKS} AS marks, untimed, posted_at AS tiebreak, RANK() OVER (ORDER BY score DESC) AS rank ` +
        `FROM daily_scores WHERE scope = ? AND day = ?${leagueId === null ? ' AND untimed = 0' : ''}${league.sql}`,
      binds: [scope, day, ...league.binds],
    },
    meId,
  );
  if (meId && !board.me && leagueId === null) {
    // An untimed post isn't on the public board, but the player still sees their own row, flagged.
    const own = await db
      .prepare(
        `SELECT s.score, ${DAY_MARKS.replace('per_question', 's.per_question')} AS marks, p.name, p.name_kind, p.reported, ` +
          '(SELECT COUNT(*) FROM daily_scores t WHERE t.scope = s.scope AND t.day = s.day AND t.untimed = 0 AND t.score > s.score) AS above ' +
          'FROM daily_scores s JOIN players p ON p.id = s.player_id WHERE s.player_id = ? AND s.scope = ? AND s.day = ?',
      )
      .bind(meId, scope, day)
      .first<{ score: number; marks: number; above: number; name: string; name_kind: string; reported: number }>();
    if (own) board.me = toRow({ ...own, id: meId, untimed: 1, rank: own.above + 1 });
  }
  return board;
};

/**
 * This week's boards. Points: the sum of the week's timed Dailies, both scopes. Streak: the run of
 * consecutive days with a posted Daily (any scope, timed or not), alive if the last post was on the
 * week's last day so far or the day before; each post stores the streak as of its day.
 */
export const weekBoard = async (
  db: D1Database,
  kind: WeekBoardKind,
  monday: string,
  today: string,
  meId: string | null,
  leagueId: number | null = null,
): Promise<Board> => {
  const sunday = addDays(monday, 6);
  const end = sunday < today ? sunday : today;
  if (monday > today) return { rows: [], me: null, count: 0 };
  if (kind === 'points') {
    const league = inLeague('player_id', leagueId);
    return boardOf(
      db,
      {
        sql:
          `SELECT player_id AS id, SUM(score) AS score, ${WEEK_MARKS} AS marks, 0 AS untimed, MAX(posted_at) AS tiebreak, RANK() OVER (ORDER BY SUM(score) DESC) AS rank ` +
          `FROM daily_scores WHERE day BETWEEN ? AND ? AND untimed = 0${league.sql} GROUP BY player_id`,
        binds: [monday, end, ...league.binds],
      },
      meId,
    );
  }
  const league = inLeague('s.player_id', leagueId);
  return boardOf(
    db,
    {
      sql:
        'SELECT s.player_id AS id, MAX(s.streak) AS score, NULL AS marks, 0 AS untimed, s.player_id AS tiebreak, RANK() OVER (ORDER BY MAX(s.streak) DESC) AS rank ' +
        'FROM daily_scores s JOIN (SELECT player_id, MAX(day) AS last FROM daily_scores WHERE day BETWEEN ? AND ? GROUP BY player_id) l ' +
        `ON s.player_id = l.player_id AND s.day = l.last WHERE 1 = 1${league.sql} GROUP BY s.player_id`,
      binds: [addDays(end, -1), end, ...league.binds],
    },
    meId,
  );
};
