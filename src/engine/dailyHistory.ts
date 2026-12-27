// What a player's finished Dailies come to, and the weeks of the calendar they stand in: for the Daily's part of
// Results. Everything is worked out from what the device already keeps of each Daily (its marks and its answers' times),
// so nothing new is stored and nothing is sent.
import { mondayOf, shiftDay, utcDayOf } from '../lib/days';
import type { DailyRecord } from '../store/progress';
import type { GeoScope } from '../types';
import { dailySeconds } from './dailyResult';
import { marksOf, scoreBand, ScoreBand } from './scoring';

export type DailyDay = {
  day: string;
  number: number;
  marks: number;
  /** Its answers are still kept, so its page can be opened (they go after DAILY_DETAIL_DAYS; the marks stay). */
  answers: boolean;
  /** How long its answers took; null where that wasn't kept. */
  seconds: number | null;
};

export type DailyFacts = {
  /** Oldest first. */
  days: DailyDay[];
  /** In marks, to the nearest one. */
  average: number;
  best: DailyDay | null;
  /** Every answer by its medal; `miss` is every one without. */
  medals: Record<ScoreBand, number>;
};

const mean = (values: number[]): number => (values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0);

export const dailyFacts = (dailies: Record<string, DailyRecord>, scope: GeoScope): DailyFacts => {
  const records = Object.values(dailies)
    .filter((r) => r.scope === scope)
    .sort((a, b) => a.day.localeCompare(b.day));
  const days = records.map((r) => ({
    day: r.day,
    number: r.number,
    marks: marksOf(r.scores),
    answers: Boolean(r.results?.length),
    seconds: dailySeconds(r),
  }));
  const medals: Record<ScoreBand, number> = { great: 0, good: 0, close: 0, miss: 0 };
  for (const score of records.flatMap((r) => r.scores)) medals[scoreBand(score)] += 1;
  return {
    days,
    average: Math.round(mean(days.map((d) => d.marks))),
    best: days.reduce<DailyDay | null>((top, d) => (top && top.marks >= d.marks ? top : d), null),
    medals,
  };
};

/** The month a day is in, as "2026-12". */
export const monthOf = (day: string): string => day.slice(0, 7);
/** The month so many months after it, or before. */
export const shiftMonth = (month: string, by: number): string => monthOf(utcDayOf(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1)));

/**
 * A month as the calendar draws it: whole weeks, Monday first, so its first and last week also hold the days of the
 * months beside it. A week with no day from `first` to `today` is left out: nothing in it could be pressed.
 */
export const calendarWeeks = (month: string, first: string, today: string): string[][] => {
  const last = utcDayOf(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0));
  const weeks: string[][] = [];
  for (let monday = mondayOf(`${month}-01`); monday <= last; monday = shiftDay(monday, 7)) {
    if (monday <= today && shiftDay(monday, 6) >= first) weeks.push(Array.from({ length: 7 }, (_, i) => shiftDay(monday, i)));
  }
  return weeks;
};
