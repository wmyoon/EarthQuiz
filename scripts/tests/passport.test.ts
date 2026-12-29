// The Passport (src/engine/passport.ts): stamps and medals.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { applyRoundToPassport, earnsStamp, MEDAL_PERCENT, medalFor, nextMedal, percentOfFull, regionStandings, sanitizePassport, stampsNewestFirst, startedIds, stampedIds } from '../../src/engine/passport.ts';
import type { QuestionResult, QuizDimension } from '../../src/types.ts';
import { TestCase, assertEqual, assert, realWorld } from './harness.ts';

export const passportTests: TestCase[] = [
  {
    name: 'Passport: stamp needs two types on two days; medals from the last 10 answers per region',
    run: () => {
      const strong = (dimension: 'location' | 'capital', score = 5000) =>
        ({ dimension, rawScore: score, finalScore: score, hintUsed: false, isCorrect: score === 5000, guessLabel: '', answerLabel: '', feedback: '' });
      const q = (dimension: 'location' | 'capital') => ({ dimension, unit: { id: 'FRA' } });
      const d1 = new Date('2026-12-01T10:00:00Z');
      const d2 = new Date('2026-12-02T10:00:00Z');
      // Two types, same day: no stamp.
      let p = applyRoundToPassport({}, 'world', [q('location'), q('capital')], [strong('location'), strong('capital')], d1).passport;
      assert(!p['world:FRA'].stamped, 'same day is not enough');
      // Same type, two days: no stamp.
      let only = applyRoundToPassport({}, 'world', [q('location')], [strong('location')], d1).passport;
      only = applyRoundToPassport(only, 'world', [q('location')], [strong('location')], d2).passport;
      assert(!only['world:FRA'].stamped, 'one type is not enough');
      // Second type on another day: stamp.
      const r = applyRoundToPassport(p, 'world', [q('capital')], [strong('capital')], d2);
      assertEqual(r.newStamps.join(), 'FRA', 'newly stamped');
      p = r.passport;
      assertEqual(p['world:FRA'].stamped, '2026-12-02', 'stamp day');
      // A hint or a miss never counts as strong; a stamp stays after misses.
      const hinted = { ...strong('capital'), hintUsed: true };
      assert(!applyRoundToPassport({}, 'world', [q('capital')], [hinted], d1).passport['world:FRA'].strong.capital, 'hint not strong');
      p = applyRoundToPassport(p, 'world', [q('location')], [strong('location', 100)], d2).passport;
      assert(stampedIds(p, 'world').has('FRA') && !stampedIds(p, 'china').has('FRA'), 'stamp stays, per scope');
      assert(earnsStamp({ location: ['2026-12-01'], capital: ['2026-12-01', '2026-12-03'] }), 'any cross-day pair');
      // Medals.
      assertEqual(medalFor(4600, 9), null, 'needs 10 answers');
      assertEqual(medalFor(4500, 10), 'gold', 'gold');
      assertEqual(medalFor(3800, 10), 'silver', 'silver');
      assertEqual(medalFor(3000, 10), 'bronze', 'bronze');
      assertEqual(medalFor(2999, 10), null, 'none');
      // Shown as a share of full marks (WM, 7 Dec 2026: "What does gold refer to?"), never rounded up past a threshold.
      assertEqual(percentOfFull(5000), 100, 'full marks');
      assertEqual(percentOfFull(4499), 89, '4,499 is 89%, not 90%');
      assertEqual(JSON.stringify(MEDAL_PERCENT), JSON.stringify({ gold: 90, silver: 75, bronze: 60 }), 'thresholds as percent');
      for (const avg of [2999, 3000, 3749, 3750, 4499, 4500]) {
        assertEqual(medalFor(avg, 10) === null ? 0 : MEDAL_PERCENT[medalFor(avg, 10)!], [0, 60, 75, 90].filter((t) => percentOfFull(avg) >= t).pop(), `percent and medal agree at ${avg}`);
      }
      assertEqual(nextMedal(null), 'bronze', 'next after none');
      assertEqual(nextMedal('bronze'), 'silver', 'next after bronze');
      assertEqual(nextMedal('silver'), 'gold', 'next after silver');
      assertEqual(nextMedal('gold'), null, 'nothing after gold');
      let m = {};
      for (let i = 0; i < 12; i += 1) {
        m = applyRoundToPassport(m, 'world', [{ dimension: 'location', unit: { id: i % 2 ? 'FRA' : 'DEU' } }], [strong('location', i < 2 ? 0 : 4800)], new Date(d1.getTime() + i * 60_000)).passport;
      }
      const europe = regionStandings(m, 'world', realWorld.units).find((s) => s.id === 'europe')!;
      assertEqual(europe.answers, 10, 'last 10 only');
      assertEqual(europe.medal, 'gold', 'old misses dropped out');
      // Import keeps good records and drops junk.
      const clean = sanitizePassport({ 'world:FRA': p['world:FRA'], bad: 1, 'world:X': { recent: [[1, 9999]], strong: { location: ['nope'] } } });
      assert(clean['world:FRA'].stamped === '2026-12-02' && clean['world:X'].recent.length === 0 && !('bad' in clean), 'sanitised');
    },
  },
  {
    name: 'Passport: a place with one strong answer is started until it is stamped, the latest answered first',
    run: () => {
      const q = (id: string, dimension: QuizDimension) => ({ dimension, unit: { id } });
      const right = (dimension: QuizDimension, isCorrect = true): QuestionResult => ({ dimension, isCorrect, finalScore: isCorrect ? 5000 : 0 }) as QuestionResult;
      const on = (day: string): Date => new Date(`${day}T09:00:00Z`);
      let p = applyRoundToPassport({}, 'world', [q('FRA', 'location'), q('FJI', 'capital'), q('PER', 'capital')], [right('location'), right('capital'), right('capital', false)], on('2026-12-01')).passport;
      assertEqual(startedIds(p, 'world').join(), 'FJI,FRA', 'started: right answers only, newest first');
      assertEqual(startedIds(p, 'china').join(), '', 'per scope');
      // Another kind on another day is all a started place needs.
      p = applyRoundToPassport(p, 'world', [q('FJI', 'location')], [right('location')], on('2026-12-02')).passport;
      assertEqual(startedIds(p, 'world').join(), 'FRA', 'stamped, so no longer started');
      assert(stampedIds(p, 'world').has('FJI'), 'stamped');
      // A kept record with an emptied list of days is not a start.
      assertEqual(startedIds(sanitizePassport({ 'world:PER': { strong: { capital: ['nope'] }, recent: [] } }), 'world').length, 0, 'no valid day, not started');
    },
  },
  {
    name: 'Passport: a map’s stamps, the newest first and by name within a day; started places and the other map’s left out',
    run: () => {
      const on = (stamped?: string) => ({ strong: { location: ['2026-12-01'] }, recent: [], stamped });
      const p = { 'world:KEN': on('2026-12-05'), 'world:PER': on('2027-01-02'), 'world:EGY': on('2026-12-20'), 'world:DEU': on('2026-12-20'), 'world:FRA': on(), 'china:CN-YN': on('2026-12-24') };
      const names: Record<string, string> = { KEN: 'Kenya', PER: 'Peru', EGY: 'Egypt', DEU: 'Germany' };
      const stamps = stampsNewestFirst(p, 'world', (id) => names[id] ?? id);
      assertEqual(stamps.map((s) => s.name).join(), 'Peru,Egypt,Germany,Kenya', 'by day, over the new year, then by name (not by code)');
      assertEqual(JSON.stringify(stamps[0]), JSON.stringify({ id: 'PER', name: 'Peru', day: '2027-01-02' }), 'each with its day');
      assertEqual(stampsNewestFirst(p, 'china', (id) => id).map((s) => s.id).join(), 'CN-YN', 'per scope');
    },
  },
];
