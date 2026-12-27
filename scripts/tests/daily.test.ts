// The Daily (src/engine/daily.ts, src/engine/share.ts): numbering, determinism, share text, countdown.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { buildDailyQuestions, dailyNumber, formatCountdown, msUntilNextDaily, utcDay } from '../../src/engine/daily.ts';
import { DAILY_MARKS, dailySeconds, isBestDaily, perfectLine, resultName, shortStopwatch, stopwatch } from '../../src/engine/dailyResult.ts';
import { dailyLabel, shareText } from '../../src/engine/share.ts';
import { dailyShareText } from '../../src/app/useDailyShare.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { TestCase, assertEqual, assert, realWorld, realChina, factsFile, GOLDEN_WORLD_DAILY_1 } from './harness.ts';

export const dailyTests: TestCase[] = [
  {
    name: 'A Daily’s result out of 50 has a name for each ten marks, and none for a perfect 50; a perfect day says how long it took',
    run: () => {
      assertEqual(DAILY_MARKS, 50, 'five answers out of 10');
      const names = ['Traveller', 'Explorer', 'Pathfinder', 'Navigator', 'Cartographer'];
      for (let marks = 0; marks < 50; marks += 1) assertEqual(resultName(marks), names[Math.floor(marks / 10)], `${marks} marks`);
      assertEqual([0, 9, 10, 19, 20, 29, 30, 39, 40, 49].map(resultName).join(' '), 'Traveller Traveller Explorer Explorer Pathfinder Pathfinder Navigator Navigator Cartographer Cartographer', 'the edges of each ten');
      assertEqual(resultName(50), null, 'a perfect 50 has no name: its own line stands alone');
      assertEqual([0, 41, 59.6, 102, 600, 3599, 3600, 3725].map(stopwatch).join(' '), '0:00 0:41 1:00 1:42 10:00 59:59 1:00:00 1:02:05', 'minutes and seconds, hours from an hour');
      assertEqual([0, 59.6, 102, 725, 3599, 3723, 5999.4, 5999.5, 6300].map((s) => shortStopwatch(s) ?? 'none').join(' '), '0:00 1:00 1:42 12:05 59:59 62:03 99:59 none none', 'on the calendar: five characters at most, none from 100 minutes');
      assertEqual(perfectLine(102), 'Perfect in 1:42', 'WM’s words (23 Dec 2026)');
      assertEqual(perfectLine(null), 'Perfect', 'a time that wasn’t kept is left out');
      const scores = [5000, 5000, 5000, 5000, 5000];
      const answers = [12.4, 20.1, 31, 22.2, 16.3].map((seconds) => ({ seconds }));
      assertEqual(Math.round(dailySeconds({ scores, answers })!), 102, 'each answer’s own time, added');
      assertEqual(dailySeconds({ scores }), null, 'a Daily from before the answers were kept');
      assertEqual(dailySeconds({ scores, answers: answers.slice(0, 4) }), null, 'or one not kept whole');
    },
  },
  {
    name: 'The banner’s “New best” is for the day a map’s best Daily was beaten: never a first Daily, an equalled best, or another map’s',
    run: () => {
      // Marks of 27, 41 and 50, as the scores that earn them.
      const scored = { 27: [5000, 4200, 3100, 1700, 0], 41: [5000, 5000, 5000, 4200, 1700], 50: [5000, 5000, 5000, 5000, 5000] };
      const day = (scope: string, date: string, marks: keyof typeof scored) => ({ [`${scope}:${date}`]: { scope, day: date, scores: scored[marks] } });
      const earlier = { ...day('world', '2026-12-20', 27), ...day('world', '2026-12-22', 27) };
      assert(isBestDaily({ ...earlier, ...day('world', '2026-12-25', 41) }, 'world', '2026-12-25', 41), 'more marks than every earlier Daily, and the best kept is this day’s');
      assert(!isBestDaily({ ...earlier, ...day('world', '2026-12-25', 27) }, 'world', '2026-12-25', 27), 'a best that is only equalled is not a new one');
      assert(!isBestDaily({ ...earlier, ...day('world', '2026-12-25', 27) }, 'world', '2026-12-25', 41), 'a day that scored less than the best');
      assert(!isBestDaily(day('world', '2026-12-25', 50), 'world', '2026-12-25', 50), 'a first Daily sets the best quietly, as its result does');
      assert(!isBestDaily({ ...day('china', '2026-12-20', 27), ...day('world', '2026-12-25', 41) }, 'world', '2026-12-25', 41), 'another map’s Dailies are not this map’s');
      assert(!isBestDaily({ ...earlier, ...day('world', '2026-12-25', 41) }, 'world', '2026-12-25', null), 'no best kept: nothing to have beaten');
      assert(!isBestDaily(earlier, 'world', '2026-12-25', 27), 'a day not played');
      assert(!isBestDaily({ ...day('world', '2026-12-26', 27), ...day('world', '2026-12-25', 41) }, 'world', '2026-12-25', 41), 'only earlier days count: a later one is not what it beat');
      // Yesterday's, finished after today's with more marks, takes the best: today's is then not the best.
      assert(!isBestDaily({ ...earlier, ...day('world', '2026-12-24', 50), ...day('world', '2026-12-25', 41) }, 'world', '2026-12-25', 50), 'the best is another day’s');
    },
  },
  {
    name: 'Daily numbering and rollover are UTC: #1 on the epoch, next puzzle at 00:00 UTC',
    run: () => {
      assertEqual(dailyNumber('2026-12-01'), 1, 'epoch');
      assertEqual(dailyNumber('2026-12-12'), 12, '#12');
      assertEqual(dailyNumber('2027-03-01'), 91, 'across months');
      assertEqual(utcDay(new Date('2026-12-05T23:30:00-05:00')), '2026-12-06', 'New York evening is already tomorrow');
      assertEqual(msUntilNextDaily(new Date('2026-12-05T23:00:00Z')), 3_600_000, 'one hour left');
    },
  },
  {
    name: 'Daily is deterministic: same scope and date give the same five questions, whatever the unit order',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const day = '2026-12-12';
        const a = buildDailyQuestions(registry.scope, registry.units, day);
        const b = buildDailyQuestions(registry.scope, [...registry.units].reverse(), day);
        const key = (qs: typeof a) => qs.map((q) => `${q.dimension}:${q.unit.id}:${q.choiceOptionIds?.join('|') ?? ''}`).join(',');
        assertEqual(a.length, 5, `${registry.scope}: five rounds`);
        assertEqual(key(a), key(b), `${registry.scope}: order-independent`);
        assertEqual(new Set(a.map((q) => q.unit.id)).size, 5, `${registry.scope}: five different places`);
        assert(key(a) !== key(buildDailyQuestions(registry.scope, registry.units, '2026-12-13')), `${registry.scope}: changes daily`);
      }
      // Golden values: if this changes, every player's daily changes. Update only on purpose.
      const golden = buildDailyQuestions('world', realWorld.units, '2026-12-01').map((q) => `${q.dimension}:${q.unit.id}`).join(',');
      assertEqual(golden, GOLDEN_WORLD_DAILY_1, 'world daily #1');
    },
  },
  {
    name: 'Daily from the light facts file is identical to the Daily from the detailed registry (90 days, both scopes)',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const light = lightUnitsFromFacts(factsFile(registry.scope));
        const key = (qs: ReturnType<typeof buildDailyQuestions>) => qs.map((q) => `${q.dimension}:${q.unit.id}:${q.choiceOptionIds?.join('|') ?? ''}`).join(',');
        for (let i = 0; i < 90; i += 1) {
          const day = new Date(Date.UTC(2026, 11, 1) + i * 86_400_000).toISOString().slice(0, 10);
          assertEqual(key(buildDailyQuestions(registry.scope, light, day)), key(buildDailyQuestions(registry.scope, registry.units, day)), `${registry.scope} ${day}`);
        }
      }
    },
  },
  {
    name: 'Share text: scope, number, marks out of 50, streak, one disc per answer in its medal’s colour, a link, and never an answer; a time only on a perfect day',
    run: () => {
      const text = shareText({ scope: 'world', day: '2026-12-12', number: 12, scores: [5000, 5000, 4132, 3750, 1100], streak: 13, seconds: 41, url: 'https://example.test/#/daily/world/2026-12-12' });
      // 10 + 10 + 8 + 7 + 2 marks.
      assertEqual(text, 'EarthQuiz World #12 • 37/50 • 🔥13\n🟡🟡🟡⚪⚫\nhttps://example.test/#/daily/world/2026-12-12', 'format: no time unless it is perfect');
      assert(!text.includes('🔥0'), 'no zero streak');
      const china = shareText({ scope: 'china', day: '2026-12-12', number: 12, scores: [0, 1499, 1500, 2500, 4000], streak: 0, url: 'u' });
      assertEqual(china.split('\n')[1], '⚫⚫🟤⚪🟡', 'the discs: none, none (a 2), bronze, silver, gold');
      assertEqual(china.split('\n')[0], 'EarthQuiz China #12 • 18/50', 'no streak: none shown (a past day’s Daily)');
      const perfect = { scope: 'world' as const, day: '2026-12-12', number: 34, scores: [5000, 5000, 5000, 5000, 5000], streak: 14, url: 'u' };
      assertEqual(shareText({ ...perfect, seconds: 41.4 }), 'EarthQuiz World #34 • 50/50 in 0:41 • 🔥14\n🟡🟡🟡🟡🟡\nu', 'a perfect day adds its time');
      assertEqual(shareText({ ...perfect, seconds: 3725 }).split(' • ')[1], '50/50 in 1:02:05', 'over an hour');
      assertEqual(shareText({ ...perfect, seconds: null }).split(' • ')[1], '50/50', 'a time that wasn’t kept is left out');
      assertEqual(shareText(perfect).split(' • ')[1], '50/50', 'as is one not given');
      assertEqual(dailyLabel(0, '2026-11-30'), 'preview 30 Nov', 'before Daily #1');
      // No unit name of either scope may ever appear in a share text.
      for (const daily of [buildDailyQuestions('world', realWorld.units, '2026-12-12'), buildDailyQuestions('china', realChina.units, '2026-12-12')]) {
        const t = shareText({ scope: 'world', day: '2026-12-12', number: 12, scores: daily.map(() => 2500), streak: 3, url: 'https://x.test/#/daily/world/2026-12-12' });
        for (const q of daily) {
          assert(!t.toLowerCase().includes(q.unit.name.toLowerCase()), `share text leaks ${q.unit.name}`);
          assert(!t.includes(q.unit.capitalPrimary), `share text leaks ${q.unit.capitalPrimary}`);
        }
      }
    },
  },
  {
    name: 'Share text of a finished Daily: the streak only on the day it was finished, and only for a Daily that counted for it',
    run: () => {
      const record = { scope: 'world' as const, day: '2026-12-12', scores: [5000, 5000, 4132, 3750, 1100], completedAt: '2026-12-12T09:00:00.000Z' } as Parameters<typeof dailyShareText>[0]['record'];
      const text = (completedAt: string, today: string, streakDays: string[]): string =>
        dailyShareText({ scope: 'world', day: '2026-12-12', record: { ...record, completedAt }, streak: 13 }, { streakDays, today, page: 'https://example.test/' });
      const [plain, withStreak] = ['EarthQuiz World #12 • 37/50', 'EarthQuiz World #12 • 37/50 • 🔥13'];
      const kept = ['2026-12-11', '2026-12-12'];
      assertEqual(text('2026-12-12T09:00:00.000Z', '2026-12-12', kept), `${withStreak}\n🟡🟡🟡⚪⚫\nhttps://example.test/#/daily/world/2026-12-12`, 'the day it was finished');
      assertEqual(text('2026-12-13T00:04:00.000Z', '2026-12-13', kept).split('\n')[0], withStreak, 'begun before midnight and finished after');
      assertEqual(text('2026-12-12T09:00:00.000Z', '2026-12-13', kept).split('\n')[0], plain, 'opened again the day after');
      assertEqual(text('2026-12-20T09:00:00.000Z', '2026-12-20', ['2026-12-20']).split('\n')[0], plain, 'a past Daily played today');
    },
  },
  {
    name: 'The Daily tile countdown: H:MM:SS, rounded down, never negative (WM, 9 Dec 2026)',
    run: () => {
      assertEqual(formatCountdown(msUntilNextDaily(new Date('2026-12-04T21:57:30Z'))), '2:02:30', 'evening');
      assertEqual(formatCountdown(msUntilNextDaily(new Date('2026-12-04T00:00:00Z'))), '24:00:00', 'just after midnight');
      assertEqual(formatCountdown(59_999), '0:00:59', 'rounded down');
      assertEqual(formatCountdown(3_600_000 + 5 * 60_000 + 9_000), '1:05:09', 'padded minutes and seconds');
      assertEqual(formatCountdown(-5), '0:00:00', 'never negative');
    },
  },
];
