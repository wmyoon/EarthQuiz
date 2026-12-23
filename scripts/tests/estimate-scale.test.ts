// The scale under an estimate's answer (src/engine/estimateScale.ts; WM, 23 Dec 2026). Run by scripts/run-tests.ts.
import { figureIn, HALF_AND_DOUBLE, landing, MEDAL_STRETCHES } from '../../src/engine/estimateScale.ts';
import { evaluateTextQuestion, skippedResult } from '../../src/engine/questions.ts';
import { markOf, scoreBand, scoreEstimate } from '../../src/engine/scoring.ts';
import type { GeoUnitRecord } from '../../src/types.ts';
import { TestCase, assert, assertEqual } from './harness.ts';

const ACTUAL = 78_871;
/** The colour a place on the line has, or none past the bronze. */
const under = (at: number): string => [...MEDAL_STRETCHES].reverse().find(({ reach }) => Math.abs(at - 50) <= reach + 1e-6)?.band ?? 'none';

export const estimateScaleTests: TestCase[] = [
  {
    name: 'The scale: the colour under the arrow is always the medal the estimate won, and off the line is always 0',
    run: () => {
      for (let times = 1; times < 6; times += 0.0037) {
        for (const guess of [ACTUAL * times, ACTUAL / times]) {
          const score = scoreEstimate(guess, ACTUAL);
          const { at, past } = landing(guess, ACTUAL);
          const said = `${times.toFixed(4)} times ${guess > ACTUAL ? 'too big' : 'too small'}`;
          assertEqual(Boolean(past), markOf(score) === 0, `${said}: off the line only for a 0`);
          const medal = markOf(score) >= 3 ? scoreBand(score) : 'none';
          assertEqual(past ? 'none' : under(at), medal, `${said}: a ${markOf(score)}`);
          assert(at >= 0 && at <= 100, `${said}: on the line's own width`);
        }
      }
    },
  },
  {
    name: 'The scale: the answer is in the middle, half and double are the ends of the bronze, and too small is as far left as too big is right',
    run: () => {
      assertEqual(landing(ACTUAL, ACTUAL).at, 50, 'spot on');
      assertEqual(MEDAL_STRETCHES[0].reach, HALF_AND_DOUBLE, 'the bronze ends at half and at double');
      assertEqual(MEDAL_STRETCHES.map(({ band }) => band).join(), 'close,good,great', 'widest first, so each is drawn over the last');
      assert(MEDAL_STRETCHES[0].reach > MEDAL_STRETCHES[1].reach && MEDAL_STRETCHES[1].reach > MEDAL_STRETCHES[2].reach, 'and each narrower');
      for (const times of [1.1, 1.5, 2, 2.9]) assertEqual((landing(ACTUAL * times, ACTUAL).at + landing(ACTUAL / times, ACTUAL).at).toFixed(6), '100.000000', `${times} times`);
      assertEqual(JSON.stringify(landing(ACTUAL * 3, ACTUAL)), JSON.stringify({ at: 100 }), 'three times is the end of the line, and on it');
      assertEqual(landing(ACTUAL / 20, ACTUAL).past, 'low', 'far too small: off the left');
      assertEqual(landing(ACTUAL * 20, ACTUAL).past, 'high', 'far too big: off the right');
    },
  },
  {
    name: 'The scale: the figure said is read back from the round’s own words, and a skipped question has none',
    run: () => {
      const unit = { id: 'CZE', name: 'Czech Republic', capitalPrimary: 'Prague', population: { value: 10_905_028 }, areaKm2: { value: ACTUAL } } as unknown as GeoUnitRecord;
      const said = (kind: 'population' | 'area', text: string): number | null => figureIn(evaluateTextQuestion(kind, unit, text, false)!.guessLabel);
      assertEqual(said('area', '120000'), 120_000, 'an area');
      assertEqual(said('area', '2.589988110336'), 2.59, 'one square mile, kept to a hundredth');
      assertEqual(said('population', '1450000000'), 1_450_000_000, 'a population');
      assertEqual(figureIn(skippedResult('area', unit, false).guessLabel), null, 'skipped');
    },
  },
];
