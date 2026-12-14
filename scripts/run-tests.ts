import type { QuestionResult } from '../src/types.ts';
import { sampleChinaRegistry } from '../src/data/sample-china-registry.ts';
import { sampleWorldRegistry } from '../src/data/sample-world-registry.ts';
import fs from 'node:fs';
import { evaluateLocationQuestion, evaluateOutlineTextQuestion, evaluateTextQuestion, clickedPlace, resolveClick, unitAtPoint, unitNearPoint } from '../src/engine/questions.ts';
import { knewItLocation, ratioError, scopeDiagonalKm, scoreBand, scoreByGuesses, scoreDistance, scoreEstimate, scoreName, speedBonus, srsRating } from '../src/engine/scoring.ts';
import { buildDailyQuestions, dailyNumber, formatCountdown, msUntilNextDaily, utcDay } from '../src/engine/daily.ts';
import { currentDayStreak, exportProgress, extendStreak, legacyStreak, migrateLegacy, parseProgressFile, STORE_VERSION, awardDailyXp, awardPracticeXp, legacyXp, loadDailyProgress, loadDayStreak, loadStore, pendingYesterdayDaily, recordDaily, saveDailyProgress, saveProgress, applyRoundToProgress, createEmptyProgress, loadCards, recordCards, recordReviewSession, HISTORY_LIMIT, loadHistory, recordScoredRound, sanitizeHistory, loadSettings, mapChoice, saveMapChoice, saveSettings, DAILY_DETAIL_DAYS, loadResultsData, loadXp, onSaveFailure, pruneDailies, STORE_KEY, storeParseCount, sanitizeCard, sanitizeSavedDaily, savingIsStopped, resumeSavingForTests, hasNewerStore, inOneWrite } from '../src/store/progress.ts';
import { dailyLabel, shareText } from '../src/engine/share.ts';
import { answersXp, chainRecordXp, chainXp, convertOldXp, dailyXp, levelFromXp, levelStep, practiceXp, replayStreak, reviewXp, streakMultiplier, xpForScore, xpToReach } from '../src/engine/levels.ts';
import { mergeForward, SavedRound } from '../src/store/round.ts';
import { applyRoundToCards, buildReviewQuestions, dueItems, reviewCard, unitSrsWeight, duePlaceCount } from '../src/engine/srs.ts';
import { bearingDeg, evaluateSilhouetteGuess, findPlace, guessedNeighbours, landNeighbours, MAX_GUESSES, silhouetteScore } from '../src/engine/silhouette.ts';
import { askFor, biggerPool, Carry, firstPair, MAX_STAY, MIN_RATIO, metricValue, nextInChain, nextPair, Pair, winner } from '../src/engine/bigger.ts';
import { applyRoundToPassport, earnsStamp, MEDAL_PERCENT, medalFor, nextMedal, percentOfFull, regionStandings, sanitizePassport, stampedIds } from '../src/engine/passport.ts';
import { parseHash, routeHash } from '../src/app/router.ts';
import { landShare, MAX_HALF_SPAN, MIN_LAND_SHARE, spotHalfSpan } from '../src/lib/spotFrame.ts';
import { placeToStudy } from '../src/engine/study.ts';
import { buildChoiceRound, CHOICE_SIZE, settleSpotLedger, SpotLedger, timedPoints } from '../src/engine/choice.ts';
import { orthographic, orthographicInvert, chinaAlbers, equalEarth, lambertAzimuthal } from '../src/lib/projection.ts';
import { buildCharacterRound, characterScore } from '../src/engine/characters.ts';
import { CHINA_ABBREVIATIONS } from '../src/data/china-abbreviations.ts';
import { filterOptions } from '../src/ui/NamePicker.tsx';
import { inRegion, pinpointPool, regionOptions, regionsOf, buildPinpointRound, chineseAsk, inTier, pinpointBestKey } from '../src/engine/pinpoint.ts';
import { CUES } from '../src/ui/sound.ts';
import '../src/surfaces/workerWindow.ts';
import { buildLandBuffers, GLOBE_RADIUS, landParts, toMessage, sliceLandBuffers } from '../src/surfaces/landBuild.ts';
import { decodeGlobe, GlobeFile } from '../src/data/globe.ts';
import { closeEnoughToSmallPlace, isSmallPlace, markerRing, markersFor, MIN_MARKER_KM, NEAR_KM, scopeMarkers } from '../src/lib/smallPlaces.ts';
import { combinedHistory, nextFreezeIn, recentByDay, roundsByMode, roundsToNextLevel, streakCalendar, streakFacts, xpByDay } from '../src/engine/results.ts';
import { formatTime, sprintFrame, sprintOrder, sprintPool, sprintRegions, sprintTime } from '../src/engine/sprint.ts';

/** In-memory localStorage, so the real store code runs under Node. */
const memoryStorage = (): void => {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
};
import { mulberry32 } from '../src/lib/random.ts';
import { scoreRound } from '../src/app/scoreRound.ts';
import type { RoundQuestion } from '../src/engine/picker.ts';
import { lightUnitsFromFacts, normalizeChina, normalizeWorld } from '../src/lib/registry.ts';
import zlib from 'node:zlib';
import { buildGraph, GraphFile, shortestRoutes } from '../src/data/graph.ts';
import { FactsFile } from '../src/data/facts.ts';
import { placeFacts, sizeComparison } from '../src/engine/facts.ts';
import { rewindForD3 } from '../src/surfaces/winding.ts';
import { chooseSurface } from '../src/surfaces/capability.ts';
import { describePosition } from '../src/surfaces/describe.ts';
import { advanceRun, latestRun, newRunId, publishRun, readSharedRun, runGone } from '../src/store/sharedRun.ts';
import { fittedScene, haversineDistanceKm, localScene, outlineSpan, distanceToGeometryKm, geometryToFittedPath, isPointInsideGeometry, outlinePolygons } from '../src/lib/geo.ts';
// @ts-expect-error d3-geo ships without types here; it is the library three-globe triangulates with
import { geoArea } from 'd3-geo';
// @ts-expect-error plain .mjs build script without types
import { findCrossings } from './simplify-registries.mjs';
import { parseHumanNumber, shortChineseName, shortEnglishName } from '../src/lib/strings.ts';
import { headersTests } from './tests/headers.test.ts';
import { registryArcsTests } from './tests/registry-arcs.test.ts';
import { roundReducerTests } from './tests/round-reducer.test.ts';
import { roundSyncTests } from './tests/round-sync.test.ts';
import { roundEndNewerStoreTests, roundEndTests } from './tests/round-end.test.ts';
import { stageTests } from './tests/stage.test.ts';
import { answerKeysTests } from './tests/answer-keys.test.ts';
import { apiTests } from './tests/api.test.ts';
import { reportsTests } from './tests/reports.test.ts';
import { betaTests } from './tests/beta.test.ts';
import { decodeRegistryShapes } from '../src/lib/registryArcs.ts';

type TestCase = {
  name: string;
  run: () => void | Promise<void>;
};

const assertEqual = <T>(actual: T, expected: T, message: string): void => {
  if (actual !== expected) {
    throw new Error(`${message} (expected: ${String(expected)}, actual: ${String(actual)})`);
  }
};

// An assertion function, so the typecheck knows what a passed check proves (audit C-05, 13 Dec 2026).
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const usa = sampleWorldRegistry.units.find((unit) => unit.id === 'USA');
const palau = sampleWorldRegistry.units.find((unit) => unit.id === 'PLW');
const guangdong = sampleChinaRegistry.units.find((unit) => unit.id === 'CN-GD');

if (!usa || !palau || !guangdong) {
  throw new Error('Missing required sample units, cannot run tests.');
}

// The shipped browser data, so determinism and distance tests run on what players actually get.
// Registries are arc-encoded on disk (A4); decodeRegistryShapes leaves other files as they are.
const readData = (file: string) => decodeRegistryShapes(JSON.parse(fs.readFileSync(new URL(`../public/data/${file}`, import.meta.url), 'utf8')));
const realWorld = normalizeWorld(readData('country-registry.min.json'));
const realChina = normalizeChina(readData('prc-province-registry.min.json'));
const globeFile = (scope: string) => readData(`${scope}-globe.json`) as GlobeFile;
const graphFile = (scope: string) => readData(`${scope}-graph.json`) as GraphFile;
const factsFile = (scope: string) => readData(`${scope}-facts.json`) as FactsFile;
const gzipKb = (file: string) => zlib.gzipSync(fs.readFileSync(new URL(`../public/data/${file}`, import.meta.url)), { level: 9 }).length / 1000;
const GOLDEN_WORLD_DAILY_1 = 'outline:CHE,capital:THA,area:SVK,population:SRB,location:MAR';

