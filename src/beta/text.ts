// Plain words for the beta's screens, kept apart from the components so they can be unit-tested.
import type { DailyPostResponse, Scope } from '../api/contract';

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

/** Monday (UTC) of the week containing `day`, as YYYY-MM-DD: the weekly boards run Monday to Sunday, UTC. */
export const weekStart = (day: string): string => {
  const ms = Date.parse(`${day}T00:00:00Z`);
  const weekday = (new Date(ms).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return new Date(ms - weekday * 86_400_000).toISOString().slice(0, 10);
};

/** A league code as typed: upper case, letters and digits only (6 characters). */
export const normaliseCode = (input: string): string => input.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
