// The Daily's figures and calendar on Results (src/engine/dailyHistory.ts) and what a past Daily does and doesn't count
// for (WM, 22, 23 and 27 Dec 2026). Run by scripts/run-tests.ts.
import { agreeToDaily, mayStartDaily } from '../../src/app/dailyLink.ts';
import { parseHash, routeHash } from '../../src/app/router.ts';
import { scoreRound } from '../../src/app/scoreRound.ts';
import { utcDay } from '../../src/engine/daily.ts';
import { calendarWeeks, dailyFacts, monthOf, shiftMonth } from '../../src/engine/dailyHistory.ts';
import { ANSWER_XP, DAILY_BASE_XP } from '../../src/engine/levels.ts';
import type { RoundQuestion } from '../../src/engine/picker.ts';
import { historyNote } from '../../src/engine/results.ts';
import { shiftDay } from '../../src/lib/days.ts';
import { DailyRecord, loadDaily, loadDayStreak, loadResultsData, recordDaily, saveDailyProgress } from '../../src/store/progress.ts';
import type { QuestionResult, QuizDimension } from '../../src/types.ts';
import { TestCase, assert, assertEqual, memoryStorage } from './harness.ts';

const KINDS: QuizDimension[] = ['outline', 'capital', 'population', 'area', 'location'];
const daily = (day: string, scores: number[], more: Partial<DailyRecord> = {}): DailyRecord => ({
  scope: 'world', day, number: 1, dimensions: KINDS, unitIds: KINDS.map((_, i) => `U${i}`), scores, max: 25_000, completedAt: `${day}T10:00:00.000Z`, ...more,
});
const keyed = (records: DailyRecord[]): Record<string, DailyRecord> => Object.fromEntries(records.map((r) => [`${r.scope}:${r.day}`, r]));
const result = (finalScore: number): QuestionResult => ({ dimension: 'capital', rawScore: finalScore, finalScore, hintUsed: false, isCorrect: finalScore === 5000, guessLabel: 'x', answerLabel: 'y', feedback: '' });
const finish = (day: string, scores: number[], startedDay = day): ReturnType<typeof scoreRound> => {
  const questions = scores.map((_, i) => ({ dimension: 'capital', unit: { id: `U${i}`, name: `Place ${i}` } }) as unknown as RoundQuestion);
  saveDailyProgress('world', day, { scope: 'world', mode: 'daily', day, startedDay, questions: questions.map((q) => ({ dimension: q.dimension, unitId: q.unit.id })), index: 0, results: [], isRetry: false });
  return scoreRound({ scope: 'world', mode: 'daily', dailyDay: day, dailyNo: 1, pinTier: 'easy', pinRegion: 'all', bestKey: 'marks:daily:world' }, questions, scores.map(result), null, startedDay);
};

