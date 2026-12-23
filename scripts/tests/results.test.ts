// Results (src/engine/results.ts): history, XP by day, streak facts.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { awardDailyXp, awardPracticeXp, loadStore, HISTORY_LIMIT, loadHistory, recordScoredRound, sanitizeHistory } from '../../src/store/progress.ts';
import { levelFromXp } from '../../src/engine/levels.ts';
import { combinedHistory, coveringNote, freezeNote, historyScore, nextFreezeIn, recentByDay, roundsByMode, roundsToNextLevel, streakCalendar, streakFacts, xpByDay } from '../../src/engine/results.ts';
import { TestCase, assertEqual, memoryStorage } from './harness.ts';

export const resultsTests: TestCase[] = [
  {
    name: 'Results: rounds are logged with their XP, kept to the limit, and junk is dropped',
    run: () => {
      memoryStorage();
      const at = new Date('2026-12-07T10:00:00Z');
      awardPracticeXp(18, { scope: 'world', mode: 'classic', score: 12_000, max: 25_000 }, at);
      awardPracticeXp(28, { scope: 'world', mode: 'bigger', score: 7, note: '7 in a row' }, at);
      awardPracticeXp(8, undefined, at); // no log: XP only
      const log = loadHistory();
      assertEqual(log.length, 2, 'two rounds logged');
      assertEqual(log[0].xp, 18, 'XP recorded with the round');
      assertEqual(log[1].note, '7 in a row', 'note kept');
      assertEqual(loadStore().xp, 18 + 28 + 8, 'XP counts every round');
      for (let i = 0; i < 30; i += 1) awardPracticeXp(18, undefined, at); // 594 XP today
      assertEqual(awardPracticeXp(18, undefined, at).gained, 9, 'past 600 practice XP today, a quarter');
      assertEqual(awardPracticeXp(18, undefined, new Date('2026-12-08T00:00:01Z')).gained, 18, 'full rate again the next UTC day');
      assertEqual(awardPracticeXp(18, undefined, new Date('2026-12-08T00:00:02Z'), 1925).gained, 18 + 1925, 'a chain record bonus comes on top, uncapped');
      const daily = awardDailyXp(15_000, 14, { scope: 'world', mode: 'daily', score: 15_000, max: 25_000 }, at);
      assertEqual(daily.gained, 1463, 'Daily: 975 × 1.5 at a two-week streak, outside the practice cap');
      recordScoredRound('china', [], [], 0, { scope: 'china', mode: 'choice', score: 0, max: 0 });
      assertEqual(loadHistory().length, 4, 'recordScoredRound passes the log on (after the Daily above)');
      const clean = sanitizeHistory([
        { at: 'nope', scope: 'world', mode: 'classic', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'mars', mode: 'classic', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'hotcold', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'daily', score: -5, xp: 'x', note: 'Daily #7', max: 0 },
      ])!;
      assertEqual(clean.length, 1, 'only the valid round survives');
      assertEqual(clean[0].score + clean[0].xp, 0, 'bad numbers become 0');
      assertEqual(clean[0].max, undefined, 'no max of 0');
      const many = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => ({ at: at.toISOString(), scope: 'world', mode: 'review', score: i, xp: 1 }));
      assertEqual(sanitizeHistory(many)!.length, HISTORY_LIMIT, 'capped');
      assertEqual(sanitizeHistory(many)![0].score, 5, 'oldest dropped first');
    },
  },
  {
    name: 'Results: a round is listed in the scale it was played in: marks since the games went over to them, points before (nothing old is converted)',
    run: () => {
      memoryStorage();
      const at = new Date('2026-12-24T10:00:00Z');
      // A round from before: its points, as it always read.
      awardPracticeXp(18, { scope: 'world', mode: 'classic', score: 12_000, max: 25_000 }, at);
      // Rounds since: the same points, and the marks their result showed.
      awardPracticeXp(18, { scope: 'world', mode: 'classic', score: 12_300, max: 25_000, marks: 23, outOf: 50 }, at);
      awardPracticeXp(10, { scope: 'world', mode: 'choice', score: 7, max: 10, marks: 64, outOf: 100, note: '7 of 10 right' }, at);
      awardPracticeXp(10, { scope: 'world', mode: 'choice', score: 7, max: 10, note: '7 of 10 right' }, at);
      awardPracticeXp(10, { scope: 'china', mode: 'flight', score: 2900, max: 5000, marks: 58, outOf: 100 }, at);
      awardPracticeXp(10, { scope: 'world', mode: 'flight', score: 0, max: 5000, marks: 0, outOf: 100 }, at);
      awardPracticeXp(28, { scope: 'world', mode: 'bigger', score: 7, note: '7 in a row' }, at);
      assertEqual(loadHistory().map(historyScore).join(' | '), '12,000 / 25,000 | 23 out of 50 | 64 out of 100 | 7 of 10 right | 58 out of 100 | 0 out of 100 | 7 in a row', 'each row');
      // What is kept is checked on the way back in: marks are whole, never over what they are out of, and never without it.
      const clean = sanitizeHistory([
        { at: at.toISOString(), scope: 'world', mode: 'classic', score: 12_300, max: 25_000, marks: 23, outOf: 50, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'classic', score: 1, marks: 70, outOf: 50, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'classic', score: 1, marks: 'x', outOf: 50.9, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'classic', score: 1, marks: 12, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'classic', score: 1, marks: 12, outOf: 0, xp: 1 },
      ])!;
      assertEqual(clean.map((h) => `${h.marks}/${h.outOf}`).join(' '), '23/50 50/50 0/50 undefined/undefined undefined/undefined', 'marks as kept');
      assertEqual(historyScore(clean[3]), '1', 'a row with no scale of its own reads as before');
    },
  },
  {
    name: 'Results: older Dailies join the history once; XP by day, rounds by mode, rounds to next level',
    run: () => {
      const daily = { scope: 'world' as const, day: '2026-12-02', number: 2, dimensions: [], unitIds: [], scores: [5000, 2500], max: 10_000, completedAt: '2026-12-02T09:00:00Z' };
      const logged = { at: '2026-12-03T09:00:00Z', scope: 'world' as const, mode: 'daily' as const, score: 1000, max: 25_000, xp: 10, note: 'Daily #3' };
      const dup = { ...daily, day: '2026-12-03', number: 3, completedAt: '2026-12-03T09:00:00Z' };
      const all = combinedHistory([logged], { 'world:2026-12-02': daily, 'world:2026-12-03': dup });
      assertEqual(all.length, 2, 'Daily #3 is not counted twice');
      assertEqual(all[0].note, 'Daily #2', 'older Daily first');
      assertEqual(all[0].xp, 75, 'its XP from its score');
      const byDay = xpByDay(all, 3, '2026-12-03');
      assertEqual(byDay.map((d) => d.day).join(), '2026-12-01,2026-12-02,2026-12-03', 'days, oldest first');
      assertEqual(byDay[0].xp, 0, 'a day with no rounds is 0');
      assertEqual(roundsByMode(all, 'world')[0].rounds, 2, 'two Dailies');
      assertEqual(roundsByMode(all, 'china').length, 0, 'none in China');
      assertEqual(recentByDay(all, 'world')[0].rounds[0].note, 'Daily #3', 'newest first');
      assertEqual(roundsToNextLevel(levelFromXp(0), []), null, 'no rounds, no estimate');
      assertEqual(roundsToNextLevel(levelFromXp(0), [logged, { ...logged, xp: 90 }]), 3, '125 XP at 50 a round');
    },
  },
  {
    name: 'Results: streak facts (longest, freeze-covered days), next freeze, and the calendar',
    run: () => {
      // 7 days earn a freeze; one missed day is covered; then a 2-day gap with no freezes left breaks it.
      const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-12'];
      const facts = streakFacts(undefined, days);
      assertEqual(facts.longest, 8, 'longest run');
      assertEqual([...facts.frozen].join(), '2026-11-08', 'the covered day');
      assertEqual(facts.daysPlayed, 9, 'days played');
      assertEqual(streakFacts({ days: 20, lastDay: '2026-10-01', freezes: 0 }, []).longest, 20, 'the carried-over streak counts');
      assertEqual(nextFreezeIn(5, 0), 2, '2 days to the 7th');
      assertEqual(nextFreezeIn(7, 1), 7, 'just earned one');
      assertEqual(nextFreezeIn(10, 2), null, 'full');
      assertEqual(nextFreezeIn(0, 0), null, 'no streak');
      const cal = streakCalendar(days, facts.frozen, '2026-11-12', 2);
      assertEqual(cal.length, 2, 'two weeks');
      assertEqual(cal[0][0].day, '2026-11-02', 'starts on a Monday');
      assertEqual(cal[1][6].day, '2026-11-15', 'ends on Sunday');
      const state = Object.fromEntries(cal.flat().map((c) => [c.day, c.state]));
      assertEqual(state['2026-11-08'], 'frozen', 'frozen day');
      assertEqual(state['2026-11-10'], 'missed', 'missed day');
      assertEqual(state['2026-11-12'], 'played', 'today');
      assertEqual(state['2026-11-13'], 'future', 'tomorrow');
    },
  },
  {
    name: 'Results: what a round did with freezes, and the line while they cover missed days',
    run: () => {
      const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2026-11-${String(from + i).padStart(2, '0')}`);
      const note = (before: string[], day: number) => freezeNote(undefined, before, [...before, ...run(day, day)]);
      assertEqual(note(run(1, 5), 6), '', 'an ordinary day');
      assertEqual(note(run(1, 6), 7), 'You earned a freeze', 'the 7th day');
      assertEqual(note(run(1, 7), 7), '', 'a second Daily the same day');
      assertEqual(note(run(1, 7), 9), 'A freeze saved your streak', 'one missed');
      assertEqual(note(run(1, 14), 17), '2 freezes saved your streak', 'two missed');
      assertEqual(note(run(1, 7), 10), '', 'too many missed: the streak ended, no freeze spent');
      assertEqual(note(run(1, 20), 21), '', 'already holding two');
      assertEqual(note(run(1, 13), 15), 'A freeze saved your streak, and you earned another', 'spent and earned');
      assertEqual(note([...run(1, 7), ...run(9, 9)], 8), '', 'yesterday finished after today: a freeze given back, not earned');
      const today = '2026-11-20';
      assertEqual(coveringNote([], 1, today), '', 'nothing missed');
      assertEqual(coveringNote(['2026-11-19'], 1, today), 'A freeze is covering yesterday. Play today’s Daily or a Review to keep your streak.', 'the last one');
      assertEqual(coveringNote(['2026-11-19'], 2, today), 'A freeze is covering yesterday. Play today’s Daily or a Review to keep your other freeze.', 'one to spare');
      assertEqual(coveringNote(['2026-11-18', '2026-11-19'], 2, today), '2 freezes are covering the days you missed. Play today’s Daily or a Review to keep your streak.', 'two');
      assertEqual(coveringNote(['2026-11-18'], 1, today), 'A freeze is covering the day you missed. Play today’s Daily or a Review to keep your streak.', 'yesterday’s Daily can still be finished');
    },
  },
];
