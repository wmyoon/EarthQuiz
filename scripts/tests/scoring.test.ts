// The scoring table, marks and medals (src/engine/scoring.ts): estimates, pins, hints, names, speed, guesses, FSRS ratings.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { evaluateLocationQuestion, evaluateTextQuestion, pinScoringText, timesOut } from '../../src/engine/questions.ts';
import {
  ESTIMATE_EDGES,
  ESTIMATE_SCORING_TEXT,
  ESTIMATE_ZERO,
  HINT_COST,
  knewItLocation,
  markOf,
  marksOf,
  markText,
  medalWord,
  PIN_EDGES_KM,
  pinEdgesKm,
  pinZeroKm,
  ratioError,
  scoreBand,
  scoreByGuesses,
  scoreEstimate,
  scoreName,
  scorePin,
  speedBonus,
  srsRating,
} from '../../src/engine/scoring.ts';
import { charactersScoring, flightScoring, nameItScoring, silhouetteScoring } from '../../src/engine/gameScoring.ts';
import { TestCase, assertEqual, assert, usa, palau } from './harness.ts';

/** The table as WM decided it on 22 Dec 2026, written out again here, mark by mark from 10 to 1. */
const TABLE: Array<[mark: number, times: number, worldKm: number, chinaKm: number]> = [
  [10, 1.1, 0, 0],
  [9, 1.15, 150, 60],
  [8, 1.2, 300, 120],
  [7, 1.3, 500, 200],
  [6, 1.4, 750, 300],
  [5, 1.5, 1000, 400],
  [4, 1.75, 1500, 600],
  [3, 2, 2000, 800],
  [2, 2.5, 2500, 1000],
  [1, 3, 3500, 1400],
];

