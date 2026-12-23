// The dial an estimate is answered on (src/engine/dial.ts): its stops, and the rules a hand is read by.
// Run by scripts/run-tests.ts.
import {
  chosenStop,
  dialScale,
  DWELL,
  EXACT,
  FAST,
  fineNear,
  FLING,
  inShort,
  inWords,
  LEAVE,
  leftExact,
  levelForSpeed,
  mainFrom,
  mainNear,
  nearestStop,
  OPEN,
  PITCH,
  placeAt,
  REST,
  runOnStop,
  sensedVelocity,
  SLOW,
  spotOf,
  startStop,
  stepFrom,
  STRAY,
  toThree,
  type DialKind,
} from '../../src/engine/dial.ts';
import { scoreEstimate } from '../../src/engine/scoring.ts';
import { TestCase, assert, assertEqual, realChina, realWorld } from './harness.ts';

const KINDS: DialKind[] = ['population', 'area', 'areaMiles'];
const KM2_IN_SQ_MI = 2.589988110336;
/** Two values, or two lists of them, are the same. */
const same = <T>(actual: T, expected: T, message: string): void => assertEqual(JSON.stringify(actual), JSON.stringify(expected), message);
/** A figure's digits with the noughts at either end taken off: 14.3 million is 143. */
const digits = (value: number): string => value.toPrecision(12).replace(/[.-]/g, '').replace(/e.*$/, '').replace(/^0+/, '').replace(/0+$/, '');

