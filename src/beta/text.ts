// Plain words for the beta's screens, kept apart from the components so they can be unit-tested.
import { mondayOf } from '../lib/days';
import { normaliseCode as normaliseLeagueCode } from '../api/codes';
import { isPublicDay, type DailyPostResponse, type LeagueSummary, type Scope } from '../api/contract';
import { utcDay } from '../engine/daily';
import type { Route } from '../app/router';
import type { GeoScope } from '../types';

/** Whether the public boards are open today. While they're hidden (PUBLIC_BOARDS_FROM), leagues are all there is. */
export const boardsOpen = (): boolean => isPublicDay(utcDay());

/**
 * Where a league's way back goes: Results, whose leagues card lists them (WM, 11 Dec 2026: the Leagues page went);
 * the Leaderboards page once the public boards open.
 */
export const leaguesHome = (scope: GeoScope): Route => (boardsOpen() ? { name: 'boards', scope } : { name: 'results', scope });

/** Who sees what in a league: the data policy, an invitation, and How leagues work. */
const LEAGUE_SEEN =
  'Only people in your leagues can see your player name, your score for each of the Daily’s five answers, and your time when it’s a perfect day or settles a tie.';

/** What joining or starting a league agrees to, said where it is done. */
export const LEAGUE_SENDS = 'Your Daily score goes to your leagues as soon as you finish.';

/** What the app says about the boards, with the public ones open or hidden. */
export const boardWords = (open = boardsOpen()) =>
  open
    ? {
        title: 'Leaderboards',
        about: 'Today’s Daily, this week’s scores and leagues with friends.',
        back: 'All boards',
        open: 'Leaderboards',
        compete: 'climb the leaderboards or start a league with friends',
        seen: 'Your player name and posted Daily scores appear on leaderboards and in your leagues.',
        run: 'the leaderboards and leagues', // the data policy: what the scores are kept for
        name: 'It’s shown on the boards and in leagues. You can change it later in Settings.',
      }
    : {
        title: 'Leagues',
        about: 'Play the Daily against friends in a private league.',
        back: 'Back to Results',
        open: 'Your leagues',
        compete: 'start a league and take on your friends', // WM, 11 Dec 2026
        seen: LEAGUE_SEEN,
        run: 'leagues',
        name: 'Your leagues will see it. Keep this one or type another.',
      };

/** How leagues work (WM, 11 Dec 2026): the only place it's written, shown by ui/LeagueHelp. */
export const LEAGUE_HELP = {
  /** What an invitation says, to someone who may never have seen EarthQuiz. */
  invited: 'Every day, you and your friends answer the same five geography questions. Highest score wins.',
  title: 'How leagues work',
  about: 'Play the Daily against your friends.',
  steps: [
    'Start a league and invite friends, or join a friend’s.',
    'Play the Daily. Everyone gets the same five questions.',
    'Finish the Daily, and your score goes to all your leagues.',
  ],
  /** What the example's parts mean. */
  key: [
    ['Today', 'your score in today’s Daily, with a medal for each answer'],
    ['This week', 'your best six days added up, Monday to Sunday. World and 中国 each have a table'],
  ],
  seen: LEAGUE_SEEN,
  week: 'This week counts your best six days, Monday to Sunday. World and 中国 each have a table.',
  /** Under a league's tables (board S4 of the Daily audit): what settles a tie, and what the week counts. */
  closer: 'Level on points: the closer answers rank higher.',
  time: 'A perfect day shows its time. Of two, the quicker ranks higher.',
  total: 'Still level: the quicker total time ranks higher. The same time shares the place, shown as 1=.',
  six: 'This week: each player’s best six days count, for points and time.',
} as const;

/** An invitation to send to a friend (`url`: the league's invite link); the code too, for an app the link doesn't open. */
export const leagueInvite = (league: LeagueSummary, url: string): string => `Join my EarthQuiz league “${league.name}” (code ${league.code}):\n${url}`;

export const playerCount = (n: number): string => `${n} ${n === 1 ? 'player' : 'players'}`;

/** World or 中国, as the boards name them. */
export const boardScopeName = (scope: Scope): string => (scope === 'world' ? 'World' : '中国');

/** Over a league's table: "World today", "中国 this week". */
export const tableNote = (scope: Scope, by: 'today' | 'week'): string => `${boardScopeName(scope)} ${by === 'today' ? 'today' : 'this week'}`;

/** The line shown after posting to the public boards. */
export const postSummary = (result: DailyPostResponse, scope: Scope): string => {
  const where = `${boardScopeName(scope)} #${result.rank ?? '?'}`;
  if (result.beatPercent !== null) return `You beat ${Math.round(result.beatPercent)}% of players today (${where})`;
  return `You’re the first on today’s board (${where})`;
};

/** Where a Daily goes: the league by name, or all of them. */
export const leaguesName = (leagues: LeagueSummary[]): string => (leagues.length === 1 ? leagues[0].name : 'your leagues');

/** The result's line about its leagues: what happened to the score, and what will. */
export const SENDING_TEXT = {
  sending: 'Sending…',
  sent: (leagues: LeagueSummary[]): string => `Sent to ${leaguesName(leagues)}.`,
  waiting: 'Not sent yet: no connection. EarthQuiz will send it when you’re back online.',
  late: 'Not sent: this Daily closed at 1 am UTC. It still counts on your Results.',
} as const;

/** Monday (UTC) of the week containing `day`, as YYYY-MM-DD: the weekly boards run Monday to Sunday, UTC. */
export const weekStart = mondayOf;

/** How much of the week (Monday to Sunday, UTC) is left, today included. */
export const weekLeft = (day: string): string => {
  const left = 7 - ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7);
  return left === 1 ? 'last day this week' : `${left} days left this week`;
};

/** A league code as typed, as the server reads it (api/codes.ts), at most 6 characters for the box. */
export const normaliseCode = (input: string): string => normaliseLeagueCode(input).slice(0, 6);
