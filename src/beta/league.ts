// A league's scores as a table (WM, 11 Dec 2026): everyone in it, whether they've played or not. Since 23 Dec 2026
// there are two for each of World and 中国 (board S4 of the Daily audit): today's Daily, with a medal for each answer,
// and the week, each player's best six days. Both go by marks, then by the exact score: of two rows with the same marks
// the closer answers rank higher, and that row says so. Then by the time, the quicker first: today's, or for the week the
// total over the days that count (WM, 29 Dec 2026; until then the week never went on to the time). Rows with the same time
// too share a place, shown as "1=", in the order the server sends them: who joined first, never A to Z.
import type { League, LeagueDay, LeagueSummary, LeagueWeek, Scope } from '../api/contract';

type Placed = {
  playerId: string;
  name: string;
  /** Null without a score. */
  rank: number | null;
  /** Shares its place with another row: the table shows "1=". */
  joint: boolean;
  /** The marks the places go by; null without a score. */
  marks: number | null;
  /** Placed above a row with the same marks, by the exact score. */
  closer: boolean;
  /** Placed above a row level on both, by the time. */
  quicker: boolean;
  /** Today: shown on a perfect day, and for rows only the time could settle. The week: for the latter alone. */
  seconds: number | null;
};
/** `answers`: each answer's marks. */
export type DayRow = Placed & { by: 'today'; answers: number[] | null };
/** `days`: each day's marks, Monday first, null for one not played. `dropped`: the day that doesn't count. */
export type WeekRow = Placed & { by: 'week'; days: Array<number | null>; dropped: number | null };
export type LeagueRow = DayRow | WeekRow;
export type TableBy = LeagueRow['by'];

type Score = { playerId: string; marks: number; exact: number; seconds?: number };
type Players = League['players'];

const level = (a: Score, b: Score): boolean => a.marks === b.marks && a.exact === b.exact && a.seconds === b.seconds;

/** Everyone in the league with their score, if any: best first, level ones as sent, then those without one, by name. */
const placed = <S extends Score>(players: Players, scores: S[]): Array<{ player: Players[number]; score: S | null; place: Pick<Placed, 'rank' | 'joint' | 'marks' | 'closer' | 'quicker' | 'seconds'> }> => {
  const own = new Map(scores.map((score) => [score.playerId, score]));
  const sent = new Map(scores.map((score, at) => [score.playerId, at]));
  return players
    .map((player) => ({ player, score: own.get(player.playerId) ?? null }))
    .sort((a, b) => {
      if (!a.score || !b.score) return Number(b.score !== null) - Number(a.score !== null) || a.player.name.localeCompare(b.player.name);
      return b.score.marks - a.score.marks || b.score.exact - a.score.exact || (a.score.seconds ?? Infinity) - (b.score.seconds ?? Infinity) || sent.get(a.score.playerId)! - sent.get(b.score.playerId)!;
    })
    .map(({ player, score }, _, rows) => ({
      player,
      score,
      place: {
        rank: score && rows.findIndex((row) => row.score && level(row.score, score)) + 1,
        joint: score !== null && rows.some((row) => row.score && row.score !== score && level(row.score, score)),
        marks: score && score.marks,
        closer: score !== null && rows.some((row) => row.score && row.score.marks === score.marks && row.score.exact < score.exact),
        quicker: score !== null && rows.some((row) => row.score && row.score.marks === score.marks && row.score.exact === score.exact && (row.score.seconds ?? Infinity) > (score.seconds ?? Infinity)),
        seconds: score?.seconds ?? null,
      },
    }));
};

const dayTable = (league: Pick<League, 'players' | 'today'>, scope: Scope): DayRow[] =>
  placed<LeagueDay>(league.players, league.today[scope]).map(({ player, score, place }) => ({
    by: 'today',
    ...player,
    ...place,
    answers: score?.answers ?? null,
  }));

const weekTable = (league: Pick<League, 'players' | 'week'>, scope: Scope): WeekRow[] =>
  placed<LeagueWeek>(league.players, league.week[scope]).map(({ player, score, place }) => ({
    by: 'week',
    ...player,
    ...place,
    days: score?.days ?? [],
    dropped: score?.dropped ?? null,
  }));

export const leagueTable = (league: Pick<League, 'players' | 'today' | 'week'>, scope: Scope, by: TableBy): LeagueRow[] =>
  by === 'today' ? dayTable(league, scope) : weekTable(league, scope);

/** How many have a score in the table. */
export const playedIn = (rows: LeagueRow[]): number => rows.filter((row) => row.rank !== null).length;

/** 1st, 2nd, 3rd, 4th, 11th, 21st … */
export const ordinal = (n: number): string => {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suffix}`;
};

/**
 * The result's line about its league (board S3): "4th of 6 today. Level with Tom on 17, and closer." Null without a
 * score in the table. Only the row that came out above another with the same marks says what settled it.
 */
export const placeLine = (rows: LeagueRow[], me: string): string | null => {
  const when = rows[0]?.by === 'week' ? 'this week' : 'today';
  const at = rows.findIndex((row) => row.playerId === me);
  const mine = rows[at];
  if (!mine || mine.rank === null || mine.marks === null) return null;
  const played = playedIn(rows);
  if (played === 1) return `First to finish ${when}.`;
  const place = `${mine.joint ? 'Joint ' : ''}${ordinal(mine.rank)} of ${played} ${when}.`;
  const next = mine.joint ? undefined : rows[at + 1];
  if (!next || next.marks !== mine.marks) return place;
  // The next row has the same marks: closer answers settled it, or the quicker time.
  return `${place} Level with ${next.name} on ${mine.marks}, and ${mine.quicker ? 'quicker' : 'closer'}.`;
};

/** At most `most` rows, with the player's own among them. */
export const rowsAround = <R extends LeagueRow>(rows: R[], me: string, most: number): R[] => {
  const mine = rows.findIndex((row) => row.playerId === me);
  const start = Math.max(0, Math.min(mine - Math.floor(most / 2), rows.length - most));
  return rows.slice(start, start + most);
};

/** The league shown first where there are several: the one with the most players. */
export const biggestFirst = (leagues: LeagueSummary[]): LeagueSummary[] => [...leagues].sort((a, b) => b.members - a.members);
