// What a finished Daily is called, and how long a perfect one took (WM, 23 Dec 2026).
import { DAILY_ROUNDS } from './daily';
import { MARK_MAX } from './scoring';

/** The most marks in a Daily: five answers out of 10. */
export const DAILY_MARKS = DAILY_ROUNDS * MARK_MAX;

/** A name for each ten marks, from 0 to 9 up to 40 to 49 (WM's words, 23 Dec 2026). */
export const RESULT_NAMES = ['Traveller', 'Explorer', 'Pathfinder', 'Navigator', 'Cartographer'] as const;

/**
 * The name of a Daily's result out of 50. A perfect 50 has none: its own line, "Perfect in 1:42", stands alone, so
 * the result never says "Perfect" twice.
 */
export const resultName = (marks: number): string | null =>
  marks >= DAILY_MARKS ? null : RESULT_NAMES[Math.floor(Math.max(0, marks) / MARK_MAX)];

/** "1:42", or "1:02:03" from an hour. */
export const stopwatch = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds));
  const pad = (n: number): string => String(n).padStart(2, '0');
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(whole % 60)}` : `${m}:${pad(whole % 60)}`;
};

/**
 * How long a Daily's answers took, added: each from its question appearing to the answer, so reading the answers
 * between questions costs nothing. Added in tenths, so the server's sum for a league is the same to the second
 * (server/api/leagues.ts). Null when the answers weren't all kept with their times.
 */
export const dailySeconds = (record: { scores: readonly number[]; answers?: ReadonlyArray<{ seconds: number }> }): number | null =>
  record.answers && record.answers.length === record.scores.length ? record.answers.reduce((tenths, answer) => tenths + Math.round(answer.seconds * 10), 0) / 10 : null;

/** A perfect day's line: "Perfect in 1:42", or "Perfect" where its time wasn't kept. */
export const perfectLine = (seconds: number | null): string => (seconds === null ? 'Perfect' : `Perfect in ${stopwatch(seconds)}`);
