// A league's scores as one table (WM, 11 Dec 2026): everyone in it, whether they've played or not.
import type { League, Scope } from '../api/contract';

export type LeagueRow = {
  playerId: string;
  name: string;
  /** Place by the week's points (or today's score), ties sharing one; null without any. */
  rank: number | null;
  today: number | null;
  /** Today's score doesn't count towards the week. */
  untimed: boolean;
  week: number;
  /** Days in a row with a posted Daily. */
  streak: number;
};

/** Best week first, then the best today, then by name; or today's scores first, for the one just posted. */
export const leagueTable = (league: Pick<League, 'players' | 'daily' | 'week'>, scope: Scope, by: 'week' | 'today' = 'week'): LeagueRow[] => {
  const today = new Map(league.daily[scope].rows.map((row) => [row.playerId, row]));
  const week = new Map(league.week.points.rows.map((row) => [row.playerId, row.score]));
  const streak = new Map(league.week.streak.rows.map((row) => [row.playerId, row.score]));
  const rows = league.players.map(({ playerId, name }) => ({
    playerId,
    name,
    today: today.get(playerId)?.score ?? null,
    untimed: Boolean(today.get(playerId)?.untimed),
    week: week.get(playerId) ?? 0,
    streak: streak.get(playerId) ?? 0,
  }));
  type Row = (typeof rows)[number];
  /** What the places go by; 0 for no place (an untimed score takes none). */
  const score = (row: Row): number => (by === 'week' ? row.week : row.untimed ? 0 : (row.today ?? 0));
  const has = (row: Row): boolean => (by === 'week' ? row.week > 0 : row.today !== null && !row.untimed);
  const other = (row: Row): number => (by === 'week' ? (row.today ?? -1) : row.week);
  rows.sort((a, b) => Number(has(b)) - Number(has(a)) || score(b) - score(a) || other(b) - other(a) || a.name.localeCompare(b.name));
  return rows.map((row) => ({ ...row, rank: has(row) ? rows.findIndex((r) => score(r) === score(row)) + 1 : null }));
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
