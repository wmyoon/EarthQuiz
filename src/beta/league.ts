// A league's scores as one table (WM, 11 Dec 2026): everyone in it, whether they've played or not.
import type { League, Scope } from '../api/contract';

export type LeagueRow = {
  playerId: string;
  name: string;
  /** Place by the week's points, ties sharing one; null before any. */
  rank: number | null;
  today: number | null;
  /** Today's score doesn't count towards the week. */
  untimed: boolean;
  week: number;
  /** Days in a row with a posted Daily. */
  streak: number;
};

/** Best week first, then the best today, then by name. */
export const leagueTable = (league: Pick<League, 'players' | 'daily' | 'week'>, scope: Scope): LeagueRow[] => {
  const today = new Map(league.daily[scope].rows.map((row) => [row.playerId, row]));
  const week = new Map(league.week.points.rows.map((row) => [row.playerId, row.score]));
  const streak = new Map(league.week.streak.rows.map((row) => [row.playerId, row.score]));
  const rows = league.players
    .map(({ playerId, name }) => ({
      playerId,
      name,
      today: today.get(playerId)?.score ?? null,
      untimed: Boolean(today.get(playerId)?.untimed),
      week: week.get(playerId) ?? 0,
      streak: streak.get(playerId) ?? 0,
    }))
    .sort((a, b) => b.week - a.week || (b.today ?? -1) - (a.today ?? -1) || a.name.localeCompare(b.name));
  return rows.map((row) => ({ ...row, rank: row.week > 0 ? rows.findIndex((other) => other.week === row.week) + 1 : null }));
};
