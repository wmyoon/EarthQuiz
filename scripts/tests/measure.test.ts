// Metric or imperial (lib/measure.ts): what a player reads, and what they type back. Everything is scored, kept and
// sent in kilometres and km². Run by scripts/run-tests.ts.
import { parseGuess } from '../../src/app/roundHelpers.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import { placeFacts } from '../../src/engine/facts.ts';
import { pinpointPool, tierLine, TIERS } from '../../src/engine/pinpoint.ts';
import { figureSource } from '../../src/engine/sources.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { evaluateLocationQuestion, evaluateTextQuestion, questionHint, questionPrompt } from '../../src/engine/questions.ts';
import { areaLimit, areaText, distanceText, inMeasure, roughDistanceText, typedInKm2 } from '../../src/lib/measure.ts';
import { parseHumanNumber } from '../../src/lib/strings.ts';
import { assert, assertEqual, readData, realChina, realWorld, TestCase } from './harness.ts';

/** "sq mi" is kept together by a space that never breaks. */
const plain = (text: string): string => text.replace(/\u00a0/g, ' ');
const miles = (text: string): string => plain(inMeasure(text, 'imperial'));
const world = (id: string) => realWorld.units.find((unit) => unit.id === id)!;

export const measureTests: TestCase[] = [
  {
    name: 'A clue’s distance (Silhouette, World): the nearest 100 km, "under 100 km" below that; miles are the rounded km again, to 10; exact distances are as they were',
    run: () => {
      const cases: Array<[number, string, string]> = [
        [0, 'under 100 km', 'under 60 mi'],
        [6, 'under 100 km', 'under 60 mi'],
        [99.9, 'under 100 km', 'under 60 mi'],
        [100, '100 km', '60 mi'],
        [149, '100 km', '60 mi'],
        [150, '200 km', '120 mi'],
        [1234, '1,200 km', '750 mi'],
        [1251, '1,300 km', '810 mi'],
        [4469, '4,500 km', '2,800 mi'],
        [19940, '19,900 km', '12,370 mi'],
      ];
      // Miles say no more than kilometres do: every distance within one 100 km step reads the same in both.
      for (let km = 100; km < 20000; km += 37) {
        const step = Math.round(km / 100) * 100;
        assertEqual(roughDistanceText(km, 'imperial'), roughDistanceText(step, 'imperial'), `${km} km in miles`);
      }
      for (const [km, metric, imperial] of cases) {
        assertEqual(roughDistanceText(km, 'metric'), metric, `${km} km, metric`);
        assertEqual(roughDistanceText(km, 'imperial'), imperial, `${km} km, imperial`);
      }
      // Capital Flight and the rest keep the exact figure.
      assertEqual(distanceText(1234, 'metric'), '1,234 km', 'exact, metric');
      assertEqual(distanceText(1234, 'imperial'), '767 mi', 'exact, imperial');
    },
  },
  {
    name: 'Imperial: areas and distances read in square miles and miles; metric is as it was',
    run: () => {
      const areas: Array<[number, string, string]> = [
        [2, '2 km²', '0.8 sq mi'],
        [20, '20 km²', '7.7 sq mi'],
        [26, '26 km²', '10 sq mi'],
        [236_800, '236,800 km²', '91,429 sq mi'],
        [17_098_246, '17,098,246 km²', '6,601,670 sq mi'],
      ];
      for (const [km2, metric, imperial] of areas) {
        assertEqual(areaText(km2, 'metric'), metric, `${km2} km², metric`);
        assertEqual(plain(areaText(km2, 'imperial')), imperial, `${km2} km², imperial`);
      }
      assertEqual(distanceText(155, 'metric'), '155 km', 'a distance, metric');
      assertEqual(distanceText(155, 'imperial'), '96 mi', 'a distance, imperial');
      assertEqual(areaLimit(30_000, 'metric'), '30,000 km²', 'a limit, metric');
      assertEqual(plain(areaLimit(30_000, 'imperial')), '11,600 sq mi', 'a limit stays a round number');
      // The hint's powers of ten are worked out in the player's units: Laos is 236,800 km², 91,429 square miles.
      assertEqual(questionHint('area', world('LAO')), 'Order of magnitude: 100K to 1M km².', 'the hint, metric');
      assertEqual(plain(questionHint('area', world('LAO'), 'imperial')), 'Order of magnitude: 10K to 100K sq mi.', 'the hint, imperial');
    },
  },
  {
    name: 'A question about a figure has no date in it; its answer names the source, and when the figure is of',
    run: () => {
      for (const [scope, registry] of [['world', realWorld], ['china', realChina]] as const) {
        for (const unit of registry.units) {
          for (const dimension of ['population', 'area'] as const) {
            const asked = questionPrompt(dimension, unit, scope);
            assert(!/\d{4}/.test(asked), asked);
            const source = figureSource(dimension, unit) ?? '';
            assert(source.length > 0 && source.length <= 48 && !/undefined|http|-\d\d/.test(source), `${unit.id} ${dimension}: "${source}"`);
          }
          assertEqual(figureSource('capital', unit), null, 'no figure, no source');
        }
      }
      const says = (units: typeof realWorld.units, id: string) => (['population', 'area'] as const).map((d) => figureSource(d, units.find((u) => u.id === id)!)).join(' | ');
      assertEqual(says(realWorld.units, 'FRA'), 'World Bank, 2024 | CIA World Factbook, 2026', 'an area corrected by hand');
      assertEqual(says(realWorld.units, 'PER'), 'World Bank, 2024 | World Bank, 2023', 'the World');
      assertEqual(says(realWorld.units, 'XKX'), 'World Bank, 2022 | CIA World Factbook, 2023', 'Kosovo');
      assertEqual(says(realChina.units, 'CN-GD'), 'NBS Yearbook 2026, end of 2025 | NBS Yearbook 2024', 'a province');
      assertEqual(says(realChina.units, 'CN-HK'), 'Hong Kong C&SD, end of 2025 | Hong Kong Government', 'Hong Kong');
      // Home opens an answer from the facts files: the same sources.
      const light = lightUnitsFromFacts(readData('world-facts.json') as FactsFile);
      assertEqual(says(light, 'FRA'), 'World Bank, 2024 | CIA World Factbook, 2026', 'from the facts file');
    },
  },
  {
    name: 'Imperial: every line made in kilometres reads in miles, and no name is touched',
    run: () => {
      assertEqual(miles("Estimate Laos's area in km²."), "Estimate Laos's area in sq mi.", 'a unit with no figure');
      assertEqual(miles('Peru, 1,204 km from the border'), 'Peru, 748 mi from the border', 'a pin');
      assertEqual(
        miles('Full marks inside the border; then points halve roughly every 1,076 km. Within 155 km counts as knowing it.'),
        'Full marks inside the border; then points halve roughly every 669 mi. Within 96 mi counts as knowing it.',
        'how a pin is scored',
      );
      const said: string[] = [];
      for (const [scope, registry] of [['world', realWorld], ['china', realChina]] as const) {
        const facts = readData(`${scope}-facts.json`) as FactsFile;
        for (const unit of registry.units) {
          for (const name of [unit.name, unit.nameLocal ?? '', unit.capitalPrimary, ...unit.aliases, ...unit.capitalAliases]) {
            assertEqual(inMeasure(name, 'imperial'), name, 'a name');
          }
          said.push(questionPrompt('area', unit, scope));
          const area = evaluateTextQuestion('area', unit, '1000', false)!;
          const pin = evaluateLocationQuestion(unit, { lng: unit.centroid.lng + 3, lat: unit.centroid.lat - 3 }, false, { scope, units: registry.units })!;
          for (const result of [area, pin]) said.push(result.feedback, result.guessLabel, result.answerLabel, result.detail ?? '');
          said.push(...placeFacts(facts.units.find(({ id }) => id === unit.id)!, facts).map(({ text }) => text));
        }
        said.push(...TIERS[scope].map((tier) => tierLine(scope, tier, (option) => pinpointPool(scope, registry.units, option, 'all').length)));
      }
      assert(said.filter((line) => /\bkm/.test(line)).length > 1000, 'the lines are the ones with units');
      const left = said.map(miles).filter((line) => /\bkm|\d\s?²/.test(line));
      assert(!left.length, `still in kilometres: ${left.slice(0, 3).join(' | ')}`);
      assert(said.every((line) => inMeasure(line, 'metric') === line), 'metric: as they were made');
    },
  },
  {
    name: 'Imperial: a typed area counts as the same area in km², whatever it is typed in',
    run: () => {
      const positive = (value: number | null): number | null => (value !== null && value > 0 ? value : null);
      const km2 = (text: string, measure: 'metric' | 'imperial'): number | null => positive(parseGuess('area', text, measure).parsedRaw);
      const near = (actual: number | null, expected: number, what: string): void =>
        assert(actual !== null && Math.abs(actual / expected - 1) < 1e-9, `${what}: ${actual} is not ${expected}`);
      near(km2('250', 'imperial'), 647.497027584, 'square miles');
      near(km2('1.2m', 'imperial'), 3_107_985.7324032, 'with the million button');
      near(km2('1,5', 'imperial'), 3.884982165504, 'a decimal comma');
      assertEqual(km2('236800', 'metric'), 236_800, 'metric is untouched');
      assertEqual(parseGuess('area', ' 236.8k ', 'metric').typed, ' 236.8k ', 'metric: sent as it was typed');
      // A unit typed after the number says what was meant.
      assertEqual(km2('236,800 km²', 'imperial'), 236_800, 'km² typed by a player on Imperial');
      for (const text of ['250 sq mi', '250 square miles', '250 sq. mi.', '250 mi²', '250mi2']) near(km2(text, 'metric'), 647.497027584, `"${text}" typed by a player on Metric`);
      for (const text of ['2 million', '2 mil', '2 mio', '2m']) assertEqual(km2(text, 'metric'), 2_000_000, `"${text}" is millions, not miles`);
      for (const text of ['', 'abc', '-5']) assertEqual(km2(text, 'imperial'), null, `"${text}" is no answer`);
      assertEqual(parseGuess('population', '5m', 'imperial').parsedRaw, 5_000_000, 'people are never converted');
      assertEqual(parseGuess('capital', '5 mi', 'imperial').typed, '5 mi', 'nor is a capital');
      // The same estimate earns the same points.
      const laos = world('LAO');
      for (const guess of [40_000, 91_429, 150_000, 2_000_000]) {
        const inMiles = evaluateTextQuestion('area', laos, parseGuess('area', String(guess), 'imperial').typed, false)!;
        const inKm2 = evaluateTextQuestion('area', laos, String(guess * 2.589988110336), false)!;
        assertEqual(inMiles.finalScore, inKm2.finalScore, `${guess} square miles`);
        assertEqual(inMiles.detail, inKm2.detail, `${guess} square miles, how far off`);
      }
    },
  },
  {
    name: 'Imperial: what was typed is what the answer says was typed',
    run: () => {
      const monaco = world('MCO');
      const said = (typed: string, measure: 'metric' | 'imperial'): string =>
        plain(inMeasure(evaluateTextQuestion('area', monaco, typedInKm2(typed, measure), false)!.guessLabel, measure));
      for (let typed = 1; typed < 9_000_000; typed = typed < 1000 ? typed + 1 : Math.round(typed * 1.07)) {
        assertEqual(parseHumanNumber(said(String(typed), 'imperial').replace(' sq mi', '')), typed, 'whole square miles');
      }
      for (const typed of ['0.1', '0.8', '2.5', '9.9']) assertEqual(said(typed, 'imperial'), `${typed} sq mi`, 'a tenth');
      assertEqual(said('2', 'metric'), '2 km²', 'metric');
    },
  },
];
