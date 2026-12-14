// Scoring curves and bands (src/engine/scoring.ts): estimates, distance, hints, names, speed, guesses, FSRS ratings.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { evaluateTextQuestion } from '../../src/engine/questions.ts';
import { knewItLocation, ratioError, scoreBand, scoreByGuesses, scoreDistance, scoreEstimate, scoreName, speedBonus, srsRating } from '../../src/engine/scoring.ts';
import { TestCase, assertEqual, assert, usa, palau } from './harness.ts';

export const scoringTests: TestCase[] = [
  {
    name: 'Estimate curve passes through the tier points: x1.1 5000, x1.25 3750, x1.5 2500, x2 1500, x3 500, x4 0',
    run: () => {
      const at = (ratio: number) => scoreEstimate(1000 * ratio, 1000);
      assertEqual(at(1), 5000, 'exact');
      assertEqual(at(1.1), 5000, 'x1.1');
      assertEqual(at(1.25), 3750, 'x1.25');
      assertEqual(at(1.5), 2500, 'x1.5');
      assertEqual(at(2), 1500, 'x2');
      assertEqual(at(3), 500, 'x3');
      assertEqual(at(4), 0, 'x4');
      assertEqual(at(10), 0, 'x10');
      assertEqual(scoreEstimate(0, 1000), 0, 'zero guess');
    },
  },
  {
    name: 'Estimate curve is monotone: a closer estimate never scores less (over and under alike)',
    run: () => {
      let previous = 5000;
      for (let ratio = 1; ratio <= 4.5; ratio += 0.005) {
        const over = scoreEstimate(1000 * ratio, 1000);
        const under = scoreEstimate(1000 / ratio, 1000);
        assert(over <= previous, `not monotone at x${ratio.toFixed(3)}: ${over} > ${previous}`);
        assert(Math.abs(over - under) <= 1, `asymmetric at x${ratio.toFixed(3)}: ${over} vs ${under}`);
        assert(over >= 0 && over <= 5000, 'in range');
        previous = over;
      }
    },
  },
  {
    name: 'Estimates are symmetric: half and double score the same',
    run: () => {
      assertEqual(ratioError(50, 100), ratioError(200, 100), 'ratio error symmetric');
      const half = evaluateTextQuestion('population', usa, String(usa.population.value / 2), false);
      const double = evaluateTextQuestion('population', usa, String(usa.population.value * 2), false);
      assert(half !== null && double !== null, 'results');
      assertEqual(half.rawScore, double.rawScore, 'half vs double');
    },
  },
  {
    name: 'Hint costs 750 (15% of 5,000) and floors at 0',
    run: () => {
      const r = evaluateTextQuestion('capital', palau, 'Koror', true);
      assert(r !== null, 'result');
      assertEqual(r.finalScore, 4250, 'penalty');
      const miss = evaluateTextQuestion('capital', palau, 'Zzzzzz', true);
      assert(miss !== null, 'result');
      assertEqual(miss.finalScore, 0, 'floor');
    },
  },
  {
    name: 'Distance decay: 5000 * exp(-10 d / D), monotone, and tighter for China than the World',
    run: () => {
      assertEqual(scoreDistance(0, false, 15518), 5000, 'on the border');
      assertEqual(scoreDistance(500, false, 15518), 3623, 'world 500 km');
      assertEqual(scoreDistance(500, false, 6508), 2319, 'china 500 km');
      assertEqual(scoreDistance(9999, true, 6508), 5000, 'inside wins');
      let previous = 5001;
      for (let d = 0; d <= 20000; d += 50) {
        const world = scoreDistance(d, false, 15518);
        assert(world <= previous, `increasing at ${d}`);
        assert(scoreDistance(d, false, 6508) <= world, `china looser than world at ${d}`);
        previous = world;
      }
    },
  },
  {
    name: "Knew it (D5): inside, or within 1% of D; a neighbour-country pin is a score, not knowledge",
    run: () => {
      assert(knewItLocation(0, true, 15518), 'inside');
      assert(knewItLocation(150, false, 15518), '150 km world');
      assert(!knewItLocation(160, false, 15518), '160 km world');
      assert(!knewItLocation(70, false, 6508), '70 km china');
    },
  },
  {
    name: 'Score bands: 4,000 great, 2,000 good, 500 close, else miss',
    run: () => {
      assertEqual(scoreBand(5000), 'great', '5000');
      assertEqual(scoreBand(4000), 'great', '4000');
      assertEqual(scoreBand(3999), 'good', '3999');
      assertEqual(scoreBand(2000), 'good', '2000');
      assertEqual(scoreBand(1999), 'close', '1999');
      assertEqual(scoreBand(500), 'close', '500');
      assertEqual(scoreBand(499), 'miss', '499');
    },
  },
  {
    name: 'Name tiers are the old tiers x50; a neighbour exact name stays 0',
    run: () => {
      assertEqual(scoreName('outline', { exact: true, confused: false, similarity: 1 }), 5000, 'exact');
      assertEqual(scoreName('outline', { exact: false, confused: false, similarity: 0.92 }), 3500, 'outline close');
      assertEqual(scoreName('outline', { exact: false, confused: false, similarity: 0.8 }), 2000, 'outline near');
      assertEqual(scoreName('capital', { exact: false, confused: false, similarity: 0.92 }), 4000, 'capital close');
      assertEqual(scoreName('capital', { exact: false, confused: false, similarity: 0.8 }), 2500, 'capital near');
      assertEqual(scoreName('outline', { exact: false, confused: true, similarity: 0.95 }), 0, 'confused');
    },
  },
  {
    name: 'Speed bonus: only on a 4,000+ base, full pot under 0.5 s, never below half, never above 500',
    run: () => {
      assertEqual(speedBonus(3999, 0.1, 20), 0, 'base too low');
      assertEqual(speedBonus(4000, 0.4, 20), 500, 'under 0.5 s');
      assertEqual(speedBonus(5000, 10, 20), 375, 'half time');
      assertEqual(speedBonus(5000, 20, 20), 250, 'at the buzzer');
      assertEqual(speedBonus(5000, 99, 20), 250, 'clamped');
    },
  },
  {
    name: 'Guess-count scoring: Silhouette -800 per guess',
    run: () => {
      assertEqual(scoreByGuesses(1, true), 5000, 's1');
      assertEqual(scoreByGuesses(6, true), 1000, 's6');
      assertEqual(scoreByGuesses(6, false), 0, 'unsolved');
    },
  },
  {
    name: 'FSRS rating: 4,000+ Good (clean 5,000 Easy), 2,000+ Hard, else Again; not-known caps at Hard',
    run: () => {
      assertEqual(srsRating(5000, false, true), 'easy', 'clean');
      assertEqual(srsRating(5000, true, true), 'good', 'hinted');
      assertEqual(srsRating(4132, false, true), 'good', 'good');
      assertEqual(srsRating(4132, false, false), 'hard', 'neighbour pin');
      assertEqual(srsRating(2000, false, true), 'hard', 'hard');
      assertEqual(srsRating(1999, false, true), 'again', 'again');
    },
  },
];
