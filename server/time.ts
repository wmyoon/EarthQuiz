// UTC days and weeks, as the Daily uses them (src/engine/daily.ts: the Daily rolls over at 00:00 UTC).

import { DAY_MS, mondayOf, shiftDay, utcDayOf } from '../src/lib/days';

export { DAY_MS, mondayOf };
/** A Daily started before midnight can still be posted until 01:00 UTC (plan: "The server re-scores the Daily"). */
export const GRACE_MS = 3_600_000;

export const utcDay = utcDayOf;

export const dayStartMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

export const addDays = shiftDay;

/** The days whose Daily can be started or posted now: today, plus yesterday in the first hour. */
export const openDays = (nowMs: number): string[] => {
  const today = utcDay(nowMs);
  return nowMs - dayStartMs(today) < GRACE_MS ? [today, addDays(today, -1)] : [today];
};


