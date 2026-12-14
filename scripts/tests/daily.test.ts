// The Daily (src/engine/daily.ts, src/engine/share.ts): numbering, determinism, share text, countdown.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { buildDailyQuestions, dailyNumber, formatCountdown, msUntilNextDaily, utcDay } from '../../src/engine/daily.ts';
import { dailyLabel, shareText } from '../../src/engine/share.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { TestCase, assertEqual, assert, realWorld, realChina, factsFile, GOLDEN_WORLD_DAILY_1 } from './harness.ts';

export const dailyTests: TestCase[] = [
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
    name: 'Share text: scope, number, total, streak, one square per round, a link, and never an answer',
    run: () => {
      const text = shareText({ scope: 'world', day: '2026-12-12', number: 12, scores: [5000, 5000, 4132, 3750, 1100], max: 25000, streak: 13, url: 'https://example.test/#/daily/world/2026-12-12' });
      assertEqual(text, 'EarthQuiz World #12 • 18,982/25,000 • 🔥13\n🟩🟩🟩🟨🟧\nhttps://example.test/#/daily/world/2026-12-12', 'format');
      assert(!text.includes('🔥0'), 'no zero streak');
      assertEqual(shareText({ scope: 'china', day: '2026-12-12', number: 12, scores: [0, 499, 500, 2000, 4000], max: 25000, streak: 0, url: 'u' }).split('\n')[1], '⬛⬛🟧🟨🟩', 'band squares');
      assertEqual(dailyLabel(0, '2026-11-30'), 'preview 30 Nov', 'before Daily #1');
      // No unit name of either scope may ever appear in a share text.
      for (const daily of [buildDailyQuestions('world', realWorld.units, '2026-12-12'), buildDailyQuestions('china', realChina.units, '2026-12-12')]) {
        const t = shareText({ scope: 'world', day: '2026-12-12', number: 12, scores: daily.map(() => 2500), max: 25000, streak: 3, url: 'https://x.test/#/daily/world/2026-12-12' });
        for (const q of daily) {
          assert(!t.toLowerCase().includes(q.unit.name.toLowerCase()), `share text leaks ${q.unit.name}`);
          assert(!t.includes(q.unit.capitalPrimary), `share text leaks ${q.unit.capitalPrimary}`);
        }
      }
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