const tests: TestCase[] = [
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
    name: 'Location score: inside boundary gives 5,000',
    run: () => {
      const result = evaluateLocationQuestion(usa, { ...usa.labelPoint }, false);
      assert(result !== null, 'Location result should not be null');
      assertEqual(result.rawScore, 5000, 'Inside-boundary location should score 5,000');
      assert(result.isCorrect, 'inside counts as knowing it');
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
      assert(r !== null && r.rawScore === 0 && r.feedback.startsWith('That’s'), `got ${r?.rawScore} ${r?.feedback}`);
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
      // The far territory is 15% of the main part, as French Guiana is of France.
      const g = { type: 'MultiPolygon' as const, coordinates: [box(0, 50, 5), box(5.2, 50, 1), box(60, 0, 1.5)] };
      assertEqual(outlinePolygons(g).length, 2, 'main + near island, not the far territory');
    },
  },
  {
    name: 'Outline previews keep a big part far away: Malaysia shows the peninsula and Borneo',
    run: () => {
      const world = readData('country-registry.min.json');
      const parts = (iso3: string) => {
        const u = world.countries.find((c: { iso3: string }) => c.iso3 === iso3);
        return outlinePolygons(u.geometry).map((p: number[][][]) => p[0][0]);
      };
      const mys = parts('MYS');
      assert(mys.some(([lng]) => lng < 105), 'the peninsula (west of 105°E) is in the outline');
      assert(mys.some(([lng]) => lng > 109), 'Borneo (east of 109°E) is in the outline');
      assert(parts('FRA').every(([lng]) => lng > -20), 'France still drops French Guiana');
      assertEqual(parts('SYC').length < world.countries.find((c: { iso3: string }) => c.iso3 === 'SYC').geometry.coordinates.length, true, 'remote atolls stay out');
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
    name: 'Scope diagonal D comes from the data: ~15,518 km World, ~6,508 km China',
    run: () => {
      assert(Math.abs(scopeDiagonalKm(realWorld.units) - 15518) < 5, `world ${scopeDiagonalKm(realWorld.units)}`);
      assert(Math.abs(scopeDiagonalKm(realChina.units) - 6508) < 5, `china ${scopeDiagonalKm(realChina.units)}`);
    },
  },
  {
    name: 'Macau has a detailed OSM land outline (about 33 km², 9 pieces) and keeps the map shape; the data note credits OSM',
    run: () => {
      const macau = realChina.units.find((u) => u.code === 'CN-MO')!;
      const outline = macau.outlineGeometry;
      assert(outline?.type === 'MultiPolygon', 'Macau has its own outline');
      const polygons = outline!.coordinates as number[][][][];
      assert(polygons.length >= 5, `peninsula, Taipa–Cotai–Coloane, Zone A, airport, port islands: ${polygons.length}`);
      const k = Math.cos((22.15 * Math.PI) / 180) * 111.32 ** 2;
      const ringKm2 = (r: number[][]) => Math.abs(r.reduce((s, [x0, y0], i) => { const [x1, y1] = r[(i + 1) % r.length]; return s + x0 * y1 - x1 * y0; }, 0) / 2) * k;
      const km2 = polygons.reduce((s, p) => s + ringKm2(p[0]) - p.slice(1).reduce((h, r) => h + ringKm2(r), 0), 0);
      assert(km2 > 30 && km2 < 40, `land area ${km2.toFixed(1)} km²`);
      assert(polygons.flat(2).length > 500, 'far more detail than the 67-point map shape');
      assertEqual(macau.geometry.type, 'Polygon', 'the China map keeps its shared-border shape');
      assert(/OpenStreetMap contributors/.test(realChina.dataNote), 'ODbL credit in the data note');
      assert(realChina.units.filter((u) => u.outlineGeometry).length === 1, 'only Macau');
    },
  },
  {
    name: 'Real data: a pin at Nakhon Ratchasima on Laos is ~296 km out, scores 4,132, and is not "known"',
    run: () => {
      const laos = realWorld.units.find((u) => u.id === 'LAO')!;
      const r = evaluateLocationQuestion(laos, { lat: 14.97, lng: 102.1 }, false, { scope: 'world', units: realWorld.units });
      assert(r !== null, 'result');
      assertEqual(r.rawScore, 4132, 'score');
      assert(!r.isCorrect, 'not knew-it');
      assert(r.guessLabel.startsWith('Thailand'), r.guessLabel);
    },
  },
  {
    name: 'An imported file: cards with bad numbers and broken Dailies under way are dropped, good ones kept (audit S-01)',
    run: () => {
      const good = { due: '2026-12-20T00:00:00.000Z', stability: 3.2, difficulty: 5, scheduled_days: 7, reps: 2, lapses: 0, learning_steps: 0, state: 2 };
      assertEqual(sanitizeCard(good)?.stability, 3.2, 'good card');
      assertEqual(sanitizeCard({ ...good, learning_steps: undefined })?.learning_steps, 0, 'older card: missing count is 0');
      for (const bad of [{ ...good, stability: Number.NaN }, { ...good, difficulty: Infinity }, { ...good, state: 7 }, { ...good, due: 'soon' }, null]) {
        assertEqual(sanitizeCard(bad), null, JSON.stringify(bad));
      }
      const result = { dimension: 'capital', rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' };
      const round = { scope: 'world', questions: [{ dimension: 'capital', unitId: 'FRA' }, { dimension: 'capital', unitId: 'DEU' }], index: 1, results: [result], isRetry: false };
      assert(sanitizeSavedDaily(round) !== null, 'good Daily');
      for (const bad of [{ ...round, index: 1.5 }, { ...round, index: -1 }, { ...round, index: 3 }, { ...round, scope: 'mars' }, { ...round, results: [{ ...result, finalScore: 'lots' }] }, { ...round, questions: [] }]) {
        assertEqual(sanitizeSavedDaily(bad), null, JSON.stringify(bad).slice(0, 60));
      }
    },
  },
  {
    name: 'Real data: a pin just across ±180° is near, not the world away (audit C-01, 13 Dec 2026)',
    run: () => {
      const unit = (id: string) => realWorld.units.find((u) => u.id === id)!;
      // Tuvalu and Tonga lie wholly on one side of the antimeridian; the pins are just over it.
      const tuvalu = distanceToGeometryKm({ lng: -179.95, lat: -8.5 }, unit('TUV').geometry);
      assert(tuvalu > 50 && tuvalu < 150, `Tuvalu ${tuvalu} km`);
      const tonga = distanceToGeometryKm({ lng: 179.9, lat: -21.1 }, unit('TON').geometry);
      assert(tonga > 300 && tonga < 600, `Tonga ${tonga} km`);
      const r = evaluateLocationQuestion(unit('TUV'), { lng: -179.95, lat: -8.5 }, false, { scope: 'world', units: realWorld.units });
      assert(r !== null && r.rawScore > 4000, `Tuvalu score ${r?.rawScore}`);
      // Shapes that span ±180° (Fiji, Russia) were already right, and stay so.
      assert(distanceToGeometryKm({ lng: -179.95, lat: -16.2 }, unit('FJI').geometry) < 20, 'Fiji');
      assert(distanceToGeometryKm({ lng: 179.95, lat: 65 }, unit('RUS').geometry) < 20, 'Russia');
      // No distance on Earth is more than half way round (the old way gave 30,000 km and more).
      for (const u of realWorld.units) assert(distanceToGeometryKm({ lng: 0, lat: 0 }, u.geometry) < 20_100, `${u.id} from 0,0`);
    },
  },
  {
    name: 'Point-in-shape on real data: no place contains another place\'s label point (prime-meridian wrap bug)',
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
      assert(r !== null && r.rawScore < 500, `a pin in Thailand must not score on Mali (got ${r?.rawScore})`);
    },
  },
  {
    name: 'Store v3 migration: v2 per-scope and v1 legacy records are carried over with scores x50',
    run: () => {
      const v2china = {
        roundsPlayed: 3, totalQuestions: 18, bestRoundScore: 80, streakDays: 2, lastPlayedDay: '2026-11-29',
        dimensions: { capital: { attempts: 3, totalScore: 210, bestScore: 100 } },
        units: { 'china:CN-GD': { rounds: 1, totalScore: 75, bestScore: 75, lastScore: 75, lastPlayedAt: '2026-11-29T10:00:00Z' } },
      };
      const v1 = {
        roundsPlayed: 5, totalQuestions: 25, bestRoundScore: 60,
        dimensions: { outline: { attempts: 5, totalScore: 400, bestScore: 100 }, chineseName: { attempts: 1, totalScore: 100, bestScore: 100 } },
        units: { 'world:FRA': { rounds: 1, totalScore: 90, bestScore: 90, lastScore: 90, lastPlayedAt: '2026-11-01T00:00:00Z' }, 'china:CN-BJ': { rounds: 1, totalScore: 10, bestScore: 10, lastScore: 10, lastPlayedAt: 'x' } },
      };
      const store = migrateLegacy((key) => ({ 'geo-fusion-progress-v2-china': v2china, 'geo-fusion-progress-v1': v1 } as Record<string, unknown>)[key] ?? null);
      assertEqual(store.version, STORE_VERSION, 'version');
      assertEqual(store.scopes.china.bestRoundScore, 4000, 'china best x50');
      assertEqual(store.scopes.china.dimensions.capital.totalScore, 10500, 'china dimension x50');
      assertEqual(store.scopes.china.units['china:CN-GD'].lastScore, 3750, 'china unit x50');
      assertEqual(store.scopes.china.streakDays, 2, 'streak kept');
      assertEqual(store.scopes.world.roundsPlayed, 5, 'v1 becomes world');
      assertEqual(store.scopes.world.units['world:FRA'].lastScore, 4500, 'world unit x50');
      assert(!store.scopes.world.units['china:CN-BJ'], 'v1 china units dropped');
      assertEqual(store.scopes.world.dimensions.chineseName.attempts, 0, 'v1 chineseName dropped');
    },
  },
  {
    name: 'Progress file: export -> import round trip; wrong files are rejected without writing',
    run: () => {
      const store = migrateLegacy(() => null);
      store.scopes.world.roundsPlayed = 7;
      const parsed = parseProgressFile(exportProgress(store));
      assert(parsed.ok && parsed.store.scopes.world.roundsPlayed === 7, 'round trip');
      assert(!parseProgressFile('not json').ok, 'bad json');
      assert(!parseProgressFile('{"app":"other","version":3}').ok, 'other app');
      assert(!parseProgressFile('{"app":"geofusion","version":2,"scopes":{}}').ok, 'old version');
      assert(exportProgress(store).includes('"app": "earthquiz"'), 'exported as EarthQuiz');
      const before = JSON.parse(exportProgress(store));
      const old = parseProgressFile(JSON.stringify({ ...before, app: 'geofusion' }));
      assert(old.ok && old.store.scopes.world.roundsPlayed === 7, 'a file from before the rename still imports');
    },
  },
  {
    name: 'Globe set: every quizzable place decodes, rings close, no self-intersections, within the size budget',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const globe = decodeGlobe(globeFile(registry.scope));
        for (const unit of registry.units) assert(globe.units.has(unit.id), `${registry.scope}: no globe shape for ${unit.id}`);
        const shapes = [...globe.units.values(), ...globe.contextLand.map((c) => c.geometry)].map((geometry) => ({ geometry }));
        for (const { geometry } of shapes) {
          const polys = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
          for (const ring of polys.flat()) {
            assert(ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1], 'closed ring');
          }
        }
        assertEqual(findCrossings(shapes).length, 0, `${registry.scope}: self-intersections`);
      }
      assert(gzipKb('world-globe.json') <= 180, `world globe ${gzipKb('world-globe.json')} kB gzip > 180`);
      assert(gzipKb('world-facts.json') <= 30, `world facts ${gzipKb('world-facts.json')} kB gzip > 30`);
    },
  },
  {
    name: 'Globe set draws Antarctica as land (not quizzed, not on the flat map)',
    run: () => {
      const globe = decodeGlobe(globeFile('world'));
      const ata = globe.contextLand.find((c) => c.name === 'Antarctica');
      assert(ata, 'Antarctica is in the globe set');
      const pts = (ata!.geometry.coordinates as number[][][][]).flat(2);
      assert(Math.min(...pts.map((p) => p[1])) <= -89.9, 'it reaches the South Pole');
      assert(Math.max(...pts.map((p) => p[1])) >= -64, 'and the Antarctic Peninsula');
      assert(!realWorld.units.some((u) => u.id === 'ATA'), 'not a quiz place');
      assert(!(realWorld.contextLand ?? []).some((c) => c.name === 'Antarctica'), 'not on the flat map (it would stretch its bounds)');
    },
  },
  {
    name: 'Globe set keeps shared borders identical (France and Spain share the same vertices)',
    run: () => {
      const globe = decodeGlobe(globeFile('world'));
      const keys = (id: string) => {
        const g = globe.units.get(id)!;
        const polys = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
        return new Set(polys.flat(2).map((p) => `${p[0]},${p[1]}`));
      };
      const fra = keys('FRA');
      const shared = [...keys('ESP')].filter((k) => fra.has(k));
      assert(shared.length >= 5, `expected a shared border, got ${shared.length} common vertices`);
    },
  },
  {
    name: 'Border graph: real neighbours, manual bridge/tunnel links, routes skip context land',
    run: () => {
      const world = buildGraph(graphFile('world'));
      const ids = (id: string) => world.neighbours(id).map((e) => e.b).sort().join(' ');
      assertEqual(ids('PRT'), 'ESP', 'Portugal');
      assert(ids('RUS').split(' ').length === 14, `Russia has 14 neighbours, got ${ids('RUS')}`);
      assert(world.neighbours('GBR').some((e) => e.b === 'FRA' && e.kind === 'tunnel'), 'Channel Tunnel');
      assertEqual(shortestRoutes(world, 'PRT', 'FRA').map((r) => r.join('>')).join('|'), 'ESP', 'Portugal to France');
      assertEqual(shortestRoutes(world, 'GBR', 'BEL').map((r) => r.join('>')).join('|'), 'FRA', 'UK to Belgium via the tunnel');
      assertEqual(shortestRoutes(world, 'JPN', 'KOR').length, 0, 'no overland route to an island');
      for (const route of shortestRoutes(world, 'MAR', 'SEN')) assert(route.every((id) => !id.startsWith('ctx:')), 'context land never named');
      const china = buildGraph(graphFile('china'));
      assertEqual(china.neighbours('CN-GS').length, 6, 'Gansu has 6 neighbours');
      assert(china.neighbours('CN-HK').some((e) => e.b === 'CN-MO' && e.kind === 'bridge'), 'HZMB bridge');
      assertEqual(china.neighbours('CN-TW').length, 0, 'Taiwan unchanged: no edges');
      // Botswana–Zambia (Kazungula, ~150 m): a real land border too short for the shapes to share.
      assert(world.neighbours('BWA').some((e) => e.b === 'ZMB' && e.kind === 'land'), 'Botswana borders Zambia');
      assert(world.neighbours('ZMB').some((e) => e.b === 'BWA' && e.kind === 'land'), 'Zambia borders Botswana');
    },
  },
  {
    name: 'Facts: ids and figures match the registry; 44 landlocked countries; every fact has a source',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const facts = factsFile(registry.scope);
        const byId = new Map(facts.units.map((u) => [u.id, u]));
        assertEqual(facts.units.length, registry.units.length, `${registry.scope}: count`);
        const names = new Map(registry.units.map((u) => [u.id, shortEnglishName(u.name)]));
        for (const unit of registry.units) {
          const f = byId.get(unit.id);
          assert(Boolean(f), `${unit.id} missing`);
          assertEqual(f!.population.value, unit.population.value, `${unit.id} population`);
          assertEqual(f!.area.value, unit.areaKm2.value, `${unit.id} area`);
          for (const fact of placeFacts(f!, facts, (id) => names.get(id) ?? id)) {
            assert(fact.text.length > 0 && fact.source.length > 0, `${unit.id}: fact without a source`);
            assert(!/ctx:/.test(fact.text), `${unit.id}: context land named in "${fact.text}"`);
          }
        }
      }
      const world = factsFile('world');
      assertEqual(world.units.filter((u) => u.landlocked).length, 44, 'landlocked count');
      assertEqual(world.units.find((u) => u.id === 'LSO')!.enclaveOf, 'ZAF', 'Lesotho');
      const kaz = placeFacts(world.units.find((u) => u.id === 'KAZ')!, world).map((f) => f.text).join(' ');
      assert(kaz.includes('largest landlocked'), kaz);
      const bwa = placeFacts(world.units.find((u) => u.id === 'BWA')!, world, (id) => ({ ZMB: 'Zambia' })[id] ?? id).find((f) => f.text.startsWith('Borders'))!;
      assert(bwa.text.includes('Zambia') && bwa.source.includes('Kazungula'), `Botswana: ${bwa.text} (${bwa.source})`);
      const taiwan = placeFacts(factsFile('china').units.find((u) => u.id === 'CN-TW')!, factsFile('china')).map((f) => f.text).join(' ');
      assert(!/border/i.test(taiwan), `no new statements about Taiwan's borders: ${taiwan}`);
    },
  },
  {
    name: 'Globe winding: after rewinding, no shape is drawn as its complement (d3 spherical area < hemisphere)',
    run: () => {
      for (const scope of ['world', 'china']) {
        const globe = decodeGlobe(globeFile(scope));
        let complementsBefore = 0;
        for (const geometry of [...globe.units.values(), ...globe.contextLand.map((c) => c.geometry)]) {
          if (geoArea(geometry) > 2 * Math.PI) complementsBefore += 1;
          const area = geoArea(rewindForD3(geometry));
          assert(area < 2 * Math.PI, `${scope}: a shape still covers more than a hemisphere after rewinding`);
        }
        if (scope === 'world') assert(complementsBefore > 0, 'the raw data has inverted rings (the bug this guards)');
      }
    },
  },
  {
    name: 'Surface choice: China always 2D; a flat-map preference wins; no WebGL falls back to 2D',
    run: () => {
      assertEqual(chooseSurface('china').kind, 'map2d', 'china');
      assertEqual(chooseSurface('world', 'flat').reason, 'user', 'preference');
      // Node has no DOM, so no WebGL: the World falls back with a stated reason.
      const world = chooseSurface('world');
      assertEqual(world.kind, 'map2d', 'no webgl');
      assertEqual(world.reason, 'no-webgl', 'reason');
    },
  },
  {
    name: 'Design tokens: every text/background pair meets WCAG AA (4.5:1), and stamps on land 3:1, in light and dark themes',
    run: () => {
      const css = fs.readFileSync(new URL('../src/ui/tokens.css', import.meta.url), 'utf8');
      const block = (re: RegExp) => Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
      const light = block(/^:root \{([\s\S]*?)\n\}/m);
      const dark = { ...light, ...block(/prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n {2}\}/) };
      const resolve = (vars: Record<string, string>, name: string): string => {
        let v = vars[name];
        for (let i = 0; i < 5 && v?.startsWith('var('); i += 1) v = vars[v.slice(4, -1).trim()];
        return v;
      };
      const lum = (hex: string): number => {
        const n = hex.replace('#', '');
        const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a: string, b: string): number => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const pairs: Array<[string, string]> = [
        ['--color-ink', '--color-bg'], ['--color-ink', '--color-surface'], ['--color-ink', '--color-surface-2'],
        ['--color-ink-soft', '--color-bg'], ['--color-ink-soft', '--color-surface'],
        ['--color-accent', '--color-bg'], ['--color-accent', '--color-surface'], ['--color-accent-ink', '--color-accent'],
        ['--color-link', '--color-bg'], ['--color-link', '--color-surface'],
        ['--color-band-great-ink', '--color-band-great'], ['--color-band-good-ink', '--color-band-good'],
        ['--color-band-close-ink', '--color-band-close'], ['--color-band-miss-ink', '--color-band-miss'],
        ['--color-on-ocean', '--color-ocean'],
      ];
      // Shapes, not text (WCAG 1.4.11, 3:1): Passport stamps painted on land.
      const shapes: Array<[string, string]> = [['--color-stamp', '--color-land']];
      const failures: string[] = [];
      for (const [theme, vars] of [['light', light], ['dark', dark]] as const) {
        for (const [fg, bg] of pairs) {
          const r = ratio(resolve(vars, fg), resolve(vars, bg));
          if (!(r >= 4.5)) failures.push(`${theme}: ${fg} on ${bg} = ${r.toFixed(2)}:1`);
        }
        for (const [fg, bg] of shapes) {
          const r = ratio(resolve(vars, fg), resolve(vars, bg));
          if (!(r >= 3)) failures.push(`${theme}: ${fg} on ${bg} = ${r.toFixed(2)}:1 (shapes need 3:1)`);
        }
      }
      assert(failures.length === 0, failures.join('; '));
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
    name: 'Day streak (UTC): consecutive Dailies extend it, a gap resets it, the same day twice changes nothing; old streaks carry over',
    run: () => {
      let streak = extendStreak(undefined, '2026-12-01');
      assertEqual(streak.days, 1, 'first');
      streak = extendStreak(streak, '2026-12-02');
      assertEqual(streak.days, 2, 'next day');
      assertEqual(extendStreak(streak, '2026-12-02').days, 2, 'same day');
      assertEqual(extendStreak(streak, '2026-12-04').days, 1, 'gap resets');
      assertEqual(extendStreak({ days: 5, lastDay: '2026-12-31' }, '2027-01-01').days, 6, 'across a year');
      assertEqual(currentDayStreak(streak, '2026-12-03'), 2, 'alive the next day');
      assertEqual(currentDayStreak(streak, '2026-12-04'), 0, 'gone after a missed day');
      const store = migrateLegacy(() => null);
      store.scopes.world.streakDays = 4;
      store.scopes.world.lastPlayedDay = '2026-11-29';
      store.scopes.china.streakDays = 9;
      store.scopes.china.lastPlayedDay = '2026-11-20';
      assertEqual(JSON.stringify(legacyStreak(store.scopes, '2026-11-30')), JSON.stringify({ days: 4, lastDay: '2026-11-29', freezes: 0 }), 'unbroken legacy streak kept, broken one ignored');
    },
  },
  {
    name: 'Pinpoint tiers nest (easy ⊂ medium ⊂ hard); micro-states only on Hard; Hong Kong, Macau, Taiwan in their own China group',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const ids = (tier: 'easy' | 'medium' | 'hard') => new Set(pinpointPool(registry.scope, registry.units, tier, 'all').map((u) => u.id));
        const [easy, medium, hard] = [ids('easy'), ids('medium'), ids('hard')];
        assert([...easy].every((id) => medium.has(id)) && [...medium].every((id) => hard.has(id)), `${registry.scope}: tiers nest`);
        assertEqual(hard.size, registry.units.length, `${registry.scope}: hard is everything`);
      }
      assertEqual(pinpointPool('world', realWorld.units, 'easy', 'all').length, 125, 'world easy');
      assertEqual(pinpointPool('world', realWorld.units, 'medium', 'all').length, 175, 'world medium');
      for (const micro of ['MCO', 'SMR', 'NRU', 'TUV', 'LIE']) {
        const unit = realWorld.units.find((u) => u.id === micro)!;
        assert(!inTier(unit, 'world', 'medium') && inTier(unit, 'world', 'hard'), `${micro} only on Hard`);
      }
      const china = regionOptions('china', realChina.units, 'hard');
      const separate = china.find((r) => r.id === 'hk-macau-taiwan');
      assertEqual(separate?.count, 3, 'own group of 3');
      const east = pinpointPool('china', realChina.units, 'hard', 'east').map((u) => u.id);
      assert(!east.some((id) => ['CN-HK', 'CN-MO', 'CN-TW'].includes(id)), 'not in East');
      assertEqual(china.find((r) => r.id === 'northeast')?.playable, true, 'a 3-place region is playable');
    },
  },
  {
    name: 'Pinpoint rounds: five location questions on different places inside the chosen tier and region; small regions give shorter rounds',
    run: () => {
      const round = buildPinpointRound('world', realWorld.units, 'easy', 'africa', 12345, new Set(), {});
      assertEqual(round.length, 5, 'five');
      assert(round.every((q) => q.dimension === 'location'), 'location only');
      assertEqual(new Set(round.map((q) => q.unit.id)).size, 5, 'distinct');
      assert(round.every((q) => q.unit.regionHint === 'Africa' && inTier(q.unit, 'world', 'easy')), 'in tier and region');
      // China: every tier is all 34. Easy asks in English, Normal by full Chinese name, Hard by that or a 简称 (WM, 11 Dec 2026).
      for (const tier of ['easy', 'medium', 'hard'] as const) {
        assertEqual(pinpointPool('china', realChina.units, tier, 'all').length, 34, `China ${tier} is all 34`);
        const larger = pinpointPool('china', realChina.units, tier, 'larger');
        assert(larger.length > 5 && larger.length < 34 && larger.every((u) => u.areaKm2.value >= 100_000), 'Larger only: 100,000 km² or more');
        assertEqual(larger.length, realChina.units.filter((u) => u.areaKm2.value >= 100_000).length, 'and all of those');
        assertEqual(regionOptions('china', realChina.units, tier)[1].id, 'larger', 'in the region list');
        const kinds = new Set<string>();
        for (let seed = 1; seed <= 60; seed += 1) {
          for (const q of buildPinpointRound('china', realChina.units, tier, 'all', seed, new Set(), {})) {
            const short = CHINA_ABBREVIATIONS[q.unit.id].names.some((n) => n.char === q.askedAs);
            assert(q.askedAs === undefined || short || q.askedAs === q.unit.nameLocal, 'asked by its own name');
            kinds.add(q.askedAs === undefined ? 'english' : short ? 'short' : 'name');
          }
        }
        assertEqual([...kinds].sort().join(), { easy: 'english', medium: 'name', hard: 'name,short' }[tier], `China ${tier} asks by`);
      }
      const sichuan = realChina.units.find((u) => u.id === 'CN-SC')!;
      const ways = new Set(Array.from({ length: 200 }, (_, i) => chineseAsk(sichuan, 'hard', mulberry32(i))));
      assertEqual([...ways].sort().join(), ['四川省', '川', '蜀'].sort().join(), 'both 简称 and the name');
      assert(buildPinpointRound('world', realWorld.units, 'hard', 'all', 1, new Set(), {}).every((q) => q.askedAs === undefined), 'World Hard unchanged');
      const worldRegions = regionOptions('world', realWorld.units, 'hard');
      assert(!worldRegions.some((r) => r.id === 'larger'), 'Larger only is for China');
      assert(!worldRegions.some((r) => /ocean isl/i.test(r.label)), 'no open-ocean islands in the region list');
      assertEqual(worldRegions[0].count, realWorld.units.length, 'but they stay in the whole world');
      assertEqual(pinpointBestKey('world', 'hard', 'all'), 'pinpoint:world:hard:all', 'World bests kept');
      assertEqual(pinpointBestKey('china', 'easy', 'east'), 'pinpoint:china:hard:east', 'the old Hard is the new Easy');
      assertEqual(pinpointBestKey('china', 'easy', 'larger'), 'pinpoint:china:easy:all', 'the old Easy is Larger only');
      assertEqual(buildPinpointRound('china', realChina.units, 'hard', 'northeast', 1, new Set(), {}).length, 3, 'Northeast has 3');
      assertEqual(buildPinpointRound('world', realWorld.units, 'easy', 'oceania', 1, new Set(), {}).length, 3, 'Oceania Easy has 3');
    },
  },
  {
    name: 'XP and levels: Daily XP with a weekly streak multiplier up to ×2, practice by answer, linear level steps',
    run: () => {
      assertEqual(xpForScore(25_000), 250, 'old rule kept for converting past play');
      assertEqual(streakMultiplier(0), 1, 'no streak');
      assertEqual(streakMultiplier(6), 1, 'under a week');
      assertEqual(streakMultiplier(7), 1.25, 'a week');
      assertEqual(streakMultiplier(14), 1.5, 'two weeks');
      assertEqual(streakMultiplier(27), 1.75, 'the day before four weeks');
      assertEqual(streakMultiplier(28), 2, 'four weeks');
      assertEqual(streakMultiplier(365), 2, 'a year: capped at ×2 (WM, 11 Dec 2026)');
      assertEqual(dailyXp(17_500, 365), 2075, 'a 70% Daily after a year');
      assertEqual(dailyXp(15_000, 1), 975, 'typical Daily, day 1');
      assertEqual(dailyXp(25_000, 7), 1531, 'perfect Daily at a week');
      assertEqual(dailyXp(-5, 0), 600, 'never below the completion XP');
      const day = Array.from({ length: 35 }).reduce<{ xps: number[]; earned: number }>((acc) => {
        const r = practiceXp(18, acc.earned);
        return { xps: [...acc.xps, r.xp], earned: r.earnedToday };
      }, { xps: [], earned: 0 });
      assertEqual(day.xps.slice(0, 33).every((xp) => xp === 18), true, 'practice: full rate up to 600 XP (33 rounds of 18)');
      assertEqual(day.xps.slice(33).join(), '9,5', 'practice: past 600 XP a day, a quarter');
      assertEqual(practiceXp(0, 0).xp, 0, 'a round that earned nothing pays nothing');
      // Practice pays by answer (WM, 11 Dec 2026): great 4, good 2, close 1, miss 0.
      assertEqual(answersXp([5000, 4000, 3999, 2000, 1999, 500, 499, 0]), 4 + 4 + 2 + 2 + 1 + 1, 'each band, at its edges');
      assertEqual(answersXp([5000, 5000, 5000, 5000, 5000]), 20, 'five great');
      assertEqual(answersXp([600, 0, 0, 0, 0]), 1, 'one close and four misses');
      assertEqual(answersXp([]), 0, 'no answers');
      assertEqual(chainXp(0) + chainXp(1), 4, 'Size Off: 4 a link');
      assertEqual(chainXp(10), 40, 'ten in a row');
      assertEqual(reviewXp(1), reviewXp(50_000), 'Review: flat, whatever the score');
      assertEqual(reviewXp(1), 18, 'Review: 18');
      assertEqual(reviewXp(0), 0, 'Review: nothing for no points');
      assertEqual(levelStep(1), 125, 'first step');
      assertEqual(levelStep(2), 975, '+850');
      for (let l = 2; l < 40; l += 1) assertEqual(levelStep(l) - levelStep(l - 1), 850, `linear at ${l}`);
      assertEqual(xpToReach(20), 147_725, 'level 20');
      assertEqual(levelFromXp(0).level, 1, 'start');
      assertEqual(levelFromXp(124).level, 1, 'just below');
      assertEqual(levelFromXp(125).level, 2, 'level 2');
      assertEqual(JSON.stringify(levelFromXp(125 + 975)), JSON.stringify({ level: 3, into: 0, needed: levelStep(3), progress: 0 }), 'level 3 exactly');
      // Level costs before the ×2 cap: stored XP, kept as it is, never buys a lower level than it did.
      for (let xp = 0; xp <= 3_000_000; xp += 997) {
        let before = 1;
        for (let rest = xp; rest >= 380 + 2580 * (before - 1); before += 1) rest -= 380 + 2580 * (before - 1);
        assert(levelFromXp(xp).level >= before, `no level lost at ${xp} XP`);
      }
      // Old XP keeps its level and progress: 200 + 230 + 132 (half of level 3's 264) was level 3, halfway.
      const converted = levelFromXp(convertOldXp(200 + 230 + 132));
      assertEqual(converted.level, 3, 'same level');
      assert(Math.abs(converted.progress - 0.5) < 0.001, 'same progress');
      assertEqual(convertOldXp(0), 0, 'nothing stays nothing');
      const store = migrateLegacy(() => null);
      store.scopes.world.dimensions.location.totalScore = 12_345;
      store.scopes.china.dimensions.capital.totalScore = 5_000;
      assertEqual(legacyXp(store.scopes), 123 + 50, 'existing play becomes XP');
    },
  },
  {
    name: 'Chain records earn 5 × n² XP per new link; an avid player reaches level 50 in about a year (WM, 9 Dec 2026)',
    run: () => {
      assertEqual(chainRecordXp(null, 0), 0, 'no chain, no record');
      assertEqual(chainRecordXp(null, 1), 5, 'first link');
      assertEqual(chainRecordXp(null, 10), 1925, 'first record of 10');
      assertEqual(chainRecordXp(10, 10), 0, 'equalling the record earns nothing');
      assertEqual(chainRecordXp(12, 9), 0, 'below the record earns nothing');
      assertEqual(chainRecordXp(20, 21), 2205, 'one more link at 21');
      assertEqual(chainRecordXp(30, 31), 4805, 'one more link at 31');
      assertEqual(chainRecordXp(10, 12), 5 * (121 + 144), 'two links');
      // One Daily a day at 70% with an unbroken streak, 30 practice rounds a day, and chain records in
      // both scopes growing to 30 over the year: level 50 within a few weeks of a year.
      let xp = 0;
      let reached = 0;
      let best = 0;
      for (let d = 1; d <= 400 && !reached; d += 1) {
        xp += dailyXp(17_500, d);
        let earned = 0;
        for (let r = 0; r < 30; r += 1) {
          const p = practiceXp(answersXp([4500, 4500, 4500, 3000, 1000]), earned); // a 70% round: 15 XP
          xp += p.xp;
          earned = p.earnedToday;
        }
        const next = Math.floor(Math.min(30, 8 + 6 * Math.log2(d)));
        xp += 2 * chainRecordXp(d === 1 ? null : best, next);
        best = next;
        if (levelFromXp(xp).level >= 50) reached = d;
      }
      assert(reached >= 350 && reached <= 380, `level 50 on day ${reached}`);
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
  {
    name: 'Streak freezes: one per 7 days (max 2); a missed day is covered automatically; too many missed days reset',
    run: () => {
      const day = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 86_400_000).toISOString().slice(0, 10);
      let s: ReturnType<typeof extendStreak> | undefined;
      for (let i = 0; i < 7; i += 1) s = extendStreak(s, day(i));
      assertEqual(s!.days, 7, 'a week');
      assertEqual(s!.freezes, 1, 'earned a freeze');
      assertEqual(currentDayStreak(s, day(8)), 7, 'still alive after one missed day (freeze in hand)');
      s = extendStreak(s, day(8)); // missed day(7): the freeze covers it
      assertEqual(s.days, 8, 'continued');
      assertEqual(s.freezes, 0, 'freeze used');
      assertEqual(currentDayStreak(s, day(10)), 0, 'no freeze left: two missed days end it');
      assertEqual(extendStreak(s, day(10)).days, 1, 'and it restarts');
      let long: ReturnType<typeof extendStreak> | undefined;
      for (let i = 0; i < 28; i += 1) long = extendStreak(long, day(i));
      assertEqual(long!.freezes, 2, 'never more than two');
      assertEqual(extendStreak(long, day(30)).days, 29, 'two missed days, two freezes');
      assertEqual(extendStreak(long, day(5)).days, 28, 'an older day never rewrites it');
      // N12 (round 5): finishing out of order gives the same streak and freezes as in order.
      const run = { days: 5, lastDay: day(-1), freezes: 0 };
      assertEqual(JSON.stringify(replayStreak(run, [day(1), day(0)])), JSON.stringify(replayStreak(run, [day(0), day(1)])), 'order-independent');
      assertEqual(replayStreak(run, [day(1), day(0)]).days, 7, 'a 5-day run is kept (7, not 2)');
      const frozen = { days: 10, lastDay: day(-1), freezes: 1 };
      assertEqual(JSON.stringify(replayStreak(frozen, [day(1), day(0)])), JSON.stringify({ days: 12, lastDay: day(1), freezes: 1 }), 'freeze not burned');
      // N12: yesterday's Daily (started before midnight) finished after today's joins the run.
      const todayFirst = extendStreak(undefined, day(1));
      assertEqual(extendStreak(todayFirst, day(0)).days, 2, 'the day before the run joins it');
      assertEqual(extendStreak(todayFirst, day(0)).lastDay, day(1), 'last day unchanged');
    },
  },
  {
    name: 'Gate 1 F1: pin and reticle announcements never name a place (position and land/sea only)',
    run: () => {
      const context = realWorld.contextLand?.map((c) => c.geometry);
      const names = realWorld.units.flatMap((u) => [u.name, shortEnglishName(u.name)]).map((n) => n.toLowerCase()).filter((n) => n.length > 3);
      for (let lat = -50; lat <= 70; lat += 7) {
        for (let lng = -170; lng <= 170; lng += 11) {
          const text = describePosition({ lat, lng }, realWorld.units, context).toLowerCase();
          const leaked = names.find((n) => text.includes(n));
          assert(!leaked, `"${text}" names ${leaked}`);
        }
      }
      assert(describePosition({ lat: 48.86, lng: 2.35 }, realWorld.units, context).endsWith('on land'), 'Paris on land');
      assert(describePosition({ lat: 0, lng: -30 }, realWorld.units, context).endsWith('at sea'), 'Atlantic at sea');
    },
  },
  {
    name: 'Gate 1 F4: a pin on context land (disputed or non-quizzable) is described without its name',
    run: () => {
      const morocco = realWorld.units.find((u) => u.id === 'MAR')!;
      // Inside the context-land strip only (the data's Morocco shape covers the western part: see the
      // Gate 1 report, decision needed).
      const westernSahara = { lat: 26.5, lng: -11 };
      const r = evaluateLocationQuestion(morocco, westernSahara, false, { scope: 'world', units: realWorld.units, contextLand: realWorld.contextLand });
      assert(r !== null && r.guessLabel.startsWith('An area outside this quiz'), `got ${r?.guessLabel}`);
      for (const land of realWorld.contextLand ?? []) assert(!r!.guessLabel.includes(land.name), `names ${land.name}`);
    },
  },
  {
    name: 'Gate 1 F5: official alternate capitals accepted; Israel accepts Jerusalem and Tel Aviv (WM decision)',
    run: () => {
      const check = (id: string, answer: string) => {
        const unit = realWorld.units.find((u) => u.id === id)!;
        const r = evaluateTextQuestion('capital', unit, answer, false, realWorld.units);
        assert(r !== null && r.isCorrect && r.rawScore === 5000, `${id}: ${answer} -> ${r?.rawScore}`);
      };
      check('LKA', 'Sri Jayawardenepura Kotte');
      check('SWZ', 'Lobamba');
      check('MYS', 'Putrajaya');
      check('ISR', 'Jerusalem');
      check('ISR', 'Tel Aviv');
    },
  },
  {
    name: 'Gate 1 F2: the shared Daily attempt only moves forward (no rewind, first answer stands, a revealed answer stays revealed)',
    run: () => {
      const q = [0, 1, 2, 3, 4].map((i) => ({ dimension: 'capital' as const, unitId: `U${i}` }));
      const res = (score: number) => ({ dimension: 'capital' as const, rawScore: score, finalScore: score, hintUsed: false, isCorrect: score > 0, guessLabel: 'g', answerLabel: 'a', feedback: '' });
      const a: SavedRound = { scope: 'world', mode: 'daily', day: '2026-12-02', startedDay: '2026-12-02', questions: q, index: 4, results: [res(0), res(0), res(0), res(0)], isRetry: false, submitted: res(0) };
      const b: SavedRound = { scope: 'world', mode: 'daily', day: '2026-12-02', startedDay: '2026-12-03', questions: q, index: 0, results: [], isRetry: false, submitted: res(5000) };
      const merged = mergeForward(a, b);
      assertEqual(merged.index, 4, 'never rewinds');
      assertEqual(merged.results.length, 4, 'keeps answers');
      assertEqual(merged.results[0].finalScore, 0, 'first answer stands');
      assert(merged.submitted !== null && merged.submitted!.finalScore === 0, 'revealed answer stays');
      assertEqual(merged.startedDay, '2026-12-02', 'start day is the first one written');
      const same = mergeForward({ ...a, submitted: res(0) }, { ...a, submitted: null });
      assert(same.submitted !== null, 'a submitted answer is never cleared');
      // N6: a hint seen in one tab costs even if the other tab scored without it.
      const hinted = mergeForward({ ...a, index: 0, results: [], submitted: null, hintUsed: true }, { ...a, index: 0, results: [], submitted: res(5000), hintUsed: false });
      assertEqual(hinted.submitted!.finalScore, 4250, 'shared hint costs 750');
      assert(hinted.submitted!.hintUsed && hinted.hintUsed, 'hint recorded');
      // C-13: the answer as posted carries the hint too, so the server scores it the same.
      const given = { dimension: 'capital' as const, input: { text: 'Paris' }, hintUsed: false, seconds: 4 };
      const posted = mergeForward({ ...a, index: 0, results: [], submitted: null, hintUsed: true }, { ...a, index: 0, results: [], submitted: res(5000), hintUsed: false, answers: [given] });
      assertEqual(posted.answers?.[0]?.hintUsed, true, 'posted answer has the hint');
      memoryStorage();
      saveDailyProgress('world', '2026-12-02', a);
      saveDailyProgress('world', '2026-12-02', b); // a lagging tab writes its stale copy
      assertEqual(loadDailyProgress('world', '2026-12-02')!.index, 4, 'stored attempt not rewound');
    },
  },
  {
    name: 'Gate 1 N1: a new player\'s first round gives its XP once (not twice)',
    run: () => {
      memoryStorage();
      const progress = applyRoundToProgress(createEmptyProgress(), ['world:FRA'], [{ dimension: 'capital', rawScore: 900, finalScore: 900, hintUsed: false, isCorrect: false, guessLabel: '', answerLabel: '', feedback: '' }]);
      loadStore(); // first load: migration runs now, before any round is saved
      saveProgress('world', progress);
      const { gained, after } = awardPracticeXp(18);
      assertEqual(gained, 18, 'gained');
      assertEqual(after.into, 18, 'bar shows 18, not 36');
      assertEqual(loadStore().xp, 18, 'stored');
    },
  },
  {
    name: 'Gate 1 N2/N5: a Daily started before 00:00 UTC counts for the streak; past Dailies and first Classic rounds start none',
    run: () => {
      const rec = (day: string) => ({ scope: 'world' as const, day, number: 1, dimensions: [], unitIds: [], scores: [5000], max: 5000, completedAt: '' });
      memoryStorage();
      assertEqual(recordDaily(rec('2026-12-01'), '2026-12-01').streak, 1, 'day 1');
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-02').streak, 2, 'started 12-02, finished after midnight');
      // Store end to end: today's finished first, then yesterday's (started before midnight).
      memoryStorage();
      recordDaily(rec('2026-12-01'), '2026-12-01');
      recordDaily(rec('2026-12-03'), '2026-12-03');
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-02').streak, 3, 'out of order still 3');
      memoryStorage();
      assertEqual(recordDaily(rec('2026-11-29'), '2026-11-30').streak, 0, 'a past Daily played today starts no streak');
      memoryStorage();
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-03').streak, 0, 'yesterday\'s Daily started today does not count');
    },
  },
  {
    name: 'Gate 1 N15/N17: yesterday\'s Daily started before midnight is offered and keeps the streak visible until finished',
    run: () => {
      memoryStorage();
      const rec = (day: string) => ({ scope: 'world' as const, day, number: 1, dimensions: [], unitIds: [], scores: [5000], max: 5000, completedAt: '' });
      recordDaily(rec('2026-12-01'), '2026-12-01');
      const q = [0, 1, 2, 3, 4].map((i) => ({ dimension: 'capital' as const, unitId: `U${i}` }));
      // Started 12-03 before midnight, still unfinished on 12-04; nothing played on 12-02 (no freeze).
      recordDaily(rec('2026-12-02'), '2026-12-02');
      saveDailyProgress('world', '2026-12-03', { scope: 'world', mode: 'daily', day: '2026-12-03', startedDay: '2026-12-03', questions: q, index: 1, results: [], isRetry: false });
      assert(pendingYesterdayDaily('world', '2026-12-04') !== null, 'offered on 12-04');
      assertEqual(pendingYesterdayDaily('world', '2026-12-05'), null, 'not the day after');
      assertEqual(loadDayStreak('2026-12-04'), 2, 'streak still shown while it can be saved');
      saveDailyProgress('world', '2026-12-03', null);
      assertEqual(loadDayStreak('2026-12-04'), 0, 'with no pending Daily and no freeze, the missed day ends it');
    },
  },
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
    name: 'Silhouette: map directions (from the mystery place to the guess) and compass words, proximity, alias matching, 5,000 − 800 per extra guess',
    run: () => {
      assert(Math.abs(bearingDeg({ lat: 0, lng: 0 }, { lat: 10, lng: 0 }) - 0) < 1e-6, 'north');
      assert(Math.abs(bearingDeg({ lat: 0, lng: 0 }, { lat: 0, lng: 10 }) - 90) < 1e-6, 'east');
      // Far places read as on a map, the shorter way round (WM, 7 Dec 2026), not the great circle's start heading.
      // The direction is which way the mystery place lies, seen from the guess (WM, 13 Dec 2026): way(A, B) is
      // the direction for a guess of A when the mystery place is B.
      const way = (from: string, to: string): string => {
        const unit = (id: string) => realWorld.units.find((u) => u.id === id)!;
        return evaluateSilhouetteGuess('world', unit(to), unit(from)).direction;
      };
      assertEqual(way('GBR', 'NZL'), 'south-east', 'UK -> New Zealand (great circle said north)');
      assertEqual(way('GBR', 'JPN'), 'east', 'UK -> Japan (great circle said north-east)');
      assertEqual(way('USA', 'CHN'), 'west', 'USA -> China, across the Pacific (great circle said north)');
      assertEqual(way('JPN', 'USA'), 'east', 'Japan -> USA, across the Pacific');
      assertEqual(way('NZL', 'FJI'), 'north', 'New Zealand -> Fiji, across 180°');
      const fra = realWorld.units.find((u) => u.id === 'FRA')!;
      const deu = realWorld.units.find((u) => u.id === 'DEU')!;
      const aus = realWorld.units.find((u) => u.id === 'AUS')!;
      // Mystery France, guess Germany: France lies to the west of the guess, and the arrow says so.
      const near = evaluateSilhouetteGuess('world', fra, deu);
      assert(!near.correct && near.direction.includes('west') && ['←', '↙', '↖'].includes(near.arrow) && near.distanceKm > 300 && near.distanceKm < 1200, `Germany -> France: ${near.direction} ${near.arrow} ${near.distanceKm}`);
      const far = evaluateSilhouetteGuess('world', deu, aus);
      assert(far.proximity < near.proximity && near.proximity <= 100 && far.proximity >= 0, 'proximity falls with distance');
      assertEqual(evaluateSilhouetteGuess('world', fra, fra).proximity, 100, 'solved');
      assertEqual(findPlace('UK', realWorld.units)?.id, 'GBR', 'alias');
      assertEqual(findPlace('广东', realChina.units)?.id, 'CN-GD', 'Chinese name');
      assertEqual(findPlace('Atlantis', realWorld.units), null, 'unknown');
      assertEqual(silhouetteScore(1, true), 5000, 'first guess');
      assertEqual(silhouetteScore(3, true), 3400, 'third');
      assertEqual(silhouetteScore(6, true), 1000, 'sixth');
      assertEqual(silhouetteScore(6, false), 0, 'not solved');
    },
  },
  {
    name: 'Bigger or Smaller: never a near-tie, the winner carries over, no micro-states (World)',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const pool = biggerPool(registry.scope, registry.units);
        let carry: (typeof pool)[number] | undefined;
        let kept = 0;
        for (let i = 0; i < 300; i += 1) {
          const pair = nextPair(pool, 1000 + i, carry);
          const va = metricValue(pair.a, pair.metric);
          const vb = metricValue(pair.b, pair.metric);
          assert(pair.a.id !== pair.b.id, 'two different places');
          assert(Math.max(va, vb) / Math.min(va, vb) >= MIN_RATIO, `near-tie ${pair.a.id}/${pair.b.id}`);
          if (carry && (pair.a.id === carry.id || pair.b.id === carry.id)) kept += 1;
          carry = winner(pair);
        }
        // The winner stays on, except when it can't take the coin's side (then the pair starts afresh).
        assert(kept / 299 > 0.6, `${registry.scope}: winner stays on in ${kept} of 299`);
      }
      const world = biggerPool('world', realWorld.units).map((u) => u.id);
      assert(!world.includes('MCO') && !world.includes('NRU'), 'micro-states left out');
    },
  },
  {
    name: 'Sprint: time = clock + 5 s a miss; regions need 5+ places; no micro-states; each place asked once',
    run: () => {
      assertEqual(sprintTime(61_000, 2), 71_000, 'penalties');
      assertEqual(formatTime(71_000), '1:11.0', 'format');
      assertEqual(formatTime(5_250), '0:05.3', 'tenths');
      const world = sprintRegions('world', realWorld.units);
      assert(world.find((r) => r.id === 'europe')?.playable === true, 'Europe playable');
      assert(world.filter((r) => r.id !== 'all').every((r) => r.playable === r.count >= 5), 'rule');
      const europe = sprintPool('world', realWorld.units, 'europe').map((u) => u.id);
      assert(!europe.includes('MCO') && !europe.includes('SMR') && europe.includes('FRA'), 'no micro-states');
      const order = sprintOrder(sprintPool('china', realChina.units, 'all'), 7);
      assertEqual(new Set(order).size, 33, 'every China division once, except Macau');
      assert(!sprintPool('china', realChina.units, 'all').some((u) => u.id === 'CN-MO'), 'no Macau');
    },
  },
  {
    name: 'Characters: ten map questions, by name (Easy) or 简称 (Advanced); 5,000 / 2,500 / 0',
    run: () => {
      const ids = new Set(realChina.units.map((u) => u.id));
      for (const [id, a] of Object.entries(CHINA_ABBREVIATIONS)) {
        assert(ids.has(id), `${id} is a China unit`);
        assert(a.names.length > 0 && a.names.every((n) => [...n.char].length === 1 && n.pinyin), `${id} one character, with pinyin`);
      }
      assertEqual(Object.keys(CHINA_ABBREVIATIONS).length, 34, 'every division');
      const chars = Object.values(CHINA_ABBREVIATIONS).flatMap((a) => a.names.map((n) => n.char));
      assertEqual(new Set(chars).size, chars.length, 'no 简称 belongs to two places');
      const asked = new Set<string>();
      for (let seed = 1; seed <= 400; seed += 1) {
        for (const level of ['easy', 'advanced'] as const) {
          const round = buildCharacterRound(realChina.units, seed, level);
          assertEqual(round.length, 10, 'ten questions');
          assertEqual(new Set(round.map((q) => q.unitId)).size, 10, 'distinct places');
          assert(!round.some((q) => q.unitId === 'CN-MO'), 'no Macau');
          for (const q of round) {
            if (level === 'easy') assert(q.char === undefined, 'Easy never asks a 简称');
            else {
              assert(CHINA_ABBREVIATIONS[q.unitId].names.some((n) => n.char === q.char), 'Advanced asks the place’s own 简称');
              asked.add(q.char!);
            }
          }
        }
      }
      assertEqual(asked.size, chars.length - 1, 'Advanced asks every 简称 but Macau’s, variants included');
      assertEqual(characterScore(1, true), 5000, 'first try');
      assertEqual(characterScore(2, true), 2500, 'second try');
      assertEqual(characterScore(2, false), 0, 'missed');
    },
  },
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
    name: 'Gate 2 R1-5: Review counts places, not cards',
    run: () => {
      const past = new Date('2026-01-01T00:00:00Z').toISOString();
      const card = { due: past, stability: 1, difficulty: 5, elapsed_days: 0, scheduled_days: 0, reps: 1, lapses: 0, state: 2, last_review: past } as never;
      const cards = { 'world:FRA:capital': card, 'world:FRA:outline': card, 'world:FRA:area': card, 'world:DEU:capital': card };
      assertEqual(duePlaceCount(cards, 'world', new Date('2026-12-01T00:00:00Z')), 2, 'two places');
    },
  },
  {
    name: 'Gate 2 R2-2: a Sprint region is framed on its core, with part of every place inside',
    run: () => {
      const box = (geoms: Array<{ coordinates: unknown }>) => {
        const pts = geoms.flatMap((g) => (g.coordinates as number[][][])[0]);
        return { w: Math.min(...pts.map((p) => p[0])), e: Math.max(...pts.map((p) => p[0])), s: Math.min(...pts.map((p) => p[1])), n: Math.max(...pts.map((p) => p[1])) };
      };
      for (const r of sprintRegions('world', realWorld.units).filter((x) => x.id !== 'all' && x.playable)) {
        const pool = sprintPool('world', realWorld.units, r.id);
        const b = box(sprintFrame(pool));
        for (const u of pool) {
          const verts = (u.geometry.type === 'Polygon' ? [u.geometry.coordinates as number[][][]] : (u.geometry.coordinates as number[][][][])).flat(2);
          const inside = (p: number[]) => p[0] >= b.w - 1e-9 && p[0] <= b.e + 1e-9 && p[1] >= b.s - 1e-9 && p[1] <= b.n + 1e-9;
          assert(verts.some(inside) || inside([u.labelPoint.lng, u.labelPoint.lat]), `${r.id}: part of ${u.id} inside the frame`);
        }
      }
      const europe = box(sprintFrame(sprintPool('world', realWorld.units, 'europe')));
      assert(europe.s > 30 && europe.e < 75, `Europe frame has no French Guiana or Pacific Russia (${JSON.stringify(europe)})`);
      const oceaniaPool = sprintPool('world', realWorld.units, 'oceania');
      assert(!oceaniaPool.some((u) => u.id === 'WSM'), 'Samoa (over the date line) left out');
      assert(oceaniaPool.length >= 5, 'Oceania still playable');
      const oceania = box(sprintFrame(oceaniaPool));
      assert(oceania.e - oceania.w < 90, `Oceania frame doesn't span the world (${JSON.stringify(oceania)})`);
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
  {
    name: 'Gate 2 R2-3: Bigger or Smaller never dead-ends once every place is used',
    run: () => {
      const pool = biggerPool('china', realChina.units);
      const used = new Set(pool.map((u) => u.id));
      for (let seed = 1; seed <= 30; seed += 1) {
        const carry = pool[seed % pool.length];
        const pair = nextPair(pool, seed, carry, used);
        // The carried place stays on unless it can't go either way (then the pair starts afresh, R7-4).
        assert(pair.a.id !== pair.b.id, 'a fair pair');
        const va = metricValue(pair.a, pair.metric);
        const vb = metricValue(pair.b, pair.metric);
        assert(Math.max(va, vb) / Math.min(va, vb) >= MIN_RATIO, 'no near-tie');
      }
    },
  },
  {
    name: 'Gate 2 R3-5: Silhouette measures between label points, not capitals',
    run: () => {
      const byId = new Map(realWorld.units.map((u) => [u.id, u]));
      const fra = byId.get('FRA')!;
      const usa = byId.get('USA')!;
      const f = evaluateSilhouetteGuess('world', usa, fra);
      assertEqual(Math.round(f.distanceKm), Math.round(haversineDistanceKm(fra.labelPoint, usa.labelPoint)), 'label points');
    },
  },
  {
    name: 'Gate 2 R4-3: China regions follow the NBS four-region scheme (Anhui is Central)',
    run: () => {
      const central = realChina.units.filter((u) => u.regionHint === 'Central').map((u) => u.id).sort();
      assertEqual(central.join(), ['CN-AH', 'CN-HA', 'CN-HB', 'CN-HN', 'CN-JX', 'CN-SX'].join(), 'Central');
    },
  },
  {
    name: 'Gate 2 R5-1: picking the carried place in Bigger or Smaller wins about half the time',
    run: () => {
      for (const [scope, units] of [['world', realWorld.units], ['china', realChina.units]] as const) {
        const pool = biggerPool(scope, units);
        let wins = 0;
        let shown = 0;
        const n = 4000;
        for (let seed = 1; seed <= n; seed += 1) {
          const carry = pool[(seed * 7) % pool.length];
          const pair = nextPair(pool, seed, carry);
          if (pair.a.id !== carry.id && pair.b.id !== carry.id) continue; // started afresh
          shown += 1;
          if (winner(pair).id === carry.id) wins += 1;
        }
        const rate = wins / shown;
        assert(rate > 0.45 && rate < 0.55, `${scope}: carried place wins ${(rate * 100).toFixed(1)}%`);
        // R6-1: in a real chain, the carried place wins about half the time whether or not the metric
        // repeats, so "pick it when the metric repeats" can't beat chance.
        const tally = { same: [0, 0], switched: [0, 0] };
        let carry = pool[0];
        let lastMetric: string | null = null;
        for (let seed = 1; seed <= n; seed += 1) {
          const pair = nextPair(pool, seed * 31, carry);
          const won = winner(pair).id === carry.id;
          const shownCarry = pair.a.id === carry.id || pair.b.id === carry.id;
          if (lastMetric && shownCarry) {
            const t = pair.metric === lastMetric ? tally.same : tally.switched;
            t[0] += won ? 1 : 0;
            t[1] += 1;
          }
          lastMetric = pair.metric;
          carry = winner(pair);
        }
        for (const [k, [w, c]] of Object.entries(tally)) {
          assert(w / c > 0.44 && w / c < 0.56, `${scope}: metric ${k}, carried wins ${((w / c) * 100).toFixed(1)}%`);
        }
        // R7-4: over long chains, "always pick the carried place" is at chance (within 1.5 points).
        let cw = 0;
        let cn = 0;
        let c2 = pool[3];
        for (let seed = 1; seed <= 20000; seed += 1) {
          const pair = nextPair(pool, seed * 17, c2);
          if (pair.a.id === c2.id || pair.b.id === c2.id) {
            cn += 1;
            if (winner(pair).id === c2.id) cw += 1;
          }
          c2 = winner(pair);
        }
        assert(Math.abs(cw / cn - 0.5) < 0.015, `${scope}: chain carry wins ${((cw / cn) * 100).toFixed(1)}%`);
        // R9-1 / R10-1: along chains played as the app plays them, the shorter name wins half the time
        // in every cell of (English, Chinese) name lengths, not just overall.
        const cells: Record<string, [number, number]> = {};
        let c3: (typeof pool)[number] | undefined;
        let usedNow = new Set<string>();
        for (let step = 1; step <= 40000; step += 1) {
          const pair = nextPair(pool, 99 + step * 7919, c3, usedNow);
          const ka = `${shortEnglishName(pair.a.name).length}|${[...shortChineseName(pair.a.nameLocal ?? '')].length}`;
          const kb = `${shortEnglishName(pair.b.name).length}|${[...shortChineseName(pair.b.nameLocal ?? '')].length}`;
          if (ka !== kb) {
            const [lo] = ka < kb ? [pair.a, pair.b] : [pair.b, pair.a];
            const key = ka < kb ? `${ka}/${kb}` : `${kb}/${ka}`;
            cells[key] = cells[key] ?? [0, 0];
            cells[key][0] += winner(pair).id === lo.id ? 1 : 0;
            cells[key][1] += 1;
          }
          // A chain of random length (a coin-flip player), so carried and fresh pairs both occur.
          if (step % 3 === 0) {
            c3 = undefined;
            usedNow = new Set();
          } else {
            c3 = winner(pair);
            usedNow = new Set([...usedNow, pair.a.id, pair.b.id]);
          }
        }
        for (const [key, [w, n]] of Object.entries(cells)) {
          if (n > 1500) assert(Math.abs(w / n - 0.5) < 0.035, `${scope}: names ${key}, first wins ${((w / n) * 100).toFixed(1)}% of ${n}`);
        }
      }
    },
  },
  {
    name: 'Gate 2 R5-4: "a little" only within about 20% (Anhui vs Guangdong)',
    run: () => {
      const fake = (id: string, area: number) => ({ id, name: id, area: { value: area } }) as never;
      const facts = { scope: 'china', units: [fake('CN-GD', 180_013), fake('CN-AH', 139_879)] } as never;
      const text = sizeComparison(fake('CN-AH', 139_879), facts)?.text ?? '';
      assert(!text.includes('a little') && text.includes('20% smaller'), text);
      const phrase = (ratio: number) => sizeComparison(fake('X', 100_000 * ratio), { scope: 'china', units: [fake('CN-GD', 100_000)] } as never)?.text ?? '';
      assert(phrase(1.57).includes('60% larger'), phrase(1.57));
      assert(phrase(1.74).includes('70% larger'), phrase(1.74));
      assert(phrase(1.8).includes('twice'), phrase(1.8));
      assert(phrase(0.64).includes('40% smaller'), phrase(0.64));
      assert(phrase(0.5).includes('half'), phrase(0.5));
      assert(phrase(1.46).includes('50% larger') && phrase(1.5).includes('50% larger'), 'no jump at 1.5');
    },
  },
  {
    name: 'Gate 2 R6-2: a click just off a small island counts for it; far out at sea does not',
    run: () => {
      const fji = realWorld.units.find((u) => u.id === 'FJI')!;
      const ring = (fji.geometry.type === 'Polygon' ? (fji.geometry.coordinates as number[][][])[0] : (fji.geometry.coordinates as number[][][][])[0][0]);
      const [lng, lat] = ring[0];
      // Step ~10 km out to sea from a coast vertex: try the four directions, keep one that's outside.
      const off = [[0.09, 0], [-0.09, 0], [0, 0.09], [0, -0.09]].map(([dx, dy]) => ({ lng: lng + dx, lat: lat + dy })).find((p) => !unitAtPoint(p, realWorld.units))!;
      assert(off !== undefined, 'found a sea point by the coast');
      assertEqual(unitNearPoint(off, realWorld.units)?.id, 'FJI', 'counts as Fiji');
      assertEqual(unitNearPoint({ lat: -30, lng: -140 }, realWorld.units), null, 'open Pacific is the sea');
    },
  },
  {
    name: 'Gate 2 R7-1/2: a click inside context land or another place is never counted or named as a nearby place',
    run: () => {
      const context = (realWorld.contextLand ?? []).map((c) => c.geometry);
      const asia = sprintPool('world', realWorld.units, 'asia');
      // Points inside context land: a grid over each shape's bounding box, kept where the shape contains them.
      let checked = 0;
      for (const land of realWorld.contextLand ?? []) {
        const pts = ((land.geometry.type === 'Polygon' ? [land.geometry.coordinates] : land.geometry.coordinates) as number[][][][]).flat(2);
        const lngs = pts.map((p) => p[0]);
        const lats = pts.map((p) => p[1]);
        for (let i = 1; i < 6; i += 1) {
          for (let j = 1; j < 6; j += 1) {
            const p = { lng: Math.min(...lngs) + ((Math.max(...lngs) - Math.min(...lngs)) * i) / 6, lat: Math.min(...lats) + ((Math.max(...lats) - Math.min(...lats)) * j) / 6 };
            if (!isPointInsideGeometry(p, land.geometry) || unitAtPoint(p, realWorld.units)) continue;
            checked += 1;
            const r = resolveClick(p, realWorld.units, context, asia);
            assertEqual(r.kind, 'context', `${land.name} stays context land`);
            assertEqual(clickedPlace(r), null, `${land.name} names nothing`);
          }
        }
      }
      assert(checked > 10, `sampled context land (${checked})`);
      // Inside another quiz place that this sprint doesn't ask: it is that place, not a neighbour.
      const and = realWorld.units.find((u) => u.id === 'AND')!;
      assertEqual(clickedPlace(resolveClick(and.labelPoint, realWorld.units, context, sprintPool('world', realWorld.units, 'europe')))?.id, 'AND', 'Andorra stays Andorra');
    },
  },
  {
    name: 'Gate 2 R8-1/2: sea next to context land or a small non-round place never credits a neighbour',
    run: () => {
      const context = (realWorld.contextLand ?? []).map((c) => c.geometry);
      const europe = sprintPool('world', realWorld.units, 'europe');
      const asia = sprintPool('world', realWorld.units, 'asia');
      const sea = (p: { lat: number; lng: number }, pool: typeof europe) => {
        const r = resolveClick(p, realWorld.units, context, pool);
        return r.kind === 'sea' ? (r.near?.id ?? 'sea') : r.kind === 'place' ? r.unit.id : 'context';
      };
      for (const p of [{ lat: 36.13, lng: -5.32 }, { lat: 36.1, lng: -5.35 }]) assert(sea(p, europe) !== 'ESP', `off Gibraltar ${JSON.stringify(p)}: ${sea(p, europe)}`);
      for (const p of [{ lat: 43.72, lng: 7.43 }, { lat: 43.725, lng: 7.44 }]) assert(sea(p, europe) !== 'FRA', `off Monaco: ${sea(p, europe)}`);
      for (const p of [{ lat: 31.4, lng: 34.3 }, { lat: 31.5, lng: 34.4 }]) assert(sea(p, asia) !== 'ISR', `off Gaza: ${sea(p, asia)}`);
      // Still: sea just off a small island in the round counts for it.
      const oceania = sprintPool('world', realWorld.units, 'oceania');
      const fji = realWorld.units.find((u) => u.id === 'FJI')!;
      const ring = (fji.geometry.type === 'Polygon' ? (fji.geometry.coordinates as number[][][])[0] : (fji.geometry.coordinates as number[][][][])[0][0]);
      const [lng, lat] = ring[0];
      const off = [[0.09, 0], [-0.09, 0], [0, 0.09], [0, -0.09]].map(([dx, dy]) => ({ lng: lng + dx, lat: lat + dy })).find((p) => !unitAtPoint(p, realWorld.units))!;
      assertEqual(sea(off, oceania), 'FJI', 'off Fiji counts for Fiji');
    },
  },
  {
    name: 'Gate 2 R9-2: a run shared across tabs: the newest version wins, older copies adopt it',
    run: () => {
      memoryStorage();
      type S = { runId: string; v: number; done: boolean; gone?: boolean };
      const first: S = { runId: newRunId(), v: 0, done: false };
      publishRun(first);
      const tab1 = advanceRun(first, { done: true }); // revealed in tab 1
      const tab2: S = { ...first }; // the duplicated tab's copy
      assertEqual(latestRun(tab2).done, true, 'tab 2 adopts the reveal');
      assertEqual(latestRun(tab1), tab1, 'tab 1 is current');
      // R10-2: pushed out of storage by other games, the run is over, not replayable from a stale copy.
      for (let i = 0; i < 40; i += 1) publishRun({ runId: newRunId(), v: 0, done: false });
      assertEqual(latestRun(tab2).gone, true, 'an evicted run is gone');
      const until = Date.now() + 3;
      while (Date.now() < until) {
        // a run started later than every evicted one
      }
      const recent: S = { runId: newRunId(), v: 0, done: false };
      assertEqual(latestRun(recent), recent, 'a newer, unpublished run is still playable');
    },
  },
  {
    name: 'Gate 2 R13-1: runs in progress outlive finished ones in shared storage',
    run: () => {
      memoryStorage();
      const open = { runId: newRunId(), v: 0, index: 1 };
      publishRun(open);
      for (let i = 0; i < 40; i += 1) publishRun({ runId: newRunId(), v: 0, finished: true });
      assert(!runGone(open.runId) && readSharedRun(open.runId) !== null, 'a round in progress survives 40 finished games');
      for (let i = 0; i < 61; i += 1) publishRun({ runId: newRunId(), v: 0 });
      assert(runGone(open.runId), 'only dropped once 60 other rounds are open');
    },
  },
  {
    name: 'Phase 3a: retired modes (Hot & Cold, Sprint) send old links to Home in the same scope, with a note',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/hotcold/china/play')), JSON.stringify({ name: 'home', scope: 'china', retired: 'Hot & Cold' }), 'hotcold china');
      assertEqual(JSON.stringify(parseHash('#/sprint/world/europe')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Find them all, fast' }), 'sprint');
      assertEqual(JSON.stringify(parseHash('#/hotcold')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Hot & Cold' }), 'no scope');
      assertEqual(parseHash('#/silhouette/world').name, 'silhouette', 'other modes untouched');
    },
  },
  {
    name: 'Phase 3c: tapping the static hero globe inverts the orthographic projection',
    run: () => {
      for (const [lng0, lat0] of [[15, 22], [104, 33], [-100, -40]]) {
        const fwd = orthographic(lng0, lat0);
        const inv = orthographicInvert(lng0, lat0);
        for (const [lng, lat] of [[lng0 + 30, lat0 - 10], [lng0 - 50, lat0 + 20], [lng0, lat0]]) {
          const [x, y, visible] = fwd(lng, lat);
          assert(visible, 'front side');
          const back = inv(x, y)!;
          assert(Math.abs(back[1] - lat) < 1e-6 && Math.abs(((back[0] - lng + 540) % 360) - 180) < 1e-6, `round trip ${lng},${lat}`);
        }
      }
      assertEqual(orthographicInvert(0, 0)(1.2, 0), null, 'off the disc');
    },
  },
  {
    name: 'Silhouette neighbour clues: only a wrong guess that shares a land border is outlined; never context land; outlines only, no text',
    run: () => {
      const order = (scope: 'world' | 'china', id: string) => {
        const reg = scope === 'world' ? realWorld : realChina;
        const target = reg.units.find((u) => u.id === id)!;
        const links = factsFile(scope).units.find((u) => u.id === id)!.neighbours;
        return landNeighbours(target, links, reg.units);
      };
      const fra = order('world', 'FRA');
      assert(fra.length >= 5, 'France has 5+ land neighbours');
      assert(fra.every((c) => c.relation === 'border'), 'land borders only');
      const fraLinks = factsFile('world').units.find((u) => u.id === 'FRA')!.neighbours.filter((n) => n.kind === 'land');
      const km = (id: string) => fraLinks.find((n) => n.id === id)?.borderKm ?? 0;
      for (let i = 1; i < fra.length; i += 1) assert(km(fra[i - 1].unit.id) <= km(fra[i].unit.id), 'shortest border first');
      // Only places that share a land border with the answer (WM, 9 Dec 2026): an island gets none, and a
      // place with fewer than five land neighbours gets just those, never a place across the sea.
      assertEqual(order('world', 'ISL').length, 0, 'Iceland: no clues');
      assertEqual(order('world', 'JPN').length, 0, 'Japan: no clues');
      assertEqual(order('world', 'PRT').map((c) => c.unit.id).join(), 'ESP', 'Portugal: Spain only');
      assertEqual(order('world', 'GBR').map((c) => c.unit.id).join(), 'IRL', 'United Kingdom: Ireland only');
      assertEqual(order('world', 'DNK').map((c) => c.unit.id).join(), 'DEU', 'Denmark: Germany only, not Sweden across the bridge');
      assertEqual(order('china', 'CN-HI').length, 0, 'Hainan: no clues');
      for (const scope of ['world', 'china'] as const) {
        const reg = scope === 'world' ? realWorld : realChina;
        for (const unit of reg.units) {
          const land = new Set(factsFile(scope).units.find((u) => u.id === unit.id)?.neighbours.filter((n) => n.kind === 'land').map((n) => n.id) ?? []);
          for (const c of order(scope, unit.id)) assert(c.relation === 'border' && land.has(c.unit.id), `${unit.id}: ${c.unit.id} doesn't share a land border`);
        }
      }
      const hk = order('china', 'CN-HK');
      assertEqual(hk[0].unit.id, 'CN-GD', 'Hong Kong: Guangdong');
      // Enclaves: the surrounding place is the first clue (San Marino: Italy; Lesotho: South Africa).
      assertEqual(order('world', 'SMR')[0].unit.id, 'ITA', 'San Marino: Italy');
      assertEqual(order('world', 'LSO')[0].unit.id, 'ZAF', 'Lesotho: South Africa');
      // No words about a clue (WM, 8 Dec 2026): a clue is a place and how it relates, nothing to show.
      assertEqual(Object.keys(order('world', 'FRA')[0]).sort().join(), 'relation,unit', 'no clue text');
      // Never context land, never the target itself.
      for (const scope of ['world', 'china'] as const) {
        const reg = scope === 'world' ? realWorld : realChina;
        for (const unit of reg.units) {
          const clues = order(scope, unit.id);
          const ids = new Set(reg.units.map((u) => u.id));
          for (const c of clues) {
            assert(ids.has(c.unit.id) && c.unit.id !== unit.id, `${unit.id}: bad clue ${c.unit.id}`);
          }
          assertEqual(new Set(clues.map((c) => c.unit.id)).size, clues.length, `${unit.id}: no repeats`);
        }
      }
      // Only what was guessed, and only if it borders the answer (WM, 9 Dec 2026): South Korea for South
      // Africa adds nothing (it had revealed Zimbabwe); Zimbabwe, once guessed, is outlined.
      const zaf = order('world', 'ZAF');
      assertEqual(guessedNeighbours(zaf, []).length, 0, 'none before a guess');
      assertEqual(guessedNeighbours(zaf, ['KOR']).length, 0, 'South Korea: not a neighbour, no outline');
      assertEqual(guessedNeighbours(zaf, ['KOR', 'ZWE']).map((c) => c.unit.id).join(), 'ZWE', 'Zimbabwe guessed: outlined');
      assertEqual(guessedNeighbours(zaf, ['KOR', 'ZWE', 'ISL', 'NAM']).map((c) => c.unit.id).join(), 'ZWE,NAM', 'in the order guessed');
      assertEqual(guessedNeighbours(zaf, ['ZWE', 'ZWE']).length, 1, 'no repeats');
      assertEqual(guessedNeighbours(zaf, ['ZAF']).length, 0, 'the answer itself is never a clue');
      assertEqual(guessedNeighbours(order('world', 'ISL'), ['NOR', 'GBR', 'DNK']).length, 0, 'an island: no guess is outlined');
    },
  },
  {
    name: 'Bigger or Smaller E3 (3f): alternating question, stay cap, ratio band; knowledge-free strategies stay at 50%',
    run: () => {
      for (const reg of [realWorld, realChina]) {
        const pool = biggerPool(reg.scope, reg.units);
        const hits: Record<string, [number, number]> = { carried: [0, 0], newcomer: [0, 0], left: [0, 0], shorterName: [0, 0], asked: [0, 0] };
        const tally = (key: string, right: boolean) => {
          hits[key][0] += right ? 1 : 0;
          hits[key][1] += 1;
        };
        let pairs = 0;
        let wide = 0;
        for (let run = 0; run < 240; run += 1) {
          let pair: Pair = firstPair(pool, 7 + run * 7919);
          let carry: Carry = null;
          const used = new Set([pair.a.id, pair.b.id]);
          for (let chain = 0; chain < 25; chain += 1) {
            assertEqual(pair.ask, askFor(chain), 'the question asks for the bigger one');
            assertEqual(pair.ask, 'more', 'always more');
            const va = metricValue(pair.a, pair.metric);
            const vb = metricValue(pair.b, pair.metric);
            const ratio = Math.max(va, vb) / Math.min(va, vb);
            assert(ratio >= MIN_RATIO, `near-tie ${pair.a.id}/${pair.b.id}`);
            if (ratio >= 5) wide += 1;
            pairs += 1;
            const answer = winner(pair).id;
            if (carry) {
              assert(carry.stay <= MAX_STAY, 'stay cap');
              tally('carried', answer === carry.id);
              tally('newcomer', answer !== carry.id);
            }
            tally('left', answer === pair.a.id);
            const [la, lb] = [shortEnglishName(pair.a.name).length, shortEnglishName(pair.b.name).length];
            if (la !== lb) tally('shorterName', answer === (la < lb ? pair.a.id : pair.b.id));
            // "Pick the bigger-sounding one when asked for more": the first-listed when asked "more".
            tally('asked', answer === (pair.ask === 'more' ? pair.a.id : pair.b.id));
            const step = nextInChain(pool, 11 + run * 104729 + chain * 31, pair, carry, chain + 1, used);
            pair = step.pair;
            carry = step.carry;
            used.add(pair.a.id).add(pair.b.id);
          }
        }
        for (const [key, [hit, n]] of Object.entries(hits)) {
          const rate = hit / n;
          assert(n > 1000, `${reg.scope} ${key}: sample ${n}`);
          assert(Math.abs(rate - 0.5) < 0.03, `${reg.scope} ${key}: ${(rate * 100).toFixed(1)}% over ${n}`);
        }
        const wideShare = wide / pairs;
        assert(wideShare < (reg.scope === 'world' ? 0.02 : 0.08), `${reg.scope}: ${(wideShare * 100).toFixed(1)}% of pairs 5× or more apart`);
      }
    },
  },
  {
    name: 'Name It (3g): fair fours (every knowledge-free rule at 25 ±2%), no repeats, uniform position; recognition never stamps',
    run: () => {
      for (const reg of [realWorld, realChina]) {
        const byId = new Map(reg.units.map((u) => [u.id, u]));
        const hits: Record<string, number> = {};
        let n = 0;
        const hit = (key: string, ok: boolean) => {
          hits[key] = (hits[key] ?? 0) + (ok ? 1 : 0);
        };
        for (let r = 0; r < 500; r += 1) {
          const round = buildChoiceRound(reg.scope, reg.units, 1 + r * 7919);
          assertEqual(round.length, CHOICE_SIZE[reg.scope], `${reg.scope}: full round`);
          const seen = new Set<string>();
          for (const q of round) {
            assertEqual(q.options.length, 4, 'four options');
            assert(q.options.includes(q.unitId), 'answer among the options');
            for (const id of q.options) {
              assert(!seen.has(id), `${reg.scope}: ${id} twice in a round`);
              seen.add(id);
              assert(!['CN-HK', 'CN-MO'].includes(id), 'Hong Kong and Macau are too small: neither asked nor offered (WM, 11 Dec 2026)');
            }
            const o = q.options.map((id) => byId.get(id)!);
            n += 1;
            o.forEach((u, i) => hit(`position ${i + 1}`, u.id === q.unitId));
            const top = (f: (u: (typeof o)[number]) => number) => [...o].sort((a, b) => f(b) - f(a))[0].id === q.unitId;
            hit('biggest', top((u) => u.areaKm2.value));
            hit('smallest', top((u) => -u.areaKm2.value));
            hit('middle-sized', [...o].sort((a, b) => b.areaKm2.value - a.areaKm2.value)[1].id === q.unitId);
            hit('most populous', top((u) => u.population.value));
            hit('longest name', top((u) => shortEnglishName(u.name).length));
            const spread = (u: (typeof o)[number]) => o.reduce((sum, v) => sum + haversineDistanceKm(u.labelPoint, v.labelPoint), 0);
            hit('most central', top((u) => -spread(u)));
            hit('odd one out', top(spread));
          }
        }
        for (const [key, count] of Object.entries(hits)) {
          const rate = count / n;
          assert(Math.abs(rate - 0.25) < 0.02, `${reg.scope} ${key}: ${(rate * 100).toFixed(1)}% over ${n}`);
        }
      }
      // A region narrows the round (World: every option from that region).
      const europe = buildChoiceRound('world', realWorld.units, 42, 'europe');
      assert(europe.length > 0 && europe.every((q) => q.options.every((id) => realWorld.units.find((u) => u.id === id)!.regionHint === 'Europe')), 'Europe only');
      assertEqual(routeHash(parseHash('#/choice/world/europe/play')), '#/choice/world/europe/play', 'route round-trips');
      assertEqual(parseHash('#/choice/china').name, 'choice', 'route');
      // Recognition: a right pick is Good at most, and never stamps.
      const right: QuestionResult = { dimension: 'location', rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'France', answerLabel: 'France', feedback: '' };
      const recalled = reviewCard(undefined, right, new Date('2026-12-01T00:00:00Z'));
      const recognised = reviewCard(undefined, { ...right, recognition: true }, new Date('2026-12-01T00:00:00Z'));
      assert(new Date(recognised.due).getTime() < new Date(recalled.due).getTime(), 'recognition schedules sooner than recall');
      let passport = {};
      for (const day of ['2026-12-01', '2026-12-02', '2026-12-03']) {
        for (const dimension of ['location', 'outline', 'capital'] as const) {
          passport = applyRoundToPassport(passport, 'world', [{ dimension, unit: { id: 'FRA' } }], [{ ...right, dimension, recognition: true }], new Date(`${day}T09:00:00Z`)).passport;
        }
      }
      assertEqual(stampedIds(passport, 'world').size, 0, 'no stamp from picks');
    },
  },
  {
    name: 'Name It map (Gate 3 R1-1): no scene is drawn inside out; land points are land under the nonzero fill rule',
    run: () => {
      const rings = (d: string): Array<Array<[number, number]>> =>
        d
          .split('Z')
          .filter((part) => part.trim())
          .map((part) => (part.match(/-?\d+(\.\d+)?/g) ?? []).map(Number).reduce<Array<[number, number]>>((acc, v, i, all) => (i % 2 ? acc : [...acc, [v, all[i + 1]]]), []));
      const winding = (x: number, y: number, list: Array<Array<[number, number]>>): number => {
        let w = 0;
        for (const ring of list) {
          for (let i = 0; i < ring.length; i += 1) {
            const [x1, y1] = ring[i];
            const [x2, y2] = ring[(i + 1) % ring.length];
            if (y1 <= y && y2 > y && (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1) > 0) w += 1;
            else if (y1 > y && y2 <= y && (x2 - x1) * (y - y1) - (x - x1) * (y2 - y1) < 0) w -= 1;
          }
        }
        return w;
      };
      const bad: string[] = [];
      for (const target of realWorld.units) {
        const others = realWorld.units.filter((u) => u.id !== target.id);
        // The frame the game draws, widened for remote islands (lib/spotFrame.ts).
        const halfSpan = spotHalfSpan(
          target.labelPoint,
          Math.min(0.9, Math.max(0.12, outlineSpan(target.outlineGeometry ?? target.geometry) * 1.5)),
          320 / 240,
          [...(realWorld.contextLand ?? []).map((c) => c.geometry), ...others.map((u) => u.geometry)],
        );
        const { paths, toScreen } = localScene(target.labelPoint, halfSpan, others.map((u) => u.geometry), 320, 240);
        const land = paths.flatMap(rings);
        let checked = 0;
        let wrong = 0;
        for (const u of others) {
          const [x, y] = toScreen(u.labelPoint);
          if (x < 0 || x > 320 || y < 0 || y > 240) continue;
          checked += 1;
          if (winding(x, y, land) === 0) wrong += 1;
        }
        if (checked && wrong / checked > 0.2) bad.push(`${target.id} ${wrong}/${checked}`);
      }
      assert(bad.length === 0, `inside-out scenes: ${bad.join(', ')}`);
    },
  },
  {
    name: 'Name It XP ledger (Gate 3 R2-3): guessing earns almost nothing, even in 3-question rounds; knowing pays',
    run: () => {
      let seed = 12345;
      const rand = (): number => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      // 2,000 rounds of 3 (South America) pressing one key: about 6,000 guesses, over 40 minutes of mashing.
      let ledger: SpotLedger = { balance: 0, best: 0 };
      let xp = 0;
      for (let r = 0; r < 2000; r += 1) {
        let right = 0;
        for (let q = 0; q < 3; q += 1) if (rand() < 0.25) right += 1;
        const settled = settleSpotLedger(ledger, right, 3 - right);
        ledger = settled.ledger;
        xp += settled.xp;
      }
      assert(xp < 8, `guessing earned ${xp.toFixed(0)} XP over 2,000 rounds`);
      // A perfect round from a fresh start pays 40 XP; 7 of 10 pays 22.
      assertEqual(settleSpotLedger({ balance: 0, best: 0 }, 10, 0).xp, 40, 'perfect round');
      // 10 seconds a question (WM, 8 Dec 2026; was 20); a right pick scores for the time left, in steps of 50.
      assertEqual(timedPoints(0), 5000, 'at once');
      assertEqual(timedPoints(1000), 5000, 'full marks within a second');
      assertEqual(timedPoints(1234), 4850, '1.2 s');
      assertEqual(timedPoints(3500), 3600, '3.5 s');
      assertEqual(timedPoints(5000), 2800, '5 s');
      assertEqual(timedPoints(10_000), 0, 'at the bell');
      assertEqual(timedPoints(30_000), 0, 'never below 0');
      assertEqual(settleSpotLedger({ balance: 0, best: 0 }, 7, 3).xp, 22, '7 of 10');
      // After a long mash the balance is at most LEDGER_DEPTH under its best: good play earns again.
      assert(ledger.best - ledger.balance <= 50, 'deficit is capped');
      const after = settleSpotLedger({ balance: ledger.best - 50, best: ledger.best }, 10, 0);
      assertEqual(after.xp, 0, 'a good round pays back the deficit first');
    },
  },
  {
    name: 'World regions: Russia is in both Europe and Asia; everything else in one',
    run: () => {
      const rus = realWorld.units.find((u) => u.id === 'RUS')!;
      assertEqual(regionsOf(rus, 'world').join(), 'europe,asia', 'Russia');
      assert(inRegion(rus, 'world', 'asia') && inRegion(rus, 'world', 'europe'), 'in both');
      assert(pinpointPool('world', realWorld.units, 'easy', 'asia').some((u) => u.id === 'RUS'), 'Pinpoint Asia includes Russia');
      assert(pinpointPool('world', realWorld.units, 'easy', 'europe').some((u) => u.id === 'RUS'), 'Pinpoint Europe still includes Russia');
      const options = regionOptions('world', realWorld.units, 'hard');
      const total = options.find((o) => o.id === 'all')!.count;
      const sum = options.filter((o) => o.id !== 'all').reduce((s, o) => s + o.count, 0);
      const ocean = realWorld.units.filter((u) => regionsOf(u, 'world').includes('seven-seas-open-ocean')).length; // not a choice
      assertEqual(sum + ocean, total + 1, 'region counts add up to the whole world plus Russia counted twice');
      const others = realWorld.units.filter((u) => u.id !== 'RUS' && regionsOf(u, 'world').length !== 1);
      assertEqual(others.length, 0, 'no other place is in two regions');
      const chn = realChina.units[0];
      assertEqual(regionsOf(chn, 'china').length, 1, 'China divisions: one group each');
    },
  },
  {
    name: 'Every stylesheet has balanced braces (a lost } silently drops the rules after it)',
    run: () => {
      const dir = new URL('../src/', import.meta.url);
      const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.css') && !/ \d\.css$/.test(f));
      assert(files.length >= 4, `found ${files.length} stylesheets`);
      for (const file of files) {
        const css = fs.readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        let depth = 0;
        for (const ch of css) {
          if (ch === '{') depth += 1;
          if (ch === '}') depth -= 1;
          assert(depth >= 0, `${file}: a } with no {`);
        }
        assertEqual(depth, 0, `${file}: unclosed {`);
      }
    },
  },
  {
    name: 'Place picker search: word starts first, then anywhere; aliases and accents count',
    run: () => {
      const options = [
        { label: 'Bhutan', keys: [] },
        { label: 'Côte d’Ivoire', keys: ['Ivory Coast'] },
        { label: 'Tanzania', keys: [] },
        { label: 'United Kingdom', keys: ['UK', 'Britain'] },
      ];
      assertEqual(filterOptions(options, '').length, 4, 'empty search lists all');
      assertEqual(filterOptions(options, 'tan').map((o) => o.label).join(), 'Tanzania,Bhutan', 'start of a word first');
      assertEqual(filterOptions(options, 'ivory')[0]?.label, 'Côte d’Ivoire', 'alias');
      assertEqual(filterOptions(options, 'cote')[0]?.label, 'Côte d’Ivoire', 'accents folded');
      assertEqual(filterOptions(options, 'brit')[0]?.label, 'United Kingdom', 'alias word');
      assertEqual(filterOptions(options, 'atlantis').length, 0, 'no match');
    },
  },
  {
    name: 'Map choice: each game keeps its own globe / flat map choice; one game never changes another (WM, 9 Dec 2026)',
    run: () => {
      memoryStorage();
      for (const game of ['classic', 'daily', 'pinpoint', 'review', 'learn'] as const) assertEqual(mapChoice(game), 'auto', `${game}: globe by default`);
      saveMapChoice('pinpoint', 'flat');
      assertEqual(mapChoice('pinpoint'), 'flat', 'Pinpoint keeps the flat map');
      for (const game of ['classic', 'daily', 'review', 'learn'] as const) assertEqual(mapChoice(game), 'auto', `${game} is untouched`);
      saveMapChoice('learn', 'flat');
      saveMapChoice('pinpoint', 'auto');
      assertEqual(mapChoice('pinpoint'), 'auto', 'Pinpoint back to the globe');
      assertEqual(mapChoice('learn'), 'flat', 'Learn still flat');
      saveSettings({ sound: 'off' });
      assertEqual(mapChoice('learn'), 'flat', 'sound leaves map choices alone');
      // Before 9 Dec 2026 one choice served every game: each game starts from it.
      memoryStorage();
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { surface: 'flat' } }));
      assertEqual(mapChoice('classic'), 'flat', 'old choice carried to Classic');
      saveMapChoice('pinpoint', 'auto');
      assertEqual(mapChoice('pinpoint'), 'auto', 'then Pinpoint changes alone');
      assertEqual(mapChoice('classic'), 'flat', 'Classic keeps it');
      assertEqual(loadSettings().surface, undefined, 'the old field is gone once saved');
    },
  },
  {
    name: 'Sound: on by default, the switch is kept, and every cue is short and audible',
    run: () => {
      memoryStorage();
      assertEqual(loadSettings().sound, undefined, 'no choice yet means on');
      saveSettings({ sound: 'off' });
      assertEqual(loadSettings().sound, 'off', 'off is kept');
      saveMapChoice('pinpoint', 'flat');
      assertEqual(loadSettings().sound, 'off', 'another setting leaves it alone');
      saveSettings({ sound: 'loud' as never });
      assertEqual(loadSettings().sound, 'off', 'junk is ignored');
      saveSettings({ sound: 'on' });
      assertEqual(loadSettings().sound, 'on', 'on again');
      for (const [cue, notes] of Object.entries(CUES)) {
        assert(notes.length > 0, `${cue} has notes`);
        const end = Math.max(...notes.map((n) => n.at + n.length));
        assert(end <= 0.65, `${cue} lasts ${end}s`);
        for (const n of notes) assert(n.freq >= 60 && n.freq <= 2000 && (n.level ?? 1) <= 1, `${cue} note in range`);
      }
      // One sound per score band, so the sound says what the coloured chip says.
      for (const band of ['great', 'good', 'close', 'miss'] as const) assert(CUES[band].length > 0, `${band} has a sound`);
    },
  },  {
    name: 'Results: rounds are logged with their XP, kept to the limit, and junk is dropped',
    run: () => {
      memoryStorage();
      const at = new Date('2026-12-07T10:00:00Z');
      awardPracticeXp(18, { scope: 'world', mode: 'classic', score: 12_000, max: 25_000 }, at);
      awardPracticeXp(28, { scope: 'world', mode: 'bigger', score: 7, note: '7 in a row' }, at);
      awardPracticeXp(8, undefined, at); // no log: XP only
      const log = loadHistory();
      assertEqual(log.length, 2, 'two rounds logged');
      assertEqual(log[0].xp, 18, 'XP recorded with the round');
      assertEqual(log[1].note, '7 in a row', 'note kept');
      assertEqual(loadStore().xp, 18 + 28 + 8, 'XP counts every round');
      for (let i = 0; i < 30; i += 1) awardPracticeXp(18, undefined, at); // 594 XP today
      assertEqual(awardPracticeXp(18, undefined, at).gained, 9, 'past 600 practice XP today, a quarter');
      assertEqual(awardPracticeXp(18, undefined, new Date('2026-12-08T00:00:01Z')).gained, 18, 'full rate again the next UTC day');
      assertEqual(awardPracticeXp(18, undefined, new Date('2026-12-08T00:00:02Z'), 1925).gained, 18 + 1925, 'a chain record bonus comes on top, uncapped');
      const daily = awardDailyXp(15_000, 14, { scope: 'world', mode: 'daily', score: 15_000, max: 25_000 }, at);
      assertEqual(daily.gained, 1463, 'Daily: 975 × 1.5 at a two-week streak, outside the practice cap');
      recordScoredRound('china', [], [], 0, { scope: 'china', mode: 'choice', score: 0, max: 0 });
      assertEqual(loadHistory().length, 4, 'recordScoredRound passes the log on (after the Daily above)');
      const clean = sanitizeHistory([
        { at: 'nope', scope: 'world', mode: 'classic', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'mars', mode: 'classic', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'hotcold', score: 1, xp: 1 },
        { at: at.toISOString(), scope: 'world', mode: 'daily', score: -5, xp: 'x', note: 'Daily #7', max: 0 },
      ])!;
      assertEqual(clean.length, 1, 'only the valid round survives');
      assertEqual(clean[0].score + clean[0].xp, 0, 'bad numbers become 0');
      assertEqual(clean[0].max, undefined, 'no max of 0');
      const many = Array.from({ length: HISTORY_LIMIT + 5 }, (_, i) => ({ at: at.toISOString(), scope: 'world', mode: 'review', score: i, xp: 1 }));
      assertEqual(sanitizeHistory(many)!.length, HISTORY_LIMIT, 'capped');
      assertEqual(sanitizeHistory(many)![0].score, 5, 'oldest dropped first');
    },
  },
  {
    name: 'Results: older Dailies join the history once; XP by day, rounds by mode, rounds to next level',
    run: () => {
      const daily = { scope: 'world' as const, day: '2026-12-02', number: 2, dimensions: [], unitIds: [], scores: [5000, 2500], max: 10_000, completedAt: '2026-12-02T09:00:00Z' };
      const logged = { at: '2026-12-03T09:00:00Z', scope: 'world' as const, mode: 'daily' as const, score: 1000, max: 25_000, xp: 10, note: 'Daily #3' };
      const dup = { ...daily, day: '2026-12-03', number: 3, completedAt: '2026-12-03T09:00:00Z' };
      const all = combinedHistory([logged], { 'world:2026-12-02': daily, 'world:2026-12-03': dup });
      assertEqual(all.length, 2, 'Daily #3 is not counted twice');
      assertEqual(all[0].note, 'Daily #2', 'older Daily first');
      assertEqual(all[0].xp, 75, 'its XP from its score');
      const byDay = xpByDay(all, 3, '2026-12-03');
      assertEqual(byDay.map((d) => d.day).join(), '2026-12-01,2026-12-02,2026-12-03', 'days, oldest first');
      assertEqual(byDay[0].xp, 0, 'a day with no rounds is 0');
      assertEqual(roundsByMode(all, 'world')[0].rounds, 2, 'two Dailies');
      assertEqual(roundsByMode(all, 'china').length, 0, 'none in China');
      assertEqual(recentByDay(all, 'world')[0].rounds[0].note, 'Daily #3', 'newest first');
      assertEqual(roundsToNextLevel(levelFromXp(0), []), null, 'no rounds, no estimate');
      assertEqual(roundsToNextLevel(levelFromXp(0), [logged, { ...logged, xp: 90 }]), 3, '125 XP at 50 a round');
    },
  },
  {
    name: 'Results: streak facts (longest, freeze-covered days), next freeze, and the calendar',
    run: () => {
      // 7 days earn a freeze; one missed day is covered; then a 2-day gap with no freezes left breaks it.
      const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-09', '2026-11-12'];
      const facts = streakFacts(undefined, days);
      assertEqual(facts.longest, 8, 'longest run');
      assertEqual([...facts.frozen].join(), '2026-11-08', 'the covered day');
      assertEqual(facts.daysPlayed, 9, 'days played');
      assertEqual(streakFacts({ days: 20, lastDay: '2026-10-01', freezes: 0 }, []).longest, 20, 'the carried-over streak counts');
      assertEqual(nextFreezeIn(5, 0), 2, '2 days to the 7th');
      assertEqual(nextFreezeIn(7, 1), 7, 'just earned one');
      assertEqual(nextFreezeIn(10, 2), null, 'full');
      assertEqual(nextFreezeIn(0, 0), null, 'no streak');
      const cal = streakCalendar(days, facts.frozen, '2026-11-12', 2);
      assertEqual(cal.length, 2, 'two weeks');
      assertEqual(cal[0][0].day, '2026-11-02', 'starts on a Monday');
      assertEqual(cal[1][6].day, '2026-11-15', 'ends on Sunday');
      const state = Object.fromEntries(cal.flat().map((c) => [c.day, c.state]));
      assertEqual(state['2026-11-08'], 'frozen', 'frozen day');
      assertEqual(state['2026-11-10'], 'missed', 'missed day');
      assertEqual(state['2026-11-12'], 'played', 'today');
      assertEqual(state['2026-11-13'], 'future', 'tomorrow');
    },
  },
  {
    name: 'Results route: #/results/<scope>[/level|/streak] round-trips',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/results/world/level')), JSON.stringify({ name: 'results', scope: 'world', focus: 'level' }), 'level');
      assertEqual(JSON.stringify(parseHash('#/results/china')), JSON.stringify({ name: 'results', scope: 'china' }), 'no focus');
      assertEqual(JSON.stringify(parseHash('#/results/world/bogus')), JSON.stringify({ name: 'results', scope: 'world' }), 'unknown part ignored');
      for (const hash of ['#/results/world', '#/results/china/streak', '#/results/world/level']) assertEqual(routeHash(parseHash(hash)), hash, hash);
    },
  },
  {
    name: 'Tables live in Learn (WM, 8 Dec 2026): #/learn/<scope>/tables round-trips; a bare #/tables link lands there',
    run: () => {
      for (const hash of ['#/learn/world/tables', '#/learn/china/tables', '#/learn/world/FRA', '#/learn/china']) assertEqual(routeHash(parseHash(hash)), hash, hash);
      assertEqual(routeHash(parseHash('#/tables')), '#/learn/world/tables', 'bare');
      assertEqual(routeHash(parseHash('#/tables/china')), '#/learn/china/tables', 'scoped');
    },
  },
  {
    name: 'Name It frames: every World place shows enough other land to place it (Bermuda, the Pacific)',
    run: () => {
      // WM, 7 Dec 2026: Bermuda's map was open sea, so the question couldn't be answered.
      const context = (realWorld.contextLand ?? []).map((c) => c.geometry);
      const frameFor = (id: string, aspect: number) => {
        const unit = realWorld.units.find((u) => u.id === id)!;
        const land = [...context, ...realWorld.units.filter((u) => u.id !== id).map((u) => u.geometry)];
        const start = Math.min(0.9, Math.max(0.12, outlineSpan(unit.outlineGeometry ?? unit.geometry) * 1.5));
        const half = spotHalfSpan(unit.labelPoint, start, aspect, land);
        return { start, half, share: landShare(unit.labelPoint, half, aspect, land) };
      };
      const short: string[] = [];
      for (const unit of realWorld.units) {
        const { half, share } = frameFor(unit.id, 1);
        if (share < MIN_LAND_SHARE) short.push(`${unit.id} ${(share * 100).toFixed(1)}% at ${half.toFixed(2)}`);
      }
      assertEqual(short.join(', '), '', 'places whose frame is still mostly open sea');
      const bermuda = frameFor('BMU', 4 / 3);
      assert(bermuda.half > bermuda.start && bermuda.half * 6371 > 1050, `Bermuda reaches the US coast: ${Math.round(bermuda.half * 6371)} km`);
      const tuvalu = frameFor('TUV', 4 / 3);
      assert(tuvalu.half > 3 * tuvalu.start && tuvalu.half <= MAX_HALF_SPAN, 'Tuvalu widens a lot, within the widest frame');
      const france = frameFor('FRA', 4 / 3);
      assertEqual(france.half, france.start, 'a mainland place keeps its own frame');
    },
  },
  {
    name: 'Small places: a circle around each island group; the land itself is unchanged',
    run: () => {
      const unit = (id: string) => realWorld.units.find((u) => u.id === id)!;
      const mdv = unit('MDV');
      assert(isSmallPlace(mdv) && !isSmallPlace(unit('FRA')), 'the Maldives is small, France is not');
      const [ring] = markersFor(mdv);
      assertEqual(markersFor(mdv).length, 1, 'the Maldives is one archipelago');
      // Every island is inside its circle.
      const islands = (mdv.geometry.coordinates as number[][][][]).flatMap((p) => p[0]);
      assert(islands.every(([lng, lat]) => haversineDistanceKm(ring.center, { lat, lng }) < ring.radiusKm), 'all islands inside');
      assertEqual(markersFor(unit('MCO'))[0].radiusKm, MIN_MARKER_KM, 'Monaco gets the smallest circle');
      // Kiribati straddles the 180° meridian: several circles, none spanning the ocean.
      const kir = markersFor(unit('KIR'));
      assert(kir.length >= 3 && kir.every((m) => m.radiusKm < 700), `Kiribati: ${kir.map((m) => Math.round(m.radiusKm)).join('/')}`);
      const pts = markerRing(kir[0]);
      assert(pts.every((p) => Math.abs(haversineDistanceKm(kir[0].center, p) - kir[0].radiusKm) < 1), 'the ring is a true circle');
      assertEqual(markersFor(unit('FRA')).length, 0, 'no circles for large places');
      const all = scopeMarkers(realWorld.units);
      assert(new Set(all.map((m) => m.id)).size >= 35, 'every small place in the World is marked');
      assert(!closeEnoughToSmallPlace(unit('FRA'), 5), 'large places keep their exact border');
      assert(closeEnoughToSmallPlace(mdv, NEAR_KM) && !closeEnoughToSmallPlace(mdv, NEAR_KM + 1), 'the near rule');
    },
  },
  {
    name: 'Small places: a pin just off the Maldives\' coast scores as on it; open sea in the circle does not',
    run: () => {
      const mdv = realWorld.units.find((u) => u.id === 'MDV')!;
      const context = { scope: 'world' as const, units: realWorld.units };
      // Malé is at about 4.18°N 73.51°E; 0.1° east is about 11 km out to sea.
      const near = evaluateLocationQuestion(mdv, { lat: 4.18, lng: 73.62 }, false, context)!;
      assertEqual(near.rawScore, 5000, 'full score just off the coast');
      assert(/off the coast of Maldives/.test(near.guessLabel), near.guessLabel);
      // In the circle, but 200 km from any island: scored by its real distance.
      const [ring] = markersFor(mdv);
      const far = evaluateLocationQuestion(mdv, { lat: 4.2, lng: 75.4 }, false, context)!;
      assert(haversineDistanceKm(ring.center, { lat: 4.2, lng: 75.4 }) < ring.radiusKm, 'the test pin is inside the circle');
      assert(far.rawScore < 5000 && far.rawScore > 4000, `open sea in the circle: ${far.rawScore}`);
      // A large country is unchanged: 10 km off France's coast is not a bullseye.
      const fra = realWorld.units.find((u) => u.id === 'FRA')!;
      const offFrance = evaluateLocationQuestion(fra, { lat: 47.3, lng: -2.75 }, false, context)!;
      assert(offFrance.rawScore < 5000, `off France: ${offFrance.rawScore} (${offFrance.guessLabel})`);
    },
  },
  {
    name: 'Silhouette clues: every neighbour is in the picture, small places are ringed (WM, 7 Dec 2026)',
    run: () => {
      // Tuvalu and French Polynesia showed nothing after a wrong guess: the frame stopped at four times the
      // place's own size, and the neighbours were further. Now every clue, for every place, is in view.
      const W = 280;
      const H = 220;
      const inView = (d: string): boolean => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].some((m) => +m[1] >= 0 && +m[1] <= W && +m[2] >= 0 && +m[2] <= H);
      for (const [file, reg] of [['world-facts.json', realWorld], ['china-facts.json', realChina]] as const) {
        const facts = readData(file);
        for (const t of reg.units) {
          // Any wrong guesses that border it can be shown together: five at most (six guesses).
          const order = landNeighbours(t, facts.units.find((u: { id: string }) => u.id === t.id)?.neighbours ?? [], reg.units).slice(0, MAX_GUESSES - 1);
          order.forEach((clue, i) => {
            const scene = fittedScene(t.outlineGeometry ?? t.geometry, order.slice(0, i + 1).map((c) => c.unit.geometry), W, H, 18);
            assert(inView(scene.others[i]), `${t.id}: clue ${i + 1} (${clue.unit.id}) is out of the picture`);
          });
        }
      }
      const facts = readData('world-facts.json');
      const clues = (id: string) => {
        const t = realWorld.units.find((u) => u.id === id)!;
        return { t, order: landNeighbours(t, facts.units.find((u: { id: string }) => u.id === id).neighbours, realWorld.units) };
      };
      const tuv = clues('TUV');
      const scene = fittedScene(tuv.t.geometry, tuv.order.map((c) => c.unit.geometry), W, H, 18);
      assert(scene.marker, 'Tuvalu is ringed among its neighbours');
      assert(!fittedScene(realWorld.units.find((u) => u.id === 'DEU')!.geometry, clues('DEU').order.map((c) => c.unit.geometry), W, H, 18).marker, 'Germany is not ringed');
      // Neighbours of the part shown: the Netherlands' are European, not Caribbean.
      const nld = clues('NLD').order.map((c) => c.unit.id);
      assert(!nld.some((id) => ['KNA', 'CUW', 'SXM', 'ABW'].includes(id)), `Netherlands clues: ${nld.join(', ')}`);
      // An enclave still counts: Lesotho borders South Africa.
      assert(clues('ZAF').order.some((c) => c.unit.id === 'LSO'), 'South Africa keeps Lesotho');
      // France is a clue for Suriname through French Guiana, its near part.
      assert(clues('SUR').order.some((c) => c.unit.id === 'FRA'), 'Suriname keeps France (French Guiana)');
    },
  },
  {
    name: 'Major lakes are water: Victoria, the Great Lakes, Tanganyika; lake borders aren\'t land borders; Uganda stays landlocked',
    run: () => {
      // WM, 7 Dec 2026: "Check the land borders of Uganda because it includes Lake Victoria".
      const onLand = (lat: number, lng: number) => realWorld.units.filter((u) => isPointInsideGeometry({ lat, lng }, u.geometry)).map((u) => u.id);
      for (const [name, lat, lng] of [['Lake Victoria (Uganda side)', 0.0, 33.0], ['Lake Victoria (Tanzania side)', -1.5, 32.8], ['Lake Superior', 47.7, -87.5], ['Lake Tanganyika', -6.0, 29.6], ['Lake Malawi', -12.0, 34.6], ['Lake Baikal', 53.5, 108.0], ['Lago Titicaca', -15.8, -69.4]] as const)
        assertEqual(onLand(lat, lng).join(','), '', `${name} is water`);
      assertEqual(onLand(0.35, 32.58).join(','), 'UGA', 'Kampala is still in Uganda');
      const graph = graphFile('world');
      const edge = (a: string, b: string) => graph.edges.find((e) => e.kind === 'land' && ((e.a === a && e.b === b) || (e.a === b && e.b === a)));
      assert((edge('TZA', 'UGA')?.borderKm ?? 0) > 50 && (edge('TZA', 'UGA')?.borderKm ?? 999) < 250, `Uganda–Tanzania is the land stretch west of the lake: ${edge('TZA', 'UGA')?.borderKm} km`);
      assertEqual(edge('COD', 'TZA'), undefined, 'DR Congo and Tanzania meet only in Lake Tanganyika');
      const facts = readData('world-facts.json') as { units: Array<{ id: string; landlocked?: boolean }> };
      for (const id of ['UGA', 'MWI', 'BDI', 'ZMB', 'BOL', 'ETH', 'KGZ']) assert(facts.units.find((u) => u.id === id)?.landlocked === true, `${id} is landlocked (lake shores aren't coast)`);
      assert(facts.units.find((u) => u.id === 'TZA')?.landlocked === false, 'Tanzania has a coast');
    },
  },
  {
    name: 'Study after a round opens the place you did worst on (the earliest on a tie), not the first place',
    run: () => {
      const items = [{ id: 'FRA', score: 5000 }, { id: 'BMU', score: 0 }, { id: 'JPN', score: 0 }, { id: 'PER', score: 2400 }];
      assertEqual(placeToStudy(items, (i) => i.id, (i) => i.score), 'BMU', 'lowest score, earliest on a tie');
      assertEqual(placeToStudy([{ id: 'FRA', score: 5000 }, { id: 'DEU', score: 5000 }], (i) => i.id, (i) => i.score), 'FRA', 'all right: the first');
      assertEqual(placeToStudy([] as { id: string }[], (i) => i.id, () => 0), undefined, 'empty round');
    },
  },
  {
    name: 'The globe land is one mesh: every place has its own vertices, all on the globe, with borders on the globe too',
    run: () => {
      const shapes = decodeGlobe(JSON.parse(fs.readFileSync('public/data/world-globe.json', 'utf8')) as GlobeFile);
      const parts = landParts(shapes);
      const land = buildLandBuffers(parts, 4);
      const vertices = land.positions.length / 3;
      let covered = 0;
      for (const list of land.ranges.values()) for (const [, count] of list) covered += count;
      assertEqual(covered, vertices, 'the ranges cover every vertex once');
      for (const id of shapes.units.keys()) assert(land.ranges.has(id), `${id} has vertices`);
      assertEqual(land.contextIds.size, shapes.contextLand.length, 'context land is marked');
      assert(land.index.length % 3 === 0 && land.index.every((i) => i < vertices), 'indices are triangles of real vertices');
      const onGlobe = (xyz: Float32Array): boolean => {
        for (let i = 0; i < xyz.length; i += 3) if (Math.abs(Math.hypot(xyz[i], xyz[i + 1], xyz[i + 2]) - GLOBE_RADIUS) > 0.01) return false;
        return true;
      };
      assert(onGlobe(land.positions), 'caps lie on the globe');
      // P-02: places cut from the built world are exactly what building them alone gives.
      const ids = new Set(['FRA', 'IDN', 'FJI', 'RUS', 'CHL']);
      const alone = buildLandBuffers(parts.filter((part) => ids.has(part.id)), 4);
      const cut = sliceLandBuffers(land, parts, ids, 4);
      assert(cut.positions.length === alone.positions.length && cut.positions.every((v, i) => v === alone.positions[i]), 'same vertices');
      assert(cut.index.length === alone.index.length && cut.index.every((v, i) => v === alone.index[i]), 'same triangles');
      assert(cut.lines.length === alone.lines.length && cut.lines.every((v, i) => v === alone.lines[i]), 'same borders');
      assertEqual(JSON.stringify([...cut.ranges]), JSON.stringify([...alone.ranges]), 'same ranges');
      assert(land.lines.length % 6 === 0 && onGlobe(land.lines), 'border segments lie on the globe');
      // One draw call instead of one per island: the world has over a thousand separate polygons.
      assert(parts.length > 1000, `${parts.length} polygons`);
      const message = toMessage(land);
      assertEqual(message.ranges.length, land.ranges.size, 'ranges survive the trip from the worker');
    },
  },
  ...headersTests,
  ...registryArcsTests,
  ...stageTests,
  ...roundReducerTests,
  ...roundSyncTests,
  ...roundEndTests,
  ...answerKeysTests,
  ...apiTests, ...reportsTests,
  ...betaTests,
];