export const scoringTests: TestCase[] = [
  {
    name: 'The table: an estimate at each line earns that mark and its exact score, and one just past it earns a mark less',
    run: () => {
      assertEqual(ESTIMATE_EDGES.join(), TABLE.map(([, times]) => times).join(), 'the lines are the table');
      for (const [mark, times] of TABLE) {
        // Over and under alike: 1,000,000 × 1.15 and 1,150,000 ÷ 1.15 are both exactly on the line.
        assertEqual(scoreEstimate(times * 1_000_000, 1_000_000), mark * 500, `${times} times too big`);
        assertEqual(scoreEstimate(1_000_000, times * 1_000_000), mark * 500, `${times} times too small`);
        assertEqual(markOf(scoreEstimate(times * 1_000_000, 1_000_000)), mark, `mark at ${times}`);
        assertEqual(markOf(scoreEstimate(times * 1_000_000 + 1, 1_000_000)), mark - 1, `mark just past ${times}`);
        assertEqual(markOf(scoreEstimate(1_000_000, times * 1_000_000 + 1)), mark - 1, `mark just under 1/${times}`);
      }
      assertEqual(scoreEstimate(1000, 1000), 5000, 'exact');
      assertEqual(scoreEstimate(1049, 1000), 5000, 'inside the 10');
      assertEqual(scoreEstimate(1125, 1000), 4750, 'half-way between the 10 and the 9');
      assertEqual(scoreEstimate(3500, 1000), 250, 'half-way from a 1 to nothing: no mark');
      assertEqual(markOf(scoreEstimate(3500, 1000)), 0, 'which is a 0');
      assertEqual(scoreEstimate(ESTIMATE_ZERO * 1000, 1000), 0, 'four times out');
      assertEqual(scoreEstimate(10_000, 1000), 0, 'ten times out');
      assertEqual(scoreEstimate(0, 1000), 0, 'zero guess');
    },
  },
  {
    name: 'An estimate: a closer one never scores less, over and under alike, and the mark is the exact score over 500, rounded down',
    run: () => {
      let previous = 5000;
      for (let ratio = 1; ratio <= 4.5; ratio += 0.0005) {
        const over = scoreEstimate(1000 * ratio, 1000);
        const under = scoreEstimate(1000 / ratio, 1000);
        assert(over <= previous, `not monotone at x${ratio.toFixed(4)}: ${over} > ${previous}`);
        assert(Math.abs(over - under) <= 1, `asymmetric at x${ratio.toFixed(4)}: ${over} vs ${under}`);
        assert(Number.isInteger(over) && over >= 0 && over <= 5000, 'a whole number in range');
        assertEqual(markOf(over), Math.floor(over / 500), `mark at x${ratio.toFixed(4)}`);
        // The table and the exact score can't disagree: the mark is the first line the answer is inside.
        const byTable = TABLE.find(([, times]) => ratio <= times)?.[0] ?? 0;
        assertEqual(markOf(over), byTable, `the table's mark at x${ratio.toFixed(4)}`);
        previous = over;
      }
    },
  },
  {
    name: 'Estimates are symmetric: half and double score the same, a 3',
    run: () => {
      assertEqual(ratioError(50, 100), ratioError(200, 100), 'ratio error symmetric');
      const half = evaluateTextQuestion('population', usa, String(usa.population.value / 2), false);
      const double = evaluateTextQuestion('population', usa, String(usa.population.value * 2), false);
      assert(half !== null && double !== null, 'results');
      assertEqual(half.rawScore, double.rawScore, 'half vs double');
      assertEqual(markOf(double.rawScore), 3, 'double is a 3, the last medal');
    },
  },
  {
    name: 'An estimate says how far out it was in the rule’s words, never inside a line the answer was outside',
    run: () => {
      assertEqual(timesOut(120_000, 78_871), '1.53 times too big.', 'too big');
      assertEqual(timesOut(50_000, 78_871), '1.58 times too small.', 'too small');
      assertEqual(timesOut(1_100_000, 1_000_000), '1.1 times too big.', 'on the 10’s line');
      assertEqual(timesOut(1_100_400, 1_000_000), '1.11 times too big.', 'just past it: rounded up, as it is a 9');
      assertEqual(timesOut(2_000_000, 1_000_000), '2 times too big.', 'double');
      assertEqual(timesOut(1_000_000, 12_340_000), '12.4 times too small.', 'over ten times: a tenth');
      assertEqual(timesOut(1, 2_500_000), '2,500,000 times too small.', 'over a hundred times: whole');
      assertEqual(timesOut(1_004_000, 1_000_000), 'Spot on.', 'within half a percent');
      const said = evaluateTextQuestion('area', usa, String(usa.areaKm2.value * 1.5), false);
      assert(said !== null, 'result');
      assertEqual(said.feedback, '1.5 times too big.', 'the answer says it');
      assertEqual(said.detail, ESTIMATE_SCORING_TEXT, 'and the rule is under it');
      assertEqual(ESTIMATE_SCORING_TEXT, 'Full marks within 1.1 times. A medal up to double or half.', 'the rule, in the table’s terms');
    },
  },
  {
    name: 'A hint costs 2 marks (1,000) and floors at 0',
    run: () => {
      assertEqual(HINT_COST, 1000, 'two marks');
      const r = evaluateTextQuestion('capital', palau, 'Koror', true);
      assert(r !== null, 'result');
      assertEqual(r.finalScore, 4000, 'penalty');
      assertEqual(markOf(r.finalScore), 8, 'a 10 becomes an 8');
      const miss = evaluateTextQuestion('capital', palau, 'Zzzzzz', true);
      assert(miss !== null, 'result');
      assertEqual(miss.finalScore, 0, 'floor');
    },
  },
  {
    name: 'The table: a pin at each distance outside the border earns that mark, and a kilometre further a mark less; China’s distances are two fifths',
    run: () => {
      assertEqual(PIN_EDGES_KM.join(), TABLE.map(([, , km]) => km).join(), 'the World’s lines are the table');
      assertEqual(pinEdgesKm('china').join(), TABLE.map(([, , , km]) => km).join(), 'China’s lines are the table');
      pinEdgesKm('china').forEach((km, i) => assertEqual(km * 5, PIN_EDGES_KM[i] * 2, `two fifths at ${i}`));
      assertEqual(pinZeroKm('world'), 5000, 'nothing from 5,000 km');
      assertEqual(pinZeroKm('china'), 2000, 'nothing from 2,000 km in China');
      for (const scope of ['world', 'china'] as const) {
        for (const [mark, , worldKm, chinaKm] of TABLE) {
          const km = scope === 'world' ? worldKm : chinaKm;
          if (mark === 10) {
            assertEqual(scorePin(9999, true, scope), 5000, 'inside wins');
            assertEqual(markOf(scorePin(0.4, false, scope)), 9, 'just outside the border is a 9');
            continue;
          }
          assertEqual(scorePin(km, false, scope), mark * 500, `${scope} ${km} km`);
          assertEqual(markOf(scorePin(km + 1, false, scope)), mark - 1, `${scope} ${km + 1} km`);
        }
        let previous = 5001;
        for (let d = 0; d <= 6000; d += 7) {
          const score = scorePin(d, false, scope);
          assert(score <= previous, `${scope} increasing at ${d}`);
          assert(Number.isInteger(score) && score >= 0, 'a whole number');
          assert(scorePin(d, false, 'china') <= scorePin(d, false, 'world'), `china looser than world at ${d}`);
          previous = score;
        }
        assertEqual(scorePin(pinZeroKm(scope), false, scope), 0, `${scope}: nothing at the end`);
      }
      assertEqual(scorePin(75, false, 'world'), 4750, 'half-way to the 9’s line');
      assertEqual(scorePin(4250, false, 'world'), 250, 'half-way from a 1 to nothing');
    },
  },
  {
    name: 'A pin outside the border says how far, and its rule gives the last medal’s distance for the map',
    run: () => {
      assertEqual(pinScoringText('world'), 'Full marks inside the border. A medal up to 2,000 km outside it.', 'World');
      assertEqual(pinScoringText('china'), 'Full marks inside the border. A medal up to 800 km outside it.', 'China');
      // 0°, 100°W is in the Pacific, well south of the United States' border.
      const pin = evaluateLocationQuestion(usa, { lat: 0, lng: -100 }, false, { scope: 'world', units: [] });
      assert(pin !== null, 'result');
      assert(/^[\d,]+ km outside the border\.$/.test(pin.feedback), `the distance, said plainly: "${pin.feedback}"`);
      assertEqual(pin.detail, pinScoringText('world'), 'and the rule under it');
      const inChina = evaluateLocationQuestion(usa, { lat: 0, lng: -100 }, false, { scope: 'china', units: [] });
      assert(inChina !== null && inChina.rawScore <= pin.rawScore, 'the same pin scores no more on China’s table');
      assertEqual(inChina.detail, pinScoringText('china'), 'China’s rule');
    },
  },
  {
    name: 'Knew it: inside, or within a 9’s distance; a neighbour-country pin is a score, not knowledge',
    run: () => {
      assert(knewItLocation(0, true, 'world'), 'inside');
      assert(knewItLocation(150, false, 'world'), '150 km world');
      assert(!knewItLocation(151, false, 'world'), '151 km world');
      assert(knewItLocation(60, false, 'china'), '60 km china');
      assert(!knewItLocation(61, false, 'china'), '61 km china');
    },
  },
  {
    name: 'Marks and medals: gold from 8, silver from 5, bronze from 3; a 1 or a 2 has no medal, and only 0 is a miss',
    run: () => {
      assertEqual(markOf(5000), 10, '5000');
      assertEqual(markOf(4999), 9, '4999');
      assertEqual(markOf(499), 0, '499');
      assertEqual(markOf(-5), 0, 'never under 0');
      assertEqual(markOf(9000), 10, 'never over 10');
      // A round's marks are its answers' marks added: 5,000 + 5,000 + 4,499 × 3 is 23,497, which is 46 in 500s but 44 marks.
      assertEqual(marksOf([5000, 5000, 4499, 4499, 4499]), 44, 'the marks are added, not the exact scores');
      assertEqual(marksOf([5000, 5000, 4500, 4500, 4000]), 46, 'a lower exact total can be more marks');
      assertEqual(scoreBand(5000), 'great', '10 gold');
      assertEqual(scoreBand(4000), 'great', '8 gold');
      assertEqual(scoreBand(3999), 'good', '7 silver');
      assertEqual(scoreBand(2500), 'good', '5 silver');
      assertEqual(scoreBand(2499), 'close', '4 bronze');
      assertEqual(scoreBand(1500), 'close', '3 bronze');
      assertEqual(scoreBand(1499), 'miss', '2: no medal');
      assertEqual(medalWord(5000), 'gold', 'gold');
      assertEqual(medalWord(2500), 'silver', 'silver');
      assertEqual(medalWord(1500), 'bronze', 'bronze');
      assertEqual(medalWord(1499), 'no medal', 'a 2');
      assertEqual(medalWord(500), 'no medal', 'a 1');
      assertEqual(medalWord(499), 'miss', 'a 0');
      assertEqual(markText(2000), '4 out of 10 · bronze', 'the line under an answer');
      assertEqual(markText(1000), '2 out of 10 · no medal', 'a 2');
      assertEqual(markText(0), '0 out of 10 · miss', 'a 0');
    },
  },
  {
    name: 'A typed name that is nearly right: a 7 or a 4 for an outline, an 8 or a 5 for a capital; a neighbour’s exact name stays 0',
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
    name: 'Silhouette: 10, 9, 7, 6, 4 and 3 marks by the guess that solved it, so every solve wins a medal',
    run: () => {
      assertEqual([1, 2, 3, 4, 5, 6].map((guess) => markOf(scoreByGuesses(guess, true))).join(), '10,9,7,6,4,3', 'by guess');
      assert([1, 2, 3, 4, 5, 6].every((guess) => scoreBand(scoreByGuesses(guess, true)) !== 'miss'), 'a medal for every solve');
      assertEqual(scoreByGuesses(7, true), 0, 'no seventh guess');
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
  {
    name: 'How each game is marked, in words (the result’s “How scoring works”): the lines as written, made from the rules’ own figures',
    run: () => {
      assertEqual(
        nameItScoring().join(' | '),
        'A correct pick scores 10 in the first second, and one less for each second after it. It never scores less than 1. | A wrong pick, or none in 10 seconds, scores 0.',
        'Quick Pick',
      );
      // The whole World's Easy has no clock (WM, 28 Dec 2026).
      assertEqual(nameItScoring(false).join(' | '), 'A correct pick scores 10. A wrong pick scores 0.', 'Quick Pick, untimed');
      assertEqual(
        silhouetteScoring('world').join(' | '),
        'An outline scores by the guess that names it: 10, 9, 7, 6, 4, then 3. | An outline you don’t name scores 1 if you used every guess and one of them borders it. Otherwise it scores 0.',
        'Silhouette, World',
      );
      // A neighbour found counts on the World map only.
      assertEqual(silhouetteScoring('china')[1], 'An outline you don’t name scores 0.', 'Silhouette, China');
      assertEqual(
        charactersScoring().join(' | '),
        'A place found on the first try scores 10. On the second try it scores 5. | A place not found in two tries scores 0.',
        'Characters',
      );
      // A game is five questions of one level, each worth 20 (WM, 26 Dec 2026), in the World and in China alike.
      const levelGame = (level: 'easy' | 'medium' | 'hard') => Array.from({ length: 5 }, () => ({ level, marks: 20 }));
      assertEqual(
        flightScoring('world', levelGame('hard')).join(' | '),
        'A correct answer scores 20. The five questions add up to 100. | A wrong pick scores up to half as much: the further away it is, the more. | Showing the globe costs 10 marks. | A correct answer wins gold, or silver if you showed the globe. A wrong pick wins silver at half the question’s marks, and bronze from three tenths.',
        'Capital Flight, World',
      );
      assertEqual(flightScoring('china', levelGame('medium'))[0], 'A correct answer scores 20. The five questions add up to 100.', 'Capital Flight, China');
      // A game begun before then went from easy to hard, and is told by its own questions' marks.
      const mixed = (levels: Array<'easy' | 'medium' | 'hard'>) => levels.map((level) => ({ level }));
      assertEqual(
        flightScoring('world', mixed(['easy', 'easy', 'medium', 'medium', 'hard']))[0],
        'A correct answer scores 10 on an easy question, 20 on a normal one and 40 on a hard one. The five questions add up to 100.',
        'Capital Flight, World, an older game',
      );
      assertEqual(
        flightScoring('china', mixed(['medium', 'medium', 'medium', 'hard', 'hard']))[0],
        'A correct answer scores 14 on a normal question and 29 on a hard one. The five questions add up to 100.',
        'Capital Flight, China, an older game',
      );
    },
  },
];
