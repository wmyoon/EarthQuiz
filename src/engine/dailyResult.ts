// What a finished Daily is called, and how long a perfect one took (WM, 23 Dec 2026).
import { DAILY_ROUNDS } from './daily';
import { MARK_MAX, marksOf } from './scoring';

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

const pad = (n: number): string => String(n).padStart(2, '0');

/** "1:42", or "1:02:03" from an hour. */
export const stopwatch = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds));
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  return h ? `${h}:${pad(m)}:${pad(whole % 60)}` : `${m}:${pad(whole % 60)}`;
};

/**
 * The same in at most five characters, for a day's circle on the calendar: minutes and seconds, past an hour too
 * ("62:03"). Null from 100 minutes, which wouldn't fit.
 */
export const shortStopwatch = (seconds: number): string | null => {
  const whole = Math.max(0, Math.round(seconds));
  return whole < 6000 ? `${Math.floor(whole / 60)}:${pad(whole % 60)}` : null;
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

/**
 * Whether the Daily of `day` on this map is its best so far: what its result said as it was finished ("New best!"),
 * worked out again from the days kept, for the banner to say for the rest of that day. `best` is the map's kept best,
 * in marks. True only when that best is this day's score, an earlier Daily is kept, and every earlier one scored less:
 * a first Daily sets the best quietly, and a best that is only equalled is not a new one.
 */
export const isBestDaily = (
  dailies: Readonly<Record<string, { scope: string; day: string; scores: readonly number[] }>>,
  scope: string,
  day: string,
  best: number | null,
): boolean => {
  const played = dailies[`${scope}:${day}`];
  if (!played || best === null) return false;
  const marks = marksOf(played.scores);
  if (marks !== best) return false;
  const earlier = Object.values(dailies).filter((record) => record.scope === scope && record.day < day);
  return earlier.length > 0 && earlier.every((record) => marksOf(record.scores) < marks);
};