export const dialTests: TestCase[] = [
  {
    name: 'The dial: every stop is a figure of three digits, in order, from one end of its scale to the other',
    run: () => {
      const ends: Record<DialKind, [number, number]> = { population: [1_000, 2_000_000_000], area: [1, 20_000_000], areaMiles: [0.1, 8_000_000] };
      for (const kind of KINDS) {
        const scale = dialScale(kind);
        same([scale.stops[0], scale.stops[scale.stops.length - 1]], ends[kind], `${kind}: its ends`);
        for (let i = 0; i < scale.stops.length; i += 1) {
          assert(digits(scale.stops[i]).length <= 3, `${kind}: ${scale.stops[i]} has more than three digits`);
          if (i) assert(scale.stops[i] > scale.stops[i - 1], `${kind}: ${scale.stops[i]} is not above ${scale.stops[i - 1]}`);
        }
        // Every figure of three digits is there: 900 to each power of ten.
        assertEqual(scale.stops[900] / scale.stops[0], 10, `${kind}: 900 stops to a power of ten`);
        assertEqual(dialScale(kind), scale, `${kind}: built once`);
      }
      assertEqual(dialScale('population').stops.includes(14_300_000), true, '14.3 million people');
      assertEqual(dialScale('area').stops.includes(78_900), true, '78.9 thousand km²');
      assertEqual(dialScale('areaMiles').stops.includes(0.78), true, 'Monaco, 0.78 sq mi');
    },
  },
  {
    name: 'The dial: the quick stops are among the finer ones, and the finer ones among all of them',
    run: () => {
      for (const kind of KINDS) {
        const scale = dialScale(kind);
        assertEqual(scale.mainStop.length, scale.main.length, `${kind}: a stop for each main figure`);
        scale.mainStop.forEach((stop, k) => {
          assertEqual(scale.stops[stop], scale.main[k], `${kind}: main stop ${k}`);
          assertEqual(scale.at[stop], k, `${kind}: main stop ${k} sits at ${k}`);
          assert(scale.fineStop.includes(stop), `${kind}: ${scale.main[k]} is a quick stop but not a finer one`);
        });
        for (let j = 1; j < scale.fineStop.length; j += 1) assert(scale.fineStop[j] > scale.fineStop[j - 1], `${kind}: the finer stops are in order`);
        // Ten quick stops and thirty finer ones to each power of ten.
        same(scale.main.slice(0, 10).map((v) => Number((v / scale.main[0]).toPrecision(3))), [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8], `${kind}: the quick stops`);
        assertEqual(scale.fineStop.filter((stop) => scale.stops[stop] < scale.main[10]).length, 30, `${kind}: thirty finer stops`);
        // It starts in the middle of its scale, on a quick stop.
        assert(scale.mainStop.includes(startStop(scale)), `${kind}: starts on a quick stop`);
      }
      same([dialScale('population').stops[startStop(dialScale('population'))], dialScale('area').stops[startStop(dialScale('area'))]], [1_500_000, 5_000], 'where each starts');
    },
  },
  {
    name: 'The dial: every place in the game is on its scale, within reach of full marks',
    run: () => {
      for (const unit of [...realWorld.units, ...realChina.units]) {
        const figures: Array<[DialKind, number]> = [
          ['population', unit.population.value],
          ['area', unit.areaKm2.value],
          ['areaMiles', unit.areaKm2.value / KM2_IN_SQ_MI],
        ];
        for (const [kind, truth] of figures) {
          const scale = dialScale(kind);
          assert(truth >= scale.stops[0] && truth <= scale.stops[scale.stops.length - 1], `${unit.name}: ${truth} is off the ${kind} scale`);
          const answer = scale.stops[nearestStop(scale, truth)];
          assert(Math.max(answer / truth, truth / answer) < 1.006, `${unit.name}: the nearest ${kind} stop to ${truth} is ${answer}`);
          // The nearest of all the stops earns full marks today, and so does the nearest finer stop (never more than 1.07 times out).
          const fine = scale.stops[fineNear(scale, scale.at[nearestStop(scale, truth)])];
          const inKm2 = (value: number): number => (kind === 'areaMiles' ? value * KM2_IN_SQ_MI : value);
          const actual = kind === 'population' ? unit.population.value : unit.areaKm2.value;
          assertEqual(scoreEstimate(inKm2(answer), actual), 5000, `${unit.name}: ${kind}, the exact stop`);
          assert(Math.max(fine / truth, truth / fine) < 1.07, `${unit.name}: the nearest finer ${kind} stop to ${truth} is ${fine}`);
          assertEqual(scoreEstimate(inKm2(fine), actual), 5000, `${unit.name}: ${kind}, the finer stop`);
        }
      }
    },
  },
  {
    name: 'The dial: a place on the scale and its spot among the stops are two readings of one thing',
    run: () => {
      for (const kind of KINDS) {
        const scale = dialScale(kind);
        for (const spot of [0, 1, 17.25, 450.5, 899, 900, 2345.75, scale.stops.length - 1]) {
          const back = spotOf(scale, placeAt(scale, spot));
          assert(Math.abs(back - spot) < 1e-6, `${kind}: spot ${spot} came back as ${back}`);
        }
        assertEqual(mainNear(scale, 12.4), scale.mainStop[12], `${kind}: the quick stop nearest 12.4`);
        assertEqual(mainNear(scale, -3), scale.mainStop[0], `${kind}: never off the low end`);
        assertEqual(mainNear(scale, 999), scale.mainStop[scale.main.length - 1], `${kind}: never off the high end`);
      }
      const people = dialScale('population');
      const at = (value: number): number => people.stops.indexOf(value);
      // Between 1.5 and 2 million the finer stops are 1.6, 1.7, 1.8 and 1.9 million.
      assertEqual(people.stops[fineNear(people, people.at[at(1_740_000)])], 1_700_000, 'the finer stop nearest 1.74 million');
      assertEqual(people.stops[nearestStop(people, 1_408_975_000)], 1_410_000_000, 'the stop nearest China');
      assertEqual(people.stops[nearestStop(people, 5)], 1_000, 'under the scale: its low end');
    },
  },
  {
    name: 'The dial: a quick hand gets the quick stops, a slow one the finer ones, and a resting one every figure',
    run: () => {
      const people = dialScale('population');
      const at = (value: number): number => people.stops.indexOf(value);
      const place = people.at[at(1_720_000)];
      const spot = at(1_720_000);
      assertEqual(people.stops[chosenStop(people, 0, place, spot, at(1_500_000))], 1_500_000, 'quick: 1.72 million reads 1.5 million');
      assertEqual(people.stops[chosenStop(people, 1, place, spot, at(1_500_000))], 1_700_000, 'slow: 1.7 million');
      assertEqual(people.stops[chosenStop(people, 2, place, spot, at(1_500_000))], 1_720_000, 'resting: 1.72 million');
      // In the exact steps there is a little give, so a hand half way between two figures does not flicker.
      assertEqual(chosenStop(people, 2, place, spot + 0.5, spot), spot, 'half a step: it stays');
      assertEqual(chosenStop(people, 2, place, spot + 0.7, spot), spot + 1, 'seven tenths: it moves');
      assertEqual(chosenStop(people, 2, place, -4, 0), 0, 'never off the end');
    },
  },
  {
    name: 'The dial: − and + move by a finer stop, or an exact step once those are in; Page Up and Down by a quick stop',
    run: () => {
      const people = dialScale('population');
      const at = (value: number): number => people.stops.indexOf(value);
      const stepped = (level: 0 | 1 | 2, from: number, by: 1 | -1): number => people.stops[stepFrom(people, level, at(from), by)];
      same([stepped(0, 1_500_000, 1), stepped(1, 1_500_000, -1)], [1_600_000, 1_400_000], 'from a finer stop');
      same([stepped(1, 1_740_000, 1), stepped(1, 1_740_000, -1)], [1_800_000, 1_700_000], 'from between two: to the next one either way');
      same([stepped(2, 1_740_000, 1), stepped(2, 1_740_000, -1)], [1_750_000, 1_730_000], 'exact steps');
      same([stepped(1, 1_000, -1), stepped(2, 1_000, -1), stepped(1, 2_000_000_000, 1), stepped(2, 2_000_000_000, 1)], [1_000, 1_000, 2_000_000_000, 2_000_000_000], 'the ends');
      assertEqual(stepped(1, 9_500_000, 1), 10_000_000, 'over a power of ten');
      const paged = (from: number, by: 1 | -1): number => people.stops[mainFrom(people, at(from), by)];
      same([paged(1_500_000, 1), paged(1_500_000, -1)], [2_000_000, 1_200_000], 'from a quick stop');
      same([paged(1_740_000, 1), paged(1_740_000, -1)], [2_000_000, 1_500_000], 'from between two');
      same([paged(1_000, -1), paged(2_000_000_000, 1)], [1_000, 2_000_000_000], 'the ends');
    },
  },
  {
    name: 'The dial: the speed rules, with the settings WM tuned by hand on an iPhone (22 Dec 2026)',
    run: () => {
      // Copied from the working page, never re-derived: a change here is a change to how the dial feels.
      same([SLOW, FAST, DWELL, REST, STRAY, LEAVE, EXACT, PITCH, OPEN, FLING], [80, 340, 140, 1000, 8, 24, 10, 16, 4, 260], 'the settings');
      // Over FAST: the quick stops only, at once.
      same([levelForSpeed(1, 341, null), levelForSpeed(0, 341, null), levelForSpeed(1, 340, null)], [0, 0, 1], 'a quick hand');
      // Under SLOW for DWELL: the finer stops come in. Between the two speeds nothing changes.
      same([levelForSpeed(0, 79, 139), levelForSpeed(0, 79, 140), levelForSpeed(0, 79, null), levelForSpeed(0, 80, 500)], [0, 1, 0, 0], 'a slow hand');
      same([levelForSpeed(0, 200, 500), levelForSpeed(1, 200, null)], [0, 1], 'in between');
      // The exact steps are not left by speed alone, but by moving off: more than LEAVE px inside 120 ms.
      same([levelForSpeed(2, 5000, null), levelForSpeed(2, 0, 5000)], [2, 2], 'speed leaves the exact steps alone');
      same([leftExact(24), leftExact(25), leftExact(-25)], [false, true, true], 'moving off');
      // A speeding hand is believed at once, a slowing one over about a tenth of a second.
      const faster = sensedVelocity(0, 16, 16); // 1,000 px a second, from rest
      const slower = sensedVelocity(1000, 0, 16); // stopped, from 1,000
      assert(faster > 450 && faster < 500, `speeding up: ${faster}`);
      assert(slower > 820 && slower < 850, `slowing down: ${slower}`);
      // Let go at speed: it runs on to a quick stop, a third of a second's travel away, and never off the scale.
      const people = dialScale('population');
      assertEqual(runOnStop(people, 32, -FLING * 2), people.mainStop[43], 'to the left: up the scale');
      assertEqual(runOnStop(people, 32, FLING * 2), people.mainStop[21], 'to the right: down it');
      same([runOnStop(people, 2, 9000), runOnStop(people, 60, -9000)], [people.mainStop[0], people.mainStop[63]], 'the ends');
    },
  },
  {
    name: 'The dial: figures in words, as they are said',
    run: () => {
      same([14_300_000, 78_900, 728, 1_000, 2_000_000_000, 1_500_000, 0.78].map(inWords), ['14.3 million', '78.9 thousand', '728', '1 thousand', '2 billion', '1.5 million', '0.78'], 'in words');
      // With the exact steps in, three digits always, the noughts kept.
      same([14_000_000, 78_900, 728, 1_000, 2_000_000_000, 5.5, 0.1].map(toThree), ['14.0 million', '78.9 thousand', '728', '1.00 thousand', '2.00 billion', '5.50', '0.100'], 'three digits');
      same([14_300_000, 78_900, 728, 2_000_000_000].map(inShort), ['14.3M', '78.9K', '728', '2B'], 'under a tick');
    },
  },
];
