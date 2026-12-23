// A league's scores as one table (WM, 11 Dec 2026): everyone in it, whether they've played or not. It goes by
// marks, then by the exact score: of two rows with the same marks the closer answers rank higher, and that row
// says "closer" (22 Dec 2026). Rows level on both share a place.
import type { BoardRow, League, Scope } from '../api/contract';
import { MARK_POINTS } from '../engine/scoring';

export type LeagueRow = {
  playerId: string;
  name: string;
  /** Place by the week (or by today), ties sharing one; null without any. */
  rank: number | null;
  /** Today's marks, out of 50; null without a post today. */
  today: number | null;
  /** Today's score doesn't count towards the week. */
  untimed: boolean;
  /** The week's marks: its days', added. */
  week: number;
  /** Placed above a row with the same marks, by the exact score. */
  closer: boolean;
  /** Days in a row with a posted Daily. */
  streak: number;
};

/** A row's marks. A server from before the marks sends none: then the exact score over 500, which can be a mark or two more. */
const marksOf = (row: BoardRow): number => row.marks ?? Math.floor(row.score / MARK_POINTS);

/** Best week first, then the best today, then by name; or today's scores first, for the one just posted. */
export const leagueTable = (league: Pick<League, 'players' | 'daily' | 'week'>, scope: Scope, by: 'week' | 'today' = 'week'): LeagueRow[] => {
  const today = new Map(league.daily[scope].rows.map((row) => [row.playerId, row]));
  const week = new Map(league.week.points.rows.map((row) => [row.playerId, row]));
  const streak = new Map(league.week.streak.rows.map((row) => [row.playerId, row.score]));
  const rows = league.players.map(({ playerId, name }) => {
    const day = today.get(playerId);
    const days = week.get(playerId);
    return {
      playerId,
      name,
      today: day ? marksOf(day) : null,
      todayExact: day?.score ?? null,
      untimed: Boolean(day?.untimed),
      week: days ? marksOf(days) : 0,
      weekExact: days?.score ?? 0,
      streak: streak.get(playerId) ?? 0,
    };
  });
  type Row = (typeof rows)[number];
  /** What the places go by: marks, then the exact score; 0 for no place (an untimed score takes none). */
  const marks = (row: Row): number => (by === 'week' ? row.week : row.untimed ? 0 : (row.today ?? 0));
  const exact = (row: Row): number => (by === 'week' ? row.weekExact : row.untimed ? 0 : (row.todayExact ?? 0));
  const has = (row: Row): boolean => (by === 'week' ? row.weekExact > 0 : row.today !== null && !row.untimed);
  const other = (row: Row): number => (by === 'week' ? (row.todayExact ?? -1) : row.weekExact);
  const level = (a: Row, b: Row): boolean => marks(a) === marks(b) && exact(a) === exact(b);
  rows.sort((a, b) => Number(has(b)) - Number(has(a)) || marks(b) - marks(a) || exact(b) - exact(a) || other(b) - other(a) || a.name.localeCompare(b.name));
  return rows.map(({ todayExact: _day, weekExact: _week, ...row }, at) => ({
    ...row,
    rank: has(rows[at]) ? rows.findIndex((r) => level(r, rows[at])) + 1 : null,
    closer: has(rows[at]) && rows.some((r) => has(r) && marks(r) === marks(rows[at]) && exact(r) < exact(rows[at])),
  }));
};

/** 1st, 2nd, 3rd, 4th, 11th, 21st … */
export const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

/** "You’re joint 2nd"; null without a place in the table. */
export const placeOf = (rows: LeagueRow[], me: string): string | null => {
  const mine = rows.find((row) => row.playerId === me);
  if (!mine || mine.rank === null) return null;
  const joint = rows.filter((row) => row.rank === mine.rank).length > 1 ? 'joint ' : '';
  return `You’re ${joint}${ordinal(mine.rank)}`;
};

/** "You’re 2nd of 3 so far today", among those with a place in the table; null without one. */
export const placeText = (rows: LeagueRow[], me: string, when: string): string | null => {
  const placed = rows.filter((row) => row.rank !== null);
  const place = placeOf(rows, me);
  if (!place) return null;
  return placed.length === 1 ? `You’re the first to post ${when}` : `${place} of ${placed.length} so far ${when}`;
};

/** At most `most` rows, with the player's own among them. */
export const rowsAround = (rows: LeagueRow[], me: string, most: number): LeagueRow[] => {
  const mine = rows.findIndex((row) => row.playerId === me);
  const start = Math.max(0, Math.min(mine - Math.floor(most / 2), rows.length - most));
  return rows.slice(start, start + most);
};
