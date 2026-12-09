// UTC days and weeks, as the Daily uses them (src/engine/daily.ts: the Daily rolls over at 00:00 UTC).

export const DAY_MS = 86_400_000;
/** A Daily started before midnight can still be posted until 01:00 UTC (plan: "The server re-scores the Daily"). */
export const GRACE_MS = 3_600_000;

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const dayStartMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

export const addDays = (day: string, days: number): string => utcDay(dayStartMs(day) + days * DAY_MS);

/** The days whose Daily can be started or posted now: today, plus yesterday in the first hour. */
export const openDays = (nowMs: number): string[] => {
  const today = utcDay(nowMs);
  return nowMs - dayStartMs(today) < GRACE_MS ? [today, addDays(today, -1)] : [today];
};

/** The Monday (UTC) of the week holding `day`. Weeks run Monday 00:00 UTC to Sunday. */
export const mondayOf = (day: string): string => {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(day, -weekday);
};
