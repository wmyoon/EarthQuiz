// What a player's finished Dailies come to: for Results' Daily part and the Daily History page. Everything is worked
// out from what the device already keeps of each (its marks and its kinds of question), so nothing new is stored and
// nothing is sent.
import type { DailyRecord } from '../store/progress';
import type { GeoScope, QuizDimension } from '../types';
import { markOf, MARK_POINTS, marksOf, scoreBand, ScoreBand } from './scoring';

export type DailyDay = {
  day: string;
  number: number;
  marks: number;
  /** Its answers are still kept, so its page can be opened (they go after DAILY_DETAIL_DAYS; the marks stay). */
  answers: boolean;
};

export type DailyFacts = {
  /** Oldest first. */
  days: DailyDay[];
  /** In marks, to the nearest one. */
  average: number;
  best: DailyDay | null;
  /** Every answer by its medal; `miss` is every one without. */
  medals: Record<ScoreBand, number>;
  /** The average mark of each kind of question met, out of MARK_MAX. */
  kinds: Array<{ kind: QuizDimension; average: number }>;
  /** How many results fell in 0 to 9, 10 to 19 … 40 to 49, and on 50. */
  tens: number[];
};

const KINDS: QuizDimension[] = ['outline', 'capital', 'population', 'area', 'location', 'chineseName'];
const mean = (values: number[]): number => (values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : 0);

export const dailyFacts = (dailies: Record<string, DailyRecord>, scope: GeoScope): DailyFacts => {
  const records = Object.values(dailies)
    .filter((r) => r.scope === scope)
    .sort((a, b) => a.day.localeCompare(b.day));
  const days = records.map((r) => ({ day: r.day, number: r.number, marks: marksOf(r.scores), answers: Boolean(r.results?.length) }));
  const medals: Record<ScoreBand, number> = { great: 0, good: 0, close: 0, miss: 0 };
  for (const score of records.flatMap((r) => r.scores)) medals[scoreBand(score)] += 1;
  const marksIn = (kind: QuizDimension): number[] => records.flatMap((r) => r.scores.filter((_, i) => r.dimensions[i] === kind).map(markOf));
  const tens = Array<number>(6).fill(0);
  for (const { marks } of days) tens[Math.min(5, Math.floor(marks / 10))] += 1;
  return {
    days,
    average: Math.round(mean(days.map((d) => d.marks))),
    best: days.reduce<DailyDay | null>((top, d) => (top && top.marks >= d.marks ? top : d), null),
    medals,
    kinds: KINDS.map((kind) => ({ kind, marks: marksIn(kind) })).filter(({ marks }) => marks.length > 0).map(({ kind, marks }) => ({ kind, average: mean(marks) })),
    tens,
  };
};

/** An average mark as it is shown, "7.9", and its medal: by the figure shown, so 7.95 reads "8.0" and is gold. */
export const shownAverage = (average: number): { text: string; band: ScoreBand } => {
  const shown = Math.round(average * 10) / 10;
  return { text: shown.toFixed(1), band: scoreBand(shown * MARK_POINTS) };
};