let passed = 0;

// Wave 2 reliability: the parsed-store cache (D4b), the save-failure note (B6) and pruning old Dailies (D4c).
const heavyDailies = (days: number, today: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const base = Date.parse(`${today}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const day = new Date(base - i * 86_400_000).toISOString().slice(0, 10);
    for (const scope of ['world', 'china'] as const) {
      const scores = [5000, 4250, 3000, 1500, 0].map((n) => Math.max(0, n - (i % 7) * 100));
      out[`${scope}:${day}`] = {
        scope, day, number: days - i, dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['A', 'B', 'C', 'D', 'E'],
        scores, max: 25000, completedAt: `${day}T08:10:00.000Z`,
        results: scores.map((score) => ({ dimension: 'capital', rawScore: score, finalScore: score, hintUsed: false, isCorrect: score > 0, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'A sentence of feedback about the answer.', detail: 'A longer explanation of how the score was worked out, kept for the summary.' })),
      };
    }
  }
  return out;
};
tests.push(
  {
    name: 'D4b: loadStore parses the stored string once, and callers changing their copy never change the cache',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      const before = storeParseCount.value;
      const a = loadStore();
      const b = loadStore();
      loadXp();
      loadCards();
      assertEqual(storeParseCount.value - before, 1, 'one parse for four reads of the same string');
      a.xp = 123456;
      a.scopes.world = createEmptyProgress();
      a.scopes.world.roundsPlayed = 99;
      assertEqual(loadStore().xp, 18, 'cached xp untouched');
      assertEqual(loadStore().scopes.world.roundsPlayed, 0, 'cached scopes untouched');
      assert(b !== loadStore(), 'each read gets its own copy');
      awardPracticeXp(18);
      assertEqual(loadXp(), 36, 'a save is seen by the next read');
    },
  },
  {
    name: 'D4b: another tab writing the store (a storage event) is seen by the next read',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      assertEqual(loadXp(), 18, 'this tab');
      // Another tab saves: the string changes under us (the storage event carries no data we need).
      const other = JSON.parse(localStorage.getItem(STORE_KEY)!);
      other.xp = 4321;
      localStorage.setItem(STORE_KEY, JSON.stringify(other));
      assertEqual(loadXp(), 4321, 'new string, new data');
      assertEqual(loadStore().xp, 4321, 'and cached from then on');
    },
  },
  {
    name: 'B6: a failing save is reported once, and reads still show what is really stored',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      let calls = 0;
      const stop = onSaveFailure(() => (calls += 1));
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      storage.setItem = () => {
        throw new Error('QuotaExceededError');
      };
      awardPracticeXp(18);
      awardPracticeXp(18);
      saveSettings({ sound: 'off' });
      storage.setItem = setItem;
      stop();
      assertEqual(calls, 1, 'one note for three failed saves');
      assertEqual(loadXp(), 18, 'unsaved XP is not shown as saved');
      assertEqual(loadSettings().sound, undefined, 'unsaved setting not cached');
    },
  },
  {
    name: 'D4c: Dailies older than 60 days drop their per-question details; Results, streak and XP are unchanged',
    run: () => {
      const today = '2026-12-08';
      memoryStorage();
      awardPracticeXp(18);
      const raw = JSON.parse(localStorage.getItem(STORE_KEY)!);
      raw.dailies = heavyDailies(3 * 365, today);
      raw.streakDays = Object.values(raw.dailies as Record<string, { day: string }>).map((d) => d.day).filter((d, i, all) => all.indexOf(d) === i).sort();
      const heavy = JSON.stringify(raw);
      const historyBefore = JSON.stringify(combinedHistory(raw.history ?? [], raw.dailies));
      // Streak and XP never read the Dailies: the same with no Dailies at all.
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...raw, dailies: {} }));
      const streakBefore = loadDayStreak();
      const xpBefore = loadXp();
      const store = { ...raw, dailies: structuredClone(raw.dailies) } as ReturnType<typeof loadStore>;
      assert(pruneDailies(store, today), 'something pruned');
      assert(!pruneDailies(store, today), 'idempotent');
      const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - DAILY_DETAIL_DAYS * 86_400_000).toISOString().slice(0, 10);
      for (const d of Object.values(store.dailies!)) {
        assertEqual(Boolean(d.results), d.day >= cutoff, `details kept only for recent days (${d.day})`);
        assertEqual(d.scores.length, 5, 'scores kept');
      }
      assertEqual(JSON.stringify(combinedHistory(store.history ?? [], store.dailies ?? {})), historyBefore, 'Results history identical');
      // At load (by the real date): pruned and saved once, then left alone.
      memoryStorage();
      localStorage.setItem(STORE_KEY, heavy);
      const loaded = loadResultsData();
      const after = localStorage.getItem(STORE_KEY)!;
      assert(after.length < heavy.length / 2, `store shrinks (${heavy.length} -> ${after.length})`);
      assertEqual(JSON.stringify(combinedHistory(loaded.history, loaded.dailies)), historyBefore, 'Results history identical after load');
      assertEqual(loadDayStreak(), streakBefore, 'streak identical');
      assertEqual(loadXp(), xpBefore, 'XP identical');
      loadStore();
      assertEqual(localStorage.getItem(STORE_KEY), after, 'no further writes');
    },
  },
);

tests.push(
  {
    name: 'COR-1: an unreadable geofusion-v3 record is copied aside before anything replaces it',
    run: () => {
      memoryStorage();
      const broken = '{"version":3,"xp":5000,"scopes":{"world":'; // cut off mid-write
      localStorage.setItem(STORE_KEY, broken);
      loadStore();
      awardPracticeXp(18);
      assertEqual(localStorage.getItem('geofusion-v3-unreadable'), broken, 'the unreadable text is kept');
      assertEqual(loadXp(), 18, 'and the app carries on with a fresh store');
      // A second, different unreadable record never replaces the first copy, and is not written over.
      const second = '{"version":3,"xp":7000';
      localStorage.setItem(STORE_KEY, second);
      loadStore();
      awardPracticeXp(18);
      assertEqual(localStorage.getItem('geofusion-v3-unreadable'), broken, 'first copy kept');
      assertEqual(localStorage.getItem(STORE_KEY), second, 'second record left as it was');
      assert(savingIsStopped(), 'nothing is saved in this page');
      resumeSavingForTests();
    },
  },
  {
    name: 'COR-1: a geofusion-v3 record from a newer version is never written over, and the Reload note is shown',
    run: () => {
      memoryStorage();
      const newer = JSON.stringify({ version: STORE_VERSION + 1, savedAt: '2026-12-14T00:00:00.000Z', xp: 5000, scopes: { world: {}, china: {} }, beta: { key: 'k'.repeat(43) } });
      localStorage.setItem(STORE_KEY, newer);
      let notes = 0;
      const stop = onSaveFailure(() => (notes += 1));
      loadStore();
      awardPracticeXp(18);
      saveSettings({ sound: 'off' });
      stop();
      assertEqual(localStorage.getItem(STORE_KEY), newer, 'the newer record is untouched');
      assert(savingIsStopped(), 'nothing is saved in this page');
      assert(hasNewerStore(), 'the page knows a newer version saved this record');
      assertEqual(notes, 1, 'the note is shown once');
      resumeSavingForTests();
    },
  },
);

tests.push(
  {
    name: 'PERF-2: a finished Daily is saved in one write: a tab closed after the first write keeps all of it or none',
    run: () => {
      memoryStorage();
      const day = utcDay();
      awardPracticeXp(18); // a store exists
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      let writes = 0;
      // The tab "closes" after its first write of the store: every later write is lost.
      storage.setItem = (key: string, value: string) => {
        if (key === STORE_KEY && ++writes > 1) return;
        setItem.call(storage, key, value);
      };
      const unit = { id: 'FRA', name: 'France' } as unknown as RoundQuestion['unit'];
      const questions: RoundQuestion[] = [{ dimension: 'capital', unit }];
      const results = [{ dimension: 'capital' as const, rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' }];
      const before = storeParseCount.value;
      scoreRound({ scope: 'world', mode: 'daily', dailyDay: day, dailyNo: 1, pinTier: 'easy', pinRegion: 'all', bestKey: '' }, questions, results, null, day);
      storage.setItem = setItem;
      assertEqual(writes, 1, 'one write of the store');
      assert(storeParseCount.value - before <= 1, `the store is parsed at most once (${storeParseCount.value - before})`);
      const stored = JSON.parse(localStorage.getItem(STORE_KEY)!);
      assertEqual(stored.scopes.world.roundsPlayed, 1, 'stats saved');
      assert(Boolean(stored.dailies?.[`world:${day}`]), 'and the Daily record with them');
      assertEqual(stored.xp > 18, true, 'and its XP');
    },
  },
  {
    name: 'PERF-2: Name It / Silhouette rounds (recordScoredRound) are saved in one write; nothing is written if a step throws',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      let writes = 0;
      storage.setItem = (key: string, value: string) => {
        if (key === STORE_KEY) writes += 1;
        setItem.call(storage, key, value);
      };
      const unit = { id: 'FRA', name: 'France' } as unknown as RoundQuestion['unit'];
      const result = { dimension: 'capital' as const, rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' };
      recordScoredRound('world', [{ dimension: 'capital', unit }], [result], undefined, { scope: 'world', mode: 'silhouette', score: 5000, max: 5000 });
      assertEqual(writes, 1, 'one write');
      assertEqual(loadStore().scopes.world.roundsPlayed, 1, 'stats saved');
      const saved = localStorage.getItem(STORE_KEY);
      let threw = false;
      try {
        inOneWrite(() => {
          awardPracticeXp(18);
          throw new Error('a step failed');
        });
      } catch {
        threw = true;
      }
      storage.setItem = setItem;
      assert(threw, 'the error is passed on');
      assertEqual(localStorage.getItem(STORE_KEY), saved, 'nothing written');
    },
  },
);

tests.push(...roundEndNewerStoreTests);

// In order, one at a time; a test may be async (the beta API tests).
for (const [index, test] of tests.entries()) {
  try {
    await test.run();
    passed += 1;
    console.log(`PASS ${index + 1}/${tests.length} - ${test.name}`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`FAIL ${index + 1}/${tests.length} - ${test.name}: ${reason}`);
  }
}

console.log(`\nSummary: ${passed}/${tests.length} tests passed.`);
if (passed !== tests.length) {
  process.exitCode = 1;
}
