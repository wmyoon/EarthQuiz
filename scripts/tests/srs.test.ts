// Spaced repetition and Review (src/engine/srs.ts): FSRS scheduling, the review queue, Review sessions and days.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { loadStore, loadCards, recordCards, recordReviewSession } from '../../src/store/progress.ts';
import { applyRoundToCards, buildReviewQuestions, dueItems, reviewCard, unitSrsWeight, duePlaceCount } from '../../src/engine/srs.ts';
import { TestCase, assertEqual, assert, memoryStorage, realWorld, realChina } from './harness.ts';

export const srsTests: TestCase[] = [
  {
    name: 'FSRS: a miss comes back sooner than a good answer; day-based (no minute steps); "knew it" caps at Hard',
    run: () => {
      const now = new Date('2026-12-01T10:00:00Z');
      const result = (score: number, isCorrect: boolean) => ({ dimension: 'capital' as const, rawScore: score, finalScore: score, hintUsed: false, isCorrect, guessLabel: '', answerLabel: '', feedback: '' });
      const again = new Date(reviewCard(undefined, result(0, false), now).due);
      const good = new Date(reviewCard(undefined, result(4500, true), now).due);
      const easy = new Date(reviewCard(undefined, result(5000, true), now).due);
      assert(again < good && good <= easy, `again ${again.toISOString()} < good ${good.toISOString()} <= easy ${easy.toISOString()}`);
      assert(again.getTime() - now.getTime() >= 12 * 3600_000, 'no minute-level learning steps');
      const nearMiss = new Date(reviewCard(undefined, result(4500, false), now).due);
      assert(nearMiss < good, 'a high score that was not "known" comes back sooner');
    },
  },
  {
    name: 'Review queue: only due items, at most 10, one per place; repetition weight favours due places',
    run: () => {
      const now = new Date('2026-12-01T10:00:00Z');
      const miss = { dimension: 'capital' as const, rawScore: 0, finalScore: 0, hintUsed: false, isCorrect: false, guessLabel: '', answerLabel: '', feedback: '' };
      const units = realWorld.units.slice(0, 14);
      let cards = applyRoundToCards({}, 'world', units.map((unit) => ({ dimension: 'capital' as const, unit })), units.map(() => miss), now);
      cards = applyRoundToCards(cards, 'world', [{ dimension: 'location', unit: units[0] }], [{ ...miss, dimension: 'location' }], now);
      assertEqual(buildReviewQuestions('world', realWorld.units, cards, now).length, 0, 'nothing due yet');
      const later = new Date(now.getTime() + 10 * 86_400_000);
      assertEqual(dueItems(cards, 'world', later).length, 15, 'all due later');
      const queue = buildReviewQuestions('world', realWorld.units, cards, later);
      assertEqual(queue.length, 10, 'at most 10');
      assertEqual(new Set(queue.map((q) => q.unit.id)).size, 10, 'one per place');
      assertEqual(buildReviewQuestions('china', realChina.units, cards, later).length, 0, 'other scope untouched');
      assertEqual(unitSrsWeight(cards, 'world', units[0].id, later), 1.8, 'due -> more often');
      assertEqual(unitSrsWeight(cards, 'world', units[0].id, now), 0.4, 'not due -> rests');
      assertEqual(unitSrsWeight(cards, 'world', 'NOPE', now), null, 'no cards -> fallback');
    },
  },
  {
    name: 'Store: rounds reschedule cards; a finished Review session extends the streak like the Daily',
    run: () => {
      memoryStorage();
      const unit = realWorld.units[0];
      recordCards('world', [{ dimension: 'outline', unit }], [{ dimension: 'outline', rawScore: 0, finalScore: 0, hintUsed: false, isCorrect: false, guessLabel: '', answerLabel: '', feedback: '' }]);
      assert(Boolean(loadCards()[`world:${unit.id}:outline`]), 'card stored');
      assertEqual(recordReviewSession('2026-12-05'), 1, 'review counts');
      assertEqual(recordReviewSession('2026-12-06'), 2, 'next day too');
      assertEqual(recordReviewSession('2026-12-06'), 2, 'twice the same day changes nothing');
    },
  },
  {
    name: 'Gate 2 R1-5: Review counts places, not cards',
    run: () => {
      const past = new Date('2026-01-01T00:00:00Z').toISOString();
      const card = { due: past, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 0, reps: 1, lapses: 0, state: 2, last_review: past } as never;
      const cards = { 'world:FRA:capital': card, 'world:FRA:outline': card, 'world:FRA:area': card, 'world:DEU:capital': card };
      assertEqual(duePlaceCount(cards, 'world', new Date('2026-12-01T00:00:00Z')), 2, 'two places');
    },
  },
  {
    name: 'Gate 2 R2-1: a Review started before UTC midnight counts for its start day',
    run: () => {
      memoryStorage();
      assertEqual(recordReviewSession('2026-12-02'), 1, 'day 1');
      assertEqual(recordReviewSession('2026-12-03'), 2, 'day 2');
      assertEqual(recordReviewSession('2026-12-05', '2026-12-04'), 3, 'started 12-04, finished 12-05: counts for 12-04');
      assert(loadStore().streakDays?.includes('2026-12-04') && !loadStore().streakDays?.includes('2026-12-05'), 'stored as the start day');
      assertEqual(recordReviewSession('2026-12-09', '2026-12-01'), 1, 'an old start day does not backdate');
    },
  },
];
