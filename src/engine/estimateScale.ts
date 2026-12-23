// The scale under an estimate's answer (WM, 23 Dec 2026, version A of the mock-ups): the true figure always in the
// middle, the stretches that earn gold, silver and bronze either side of it, and where the player's figure fell. It is
// drawn by times too big or too small, as an estimate is marked (scoring.ts), so it looks the same for every place.
import { BRONZE_MARK, ESTIMATE_EDGES, GOLD_MARK, MARK_MAX, SILVER_MARK } from './scoring';

/** How many times out an estimate may be and still win `mark`. */
const edgeOf = (mark: number): number => ESTIMATE_EDGES[MARK_MAX - mark];
/** The line ends where marks end: an estimate worth nothing is off it. */
const END = Math.log(edgeOf(1));
/** How far from the middle a figure this many times out lies, in % of the line's width. */
const reach = (times: number): number => (Math.log(times) / END) * 50;

/** Each medal's stretch, widest first, as far as it reaches either side of the middle. */
export const MEDAL_STRETCHES = [
  { band: 'close', reach: reach(edgeOf(BRONZE_MARK)) },
  { band: 'good', reach: reach(edgeOf(SILVER_MARK)) },
  { band: 'great', reach: reach(edgeOf(GOLD_MARK)) },
] as const;

/** Where a figure half or double the answer lies: the end of the bronze. */
export const HALF_AND_DOUBLE = reach(2);

export type Landing = {
  /** 0 to 100 along the line, the answer at 50. */
  at: number;
  /** Off an end of the line: too far out for a mark. */
  past?: 'low' | 'high';
};

export const landing = (guess: number, actual: number): Landing => {
  const from = (Math.log(guess / actual) / END) * 50;
  // On the very end is still on the line, whatever the arithmetic leaves behind the point.
  if (Math.abs(from) > 50 + 1e-6) return from < 0 ? { at: 0, past: 'low' } : { at: 100, past: 'high' };
  return { at: Math.min(100, Math.max(0, 50 + from)) };
};

/** The figure in "You said 120,000 km²", as the round keeps it (always in km²); null for a question skipped. */
export const figureIn = (label: string): number | null => {
  const figure = Number(/[\d,]+(?:\.\d+)?/.exec(label)?.[0].replace(/,/g, ''));
  return figure > 0 ? figure : null;
};
