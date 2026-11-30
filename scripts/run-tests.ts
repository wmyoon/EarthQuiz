import { sampleChinaRegistry } from '../src/data/sample-china-registry.ts';
import { sampleWorldRegistry } from '../src/data/sample-world-registry.ts';
import { evaluateLocationQuestion, evaluateOutlineTextQuestion, evaluateTextQuestion } from '../src/lib/quiz.ts';
import { ratioError, scoreArea, scoreBand, scoreLocation, scorePopulation } from '../src/lib/scoring.ts';
import { parseHumanNumber, shortChineseName, shortEnglishName } from '../src/lib/strings.ts';
import { chinaAlbers, equalEarth, lambertAzimuthal } from '../src/lib/projection.ts';
import fs from 'node:fs';
import { geometryToFittedPath, isPointInsideGeometry, outlinePolygons } from '../src/lib/geo.ts';
import { normalizeChina, normalizeWorld } from '../src/lib/registry.ts';

type TestCase = {
  name: string;
  run: () => void;
};

const assertEqual = <T>(actual: T, expected: T, message: string): void => {
  if (actual !== expected) {
    throw new Error(`${message} (expected: ${String(expected)}, actual: ${String(actual)})`);
  }
};

const assert = (condition: boolean, message: string): void => {
  if (!condition) {
    throw new Error(message);
  }
};

const usa = sampleWorldRegistry.units.find((unit) => unit.id === 'USA');
const palau = sampleWorldRegistry.units.find((unit) => unit.id === 'PLW');
const guangdong = sampleChinaRegistry.units.find((unit) => unit.id === 'CN-GD');

if (!usa || !palau || !guangdong) {
  throw new Error('Missing required sample units, cannot run tests.');
}

