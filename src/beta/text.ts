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
        postTo: 'the leaderboards or a league', // the data policy: where a Daily's answers can go
        run: 'the leaderboards and leagues', // the data policy: what the scores are kept for
        name: 'It’s shown on the boards and in leagues. No need to use your real name. You can change it later in Settings.',
        freeze: 'Leaderboard stats',
      }
    : {
        title: 'Leagues',
        about: 'Play the Daily against friends in a private league.',
        back: 'Back to Results',
        open: 'Your leagues',
        compete: 'start a league and take on your friends', // WM, 11 Dec 2026
        seen: 'Only people in your leagues can see your player name and the Daily scores you post.',
        postTo: 'a league',
        run: 'leagues',
        name: 'Your leagues will see it. Keep this one or type another. No need to use your real name.',
        freeze: 'league streaks',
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
    'Post your score the same day. It goes to all your leagues.',
  ],
  /** What the example's parts mean. */
  key: [
    ['Today', 'your score in today’s Daily'],
    ['This week', 'your scores added up, World and 中国, Monday to Sunday'],
    ['🔥 4 days', 'days in a row you’ve posted'],
    ['Untimed', 'took too long, or started with no connection, so it doesn’t count towards the week'],
  ],
  seen: 'Only people in your leagues can see your player name and the scores you post.',
  /** The window's short version of the key and of who sees what (WM, 11 Dec 2026: no bigger than the welcome). */
  short: 'This week adds up your World and 中国 scores, Monday to Sunday. Only people in your leagues see your name and scores.',
} as const;

/** An invitation to send to a friend (`url`: the league's invite link); the code too, for an app the link doesn't open. */
export const leagueInvite = (league: LeagueSummary, url: string): string => `Join my EarthQuiz league “${league.name}” (code ${league.code}):\n${url}`;

export const playerCount = (n: number): string => `${n} ${n === 1 ? 'player' : 'players'}`;

/** A league's column for the day: the Daily the top bar's switch is on. */
export const todayHeading = (scope: Scope): string => `${boardScopeName(scope)} today`;

/** World or 中国, as the boards name them. */
export const boardScopeName = (scope: Scope): string => (scope === 'world' ? 'World' : '中国');

export const UNTIMED_NOTE = 'Took a while? Games that take too long don’t go on the board, so everyone’s playing the same game.';
/** Untimed because the Daily's clock never started on the server: the device was offline at question 1. */
export const OFFLINE_START_NOTE = 'No connection when you started, so this one’s off the board. Your score still counts on your Results.';

/**
 * The line shown after posting. `noStart`: this device never got a start id for the Daily (offline when
 * question 1 appeared), so an untimed result is down to that, not to taking too long.
 */
export const postSummary = (result: DailyPostResponse, scope: Scope, noStart = false): string => {
  if (result.untimed) return noStart ? OFFLINE_START_NOTE : UNTIMED_NOTE;
  const where = `${boardScopeName(scope)} #${result.rank ?? '?'}`;
  if (result.beatPercent !== null) return `You beat ${Math.round(result.beatPercent)}% of players today (${where})`;
  return `You’re the first on today’s board (${where})`;
};

/** Where a post goes: the league by name, or all of them. */
export const leaguesName = (leagues: LeagueSummary[]): string => (leagues.length === 1 ? leagues[0].name : 'your leagues');

/** The line shown after posting to leagues. Untimed scores show there, flagged, but earn no weekly points. */
export const leaguePostSummary = (result: DailyPostResponse, leagues: LeagueSummary[], noStart = false): string => {
  const posted = `Posted to ${leaguesName(leagues)}`;
  if (!result.untimed) return `${posted}.`;
  return `${posted}, but untimed (${noStart ? 'no connection when you started' : 'it took too long'}), so it doesn’t count towards weekly points.`;
};

/** Monday (UTC) of the week containing `day`, as YYYY-MM-DD: the weekly boards run Monday to Sunday, UTC. */
export const weekStart = mondayOf;

/** How much of the week (Monday to Sunday, UTC) is left, today included. */
export const weekLeft = (day: string): string => {
  const left = 7 - ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7);
  return left === 1 ? 'last day this week' : `${left} days left this week`;
};

/** A league code as typed, as the server reads it (api/codes.ts), at most 6 characters for the box. */
export const normaliseCode = (input: string): string => normaliseLeagueCode(input).slice(0, 6);