export const dailyHistoryTests: TestCase[] = [
  {
    name: 'The Daily on Results: the average, best and medals come from the kept scores, one map at a time',
    run: () => {
      const facts = dailyFacts(
        keyed([
          daily('2026-12-03', [5000, 5000, 5000, 5000, 5000], { results: [result(5000)] }), // 50
          daily('2026-12-01', [5000, 2500, 1500, 999, 0]), // 10 + 5 + 3 + 1 + 0 = 19
          daily('2026-12-02', [4999, 2499, 1499, 500, 499]), // 9 + 4 + 2 + 1 + 0 = 16
          daily('2026-12-02', [5000, 5000, 5000, 5000, 5000], { scope: 'china' }),
        ]),
        'world',
      );
      assertEqual(facts.days.map((d) => `${d.day} ${d.marks} ${d.answers}`).join(', '), '2026-12-01 19 false, 2026-12-02 16 false, 2026-12-03 50 true', 'oldest first, in marks; answers only where they are kept');
      assertEqual(facts.average, 28, '85 marks over 3 Dailies, to the nearest');
      assertEqual(facts.best?.day, '2026-12-03', 'best');
      assertEqual(JSON.stringify(facts.medals), JSON.stringify({ great: 7, good: 1, close: 2, miss: 5 }), 'every answer by its medal');
      const timed = daily('2026-12-04', [5000, 5000], { answers: [{ seconds: 40.2 }, { seconds: 61.5 }] as DailyRecord['answers'] });
      assertEqual(dailyFacts(keyed([timed, daily('2026-12-05', [5000, 5000])]), 'world').days.map((d) => String(d.seconds)).join(), '101.7,null', 'each day’s time, where its answers’ times were kept');
      const none = dailyFacts({}, 'world');
      assertEqual(`${none.days.length} ${none.average} ${none.best}`, '0 0 null', 'nothing played');
      assertEqual(dailyFacts(keyed([daily('2026-12-05', [5000]), daily('2026-12-02', [5000])]), 'world').best?.day, '2026-12-02', 'of two bests alike, the first to reach it');
    },
  },
  {
    name: 'The calendar: a month in whole weeks from Monday, with no week that has nothing to press',
    run: () => {
      const first = '2026-11-01'; // a Sunday
      const shown = (month: string, today: string): string => calendarWeeks(month, first, today).map((week) => `${week[0].slice(5)}..${week[6].slice(5)}`).join(' ');
      // December 2026 begins on a Tuesday: its first week opens with 30 November.
      assertEqual(shown('2026-12', '2026-12-27'), '11-30..12-06 12-07..12-13 12-14..12-20 12-21..12-27', 'up to the week today is in; the week of the 28th is not drawn');
      assertEqual(shown('2026-12', '2026-12-28'), '11-30..12-06 12-07..12-13 12-14..12-20 12-21..12-27 12-28..01-03', 'a Monday opens its week');
      assertEqual(shown('2026-12', '2027-02-10'), '11-30..12-06 12-07..12-13 12-14..12-20 12-21..12-27 12-28..01-03', 'a past month whole, its last week ending in the next');
      assertEqual(shown('2027-01', '2027-01-02'), '12-28..01-03', 'early in a month: one week, begun in the month before');
      assertEqual(shown('2026-11', '2026-12-27'), '10-26..11-01 11-02..11-08 11-09..11-15 11-16..11-22 11-23..11-29 11-30..12-06', 'the first month: the week of the first Daily, a Sunday, is its first');
      assertEqual(shown('2026-10', '2026-12-27'), '10-26..11-01', 'and the month before it has only that week');
      assertEqual(shown('2027-03', '2027-02-10'), '', 'a month still to come: nothing');
      const weeks = calendarWeeks('2028-02', first, '2028-03-31');
      assertEqual(`${weeks.length} ${weeks.every((week) => week.length === 7)} ${weeks[4][1]}`, '5 true 2028-02-29', 'a leap year’s February');
      assertEqual([monthOf('2026-12-27'), shiftMonth('2026-12', 1), shiftMonth('2027-01', -1), shiftMonth('2026-11', -11)].join(' '), '2026-12 2027-01 2026-12 2025-12', 'months, over a year’s end');
    },
  },
  {
    name: 'A past Daily pays practice XP, by its medals, and leaves the streak alone; today’s, and yesterday’s begun in time, pay the Daily’s',
    run: () => {
      const today = utcDay();
      memoryStorage();
      recordDaily(daily(shiftDay(today, -1), [5000]), shiftDay(today, -1)); // a streak of one, still alive
      const before = loadResultsData().streakDays.join();
      const past = finish(shiftDay(today, -9), [5000, 5000, 2500, 1500, 0], today);
      assertEqual(past.xp.gained, ANSWER_XP.great * 2 + ANSWER_XP.good + ANSWER_XP.close, 'as Free Practice pays');
      assertEqual(/gold/.test(past.xp.note) && !/playing|streak/.test(past.xp.note), true, `its note is practice's: ${past.xp.note}`);
      assertEqual(loadResultsData().streakDays.join(), before, 'no day added to the streak');
      assertEqual(loadDayStreak(), 1, 'the streak as it was');
      assert(Boolean(loadDaily('world', shiftDay(today, -9))), 'kept as that day’s Daily');
      const todays = finish(today, [5000, 5000, 2500, 1500, 0]);
      assert(todays.xp.gained > DAILY_BASE_XP, 'today’s pays the Daily’s');
      assertEqual(todays.streak, 2, 'and counts');
      memoryStorage();
      const late = finish(shiftDay(today, -1), [0, 0, 0, 0, 0]);
      assertEqual(late.xp.gained >= DAILY_BASE_XP, true, 'yesterday’s, begun before midnight UTC, still counts');
      memoryStorage();
      assertEqual(finish(shiftDay(today, -1), [0, 0, 0, 0, 0], today).xp.gained, 0, 'yesterday’s, begun today, is a past one');
    },
  },
  {
    name: 'A link ending in /play starts only today’s Daily, one already begun, or a past one said yes to',
    run: () => {
      memoryStorage();
      const today = '2026-12-20';
      assertEqual(mayStartDaily('world', today, today), true, 'today');
      assertEqual(mayStartDaily('world', '2026-12-02', today), false, 'a past day: its window first');
      agreeToDaily('world', '2026-12-02');
      assertEqual(mayStartDaily('world', '2026-12-02', today), true, 'said yes to');
      assertEqual(mayStartDaily('china', '2026-12-02', today), false, 'that map only');
      finish('2026-12-04', [0, 0, 0, 0, 0]);
      assertEqual(mayStartDaily('world', '2026-12-04', today), true, 'finished: it shows its result');
      saveDailyProgress('world', '2026-12-05', { scope: 'world', mode: 'daily', day: '2026-12-05', startedDay: '2026-12-05', questions: [{ dimension: 'capital', unitId: 'FRA' }], index: 0, results: [], isRetry: false });
      assertEqual(mayStartDaily('world', '2026-12-05', today), true, 'begun');
    },
  },
  {
    name: 'Daily History’s old address opens Results at the Daily, and the list of rounds names a Daily from before #1 by its date',
    run: () => {
      for (const scope of ['world', 'china']) assertEqual(routeHash(parseHash(`#/daily-history/${scope}`)), `#/results/${scope}/daily`, scope);
      assertEqual(routeHash(parseHash('#/daily-history')), '#/results/world/daily', 'bare');
      for (const part of ['daily', 'level', 'streak']) assertEqual(routeHash(parseHash(`#/results/china/${part}`)), `#/results/china/${part}`, `Results at its ${part}`);
      assertEqual(routeHash(parseHash('#/results/world/history')), '#/results/world', 'no such part: the top of the page');
      const row = (note: string, mode: 'daily' | 'pinpoint' = 'daily'): string => historyNote({ at: '', scope: 'world', mode, score: 0, xp: 0, note });
      assertEqual(row('Daily #7'), 'Daily #7', 'as it was');
      assertEqual(row('Daily #0'), 'Daily preview 30 Nov', 'the day before #1');
      assertEqual(row('Daily #-29'), 'Daily preview 1 Nov', 'the first of all');
      assertEqual(row('Easy', 'pinpoint'), 'Easy', 'other games');
    },
  },
];