// The shipped browser data, so geometry tests run on what players actually get.
const readData = (file: string) => JSON.parse(fs.readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8'));
const realWorld = normalizeWorld(readData('country-registry.min.json'));
const realChina = normalizeChina(readData('prc-province-registry.min.json'));

const tests: TestCase[] = [
  {
    name: 'Estimate tiers on ratio error: x1.1 -> 100, x1.25 -> 75, x1.5 -> 50, x2 -> 30, x3 -> 10, beyond -> 0',
    run: () => {
      assertEqual(scorePopulation(0.1), 100, '10%');
      assertEqual(scorePopulation(0.25), 75, '25%');
      assertEqual(scorePopulation(0.5), 50, 'x1.5');
      assertEqual(scorePopulation(1), 30, 'x2');
      assertEqual(scorePopulation(2), 10, 'x3');
      assertEqual(scorePopulation(2.01), 0, 'beyond x3');
      assertEqual(scoreArea(0.25), 75, 'area shares tiers');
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
    name: 'Hint penalty subtracts 15 and floors at 0',
    run: () => {
      const r = evaluateTextQuestion('capital', palau, 'Koror', true);
      assert(r !== null, 'result');
      assertEqual(r.finalScore, 85, 'penalty');
    },
  },
  {
    name: 'Location score: inside boundary gives 100',
    run: () => {
      const result = evaluateLocationQuestion(usa, { ...usa.labelPoint }, false);
      assert(result !== null, 'Location result should not be null');
      assertEqual(result.rawScore, 100, 'Inside-boundary location should score 100');
    },
  },
  {
    name: 'Capital aliases accepted across datasets',
    run: () => {
      const palauResult = evaluateTextQuestion('capital', palau, 'Koror', false);
      assert(palauResult !== null, 'Palau capital result should not be null');
      assert(palauResult.isCorrect, 'Palau alias should be marked correct');

      const gdResult = evaluateTextQuestion('capital', guangdong, 'Canton', false);
      assert(gdResult !== null, 'Guangdong capital result should not be null');
      assert(gdResult.isCorrect, 'Guangdong alias should be marked correct');
    },
  },
  {
    name: 'Location score: world radius gives partial credit at 500 km',
    run: () => {
      const score = scoreLocation(500, { zeroCreditKm: 1200 });
      assert(score > 50 && score < 70, `expected 50-70, got ${score}`);
      assertEqual(scoreLocation(1200, { zeroCreditKm: 1200 }), 0, 'zero at radius');
    },
  },
  {
    name: 'Location feedback names the unit that was tapped',
    run: () => {
      const result = evaluateLocationQuestion(palau, { ...usa.labelPoint }, false, {
        scope: 'world',
        units: sampleWorldRegistry.units,
      });
      assert(result !== null && result.guessLabel.startsWith(usa.name), `got ${result?.guessLabel}`);
    },
  },
  {
    name: 'Number parsing accepts words, suffixes, km² and Chinese units',
    run: () => {
      assertEqual(parseHumanNumber('8.2 million'), 8_200_000, 'million');
      assertEqual(parseHumanNumber('650k km²'), 650_000, 'km²');
      assertEqual(parseHumanNumber('1.4b'), 1_400_000_000, 'b');
      assertEqual(parseHumanNumber('3万'), 30_000, '万');
      assertEqual(parseHumanNumber('abc'), null, 'garbage');
      assertEqual(parseHumanNumber('1.4bn'), 1_400_000_000, 'bn');
      assertEqual(parseHumanNumber('45 mn'), 45_000_000, 'mn');
      assertEqual(parseHumanNumber('~50m'), 50_000_000, 'tilde');
      assertEqual(parseHumanNumber('about 5m'), 5_000_000, 'about');
      assertEqual(parseHumanNumber('650,000 km'), 650_000, 'km');
      assertEqual(parseHumanNumber('1,234,567'), 1_234_567, 'thousands');
      assertEqual(parseHumanNumber('1,2m'), 1_200_000, 'decimal comma');
      assertEqual(parseHumanNumber('1e400'), null, 'infinite');
      assertEqual(parseHumanNumber('5 millions'), 5_000_000, 'plural');
      assertEqual(parseHumanNumber('5 Mio'), 5_000_000, 'mio');
      assertEqual(parseHumanNumber('3.000.000'), 3_000_000, 'dotted thousands');
      assertEqual(parseHumanNumber('1.5m'), 1_500_000, 'decimal still works');
      assertEqual(parseHumanNumber('2.5'), 2.5, 'plain decimal');
    },
  },
  {
    name: 'Chinese and English admin suffixes are stripped for the name question',
    run: () => {
      assertEqual(shortChineseName('广西壮族自治区'), '广西', 'Guangxi zh');
      assertEqual(shortChineseName('香港特别行政区'), '香港', 'HK zh');
      assertEqual(shortChineseName('黑龙江省'), '黑龙江', 'HLJ zh');
      assertEqual(shortEnglishName('Xinjiang Uyghur Autonomous Region'), 'Xinjiang', 'XJ en');
      assertEqual(shortEnglishName('Beijing Municipality'), 'Beijing', 'BJ en');
    },
  },
  {
    name: 'Score bands: 75+ strong, 30+ medium, else weak',
    run: () => {
      assertEqual(scoreBand(100), 'strong', '100');
      assertEqual(scoreBand(50), 'medium', '50');
      assertEqual(scoreBand(0), 'weak', '0');
    },
  },
  {
    name: 'Accents and punctuation are ignored when matching names',
    run: () => {
      const gd = evaluateTextQuestion('capital', guangdong, 'guangzhou', false);
      assert(gd !== null && gd.isCorrect, 'case');
      const fake = { ...palau, capitalPrimary: 'Bogotá', capitalAliases: [] };
      const r = evaluateTextQuestion('capital', fake, 'Bogota', false);
      assert(r !== null && r.isCorrect, 'Bogota should match Bogotá');
    },
  },
  {
    name: "Another unit's exact name scores 0 with a 'That's X' message, not spelling credit",
    run: () => {
      const units = sampleChinaRegistry.units;
      const target = units.find((u) => u.id !== guangdong.id && u.name !== guangdong.name);
      assert(Boolean(target), 'need a second unit');
      const r = evaluateOutlineTextQuestion(target!, guangdong.name, false, units);
      assert(r !== null && r.rawScore === 0 && r.feedback.startsWith("That's"), `got ${r?.rawScore} ${r?.feedback}`);
    },
  },
  {
    name: 'Projections round-trip and preserve area (Equal Earth, Albers)',
    run: () => {
      for (const proj of [equalEarth, chinaAlbers]) {
        for (const [lng, lat] of [[105, 35], [73.5, 39], [134, 53], [-120, 60], [20, -30]]) {
          const [x, y] = proj.forward(lng, lat);
          const back = proj.inverse(x, y);
          assert(back !== null && Math.abs(back[0] - lng) < 1e-9 && Math.abs(back[1] - lat) < 1e-9, `round trip ${lng},${lat}`);
        }
        const cell = (lat: number): number => {
          const [x0, y0] = proj.forward(100, lat);
          const [x1] = proj.forward(100.01, lat);
          const [, y2] = proj.forward(100, lat + 0.01);
          return (Math.abs(x1 - x0) * Math.abs(y2 - y0)) / Math.cos(((lat + 0.005) * Math.PI) / 180);
        };
        assert(Math.abs(cell(60) / cell(10) - 1) < 1e-3, 'equal-area');
      }
    },
  },
  {
    name: 'Outline previews keep true proportions (no east-west stretch at high latitude)',
    run: () => {
      // A 1 degree by 1 degree square at 60N is twice as tall as it is wide on the ground.
      const square = { type: 'Polygon' as const, coordinates: [[[10, 60], [11, 60], [11, 61], [10, 61], [10, 60]]] };
      const nums = geometryToFittedPath(square, 400, 400, 0).match(/-?\d+(\.\d+)?/g)!.map(Number);
      const xs = nums.filter((_, i) => i % 2 === 0);
      const ys = nums.filter((_, i) => i % 2 === 1);
      const ratio = (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys));
      assert(Math.abs(ratio - 0.5) < 0.03, `expected width/height ~0.5, got ${ratio.toFixed(3)}`);
      const laea = lambertAzimuthal(0, 0);
      assert(Math.abs(laea(0, 0)[0]) < 1e-12, 'centre maps to origin');
    },
  },
  {
    name: 'Outline previews keep nearby islands and drop distant overseas territory',
    run: () => {
      const box = (x: number, y: number, s: number) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
      const g = { type: 'MultiPolygon' as const, coordinates: [box(0, 50, 5), box(5.2, 50, 1), box(60, 0, 2)] };
      assertEqual(outlinePolygons(g).length, 2, 'main + near island, not the far territory');
    },
  },
  {
    name: "Point-in-shape on real data: no place contains another place's label point (prime-meridian wrap bug)",
    run: () => {
      for (const registry of [realWorld, realChina]) {
        for (const target of registry.units) {
          assert(isPointInsideGeometry(target.labelPoint, target.geometry), `${target.id} label point outside its own shape`);
          const stray = registry.units.find((other) => other.id !== target.id && isPointInsideGeometry(other.labelPoint, target.geometry));
          assert(!stray, `${target.id} wrongly contains ${stray?.id}'s label point`);
        }
      }
      const mali = realWorld.units.find((u) => u.id === 'MLI')!;
      const r = evaluateLocationQuestion(mali, { lat: 14.97, lng: 102.1 }, false, { scope: 'world', units: realWorld.units });
      assert(r !== null && r.rawScore === 0, `a pin in Thailand must not score on Mali (got ${r?.rawScore})`);
    },
  },
];

let passed = 0;

tests.forEach((test, index) => {
  try {
    test.run();
    passed += 1;
    console.log(`PASS ${index + 1}/${tests.length} - ${test.name}`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`FAIL ${index + 1}/${tests.length} - ${test.name}: ${reason}`);
  }
});

console.log(`\nSummary: ${passed}/${tests.length} tests passed.`);
if (passed !== tests.length) {
  process.exitCode = 1;
}
