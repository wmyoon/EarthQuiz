// UTC days as YYYY-MM-DD text, shared by the app and the server (audit M-01, 13 Dec 2026: the same few helpers
// were written out in seven files). The Daily rolls over at 00:00 UTC; weeks run Monday to Sunday, UTC.

export const DAY_MS = 86_400_000;

/** The UTC day of a moment. */
export const utcDayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** A day `by` days later (earlier when negative). */
export const shiftDay = (day: string, by: number): string => {
  const [y, m, d] = day.split('-').map(Number);
  return utcDayOf(Date.UTC(y, m - 1, d) + by * DAY_MS);
};

/** The Monday of the week holding `day`. */
export const mondayOf = (day: string): string => shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Text shaped like a day (YYYY-MM-DD); not a check that the date exists. */
export const isDayText = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
