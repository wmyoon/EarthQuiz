// The public boards, daily and weekly (plan: "Boards"); a league's tables are its own (server/api/leagues.ts). Each
// board is one ranked set (a SQL CTE with RANK(), so ties share a rank), read as the top 100, the row count and the
// player's own row. Hidden while PUBLIC_BOARDS_FROM is null: the week here still adds every day, both Dailies.
import type { Board, BoardRow, Scope } from '../src/api/contract';
import { MARK_POINTS } from '../src/engine/scoring';
import { shownName } from './names';
import { addDays } from './time';
import type { D1Database, D1Value } from './types';

export const BOARD_SIZE = 100;

type RankedRow = { id: string; score: number; marks: number; rank: number; name: string; name_kind: string; reported: number };

/**
 * A posted Daily's marks: each answer's exact score over 500, rounded down, then added (the app's marksOf). A post
 * is scored once and kept, so a day posted before the marks came keeps the scores it was given.
 */
const DAY_MARKS = `(SELECT COALESCE(SUM(CAST(answer.value AS INTEGER) / ${MARK_POINTS}), 0) FROM json_each(per_question) AS answer)`;
const toRow = (row: RankedRow): BoardRow => ({
  rank: row.rank,
  playerId: row.id,
  name: shownName(row),
  score: row.score,
  marks: Number(row.marks),
});

/** A ranked set: SQL selecting id, score, marks, tiebreak and rank, with its bound values. */
type Ranked = { sql: string; binds: D1Value[] };

const boardOf = async (db: D1Database, ranked: Ranked, meId: string | null): Promise<Board> => {
  // One query for the top rows, with the whole count beside each (audit P-01, 13 Dec 2026: was three, each
  // ranking the set again). The player's own row needs a second only when the board is longer than the top 100
  // and they aren't in it.
  const withRanked = `WITH ranked AS (${ranked.sql}), counted AS (SELECT ranked.*, COUNT(*) OVER () AS total FROM ranked) `;
  const rowsSql =
    withRanked +
    'SELECT r.id, r.score, r.marks, r.rank, r.total, p.name, p.name_kind, p.reported FROM counted r JOIN players p ON p.id = r.id';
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

/** Today's (or any day's) Daily board for a scope. */
export const dailyBoard = (db: D1Database, scope: Scope, day: string, meId: string | null): Promise<Board> =>
  boardOf(
    db,
    {
      sql:
        `SELECT player_id AS id, score, ${DAY_MARKS} AS marks, posted_at AS tiebreak, RANK() OVER (ORDER BY score DESC) AS rank ` +
        'FROM daily_scores WHERE scope = ? AND day = ?',
      binds: [scope, day],
    },
    meId,
  );

/** This week's points: its Dailies' scores added, both scopes. */
export const weekBoard = async (db: D1Database, monday: string, today: string, meId: string | null): Promise<Board> => {
  const sunday = addDays(monday, 6);
  if (monday > today) return { rows: [], me: null, count: 0 };
  return boardOf(
    db,
    {
      sql:
        `SELECT player_id AS id, SUM(score) AS score, SUM(${DAY_MARKS}) AS marks, MAX(posted_at) AS tiebreak, RANK() OVER (ORDER BY SUM(score) DESC) AS rank ` +
        'FROM daily_scores WHERE day BETWEEN ? AND ? GROUP BY player_id',
      binds: [monday, sunday < today ? sunday : today],
    },
    meId,
  );
};
