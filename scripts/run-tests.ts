// The unit tests: `npm test` runs every suite, in order; `npx tsx scripts/run-tests.ts <suite>` runs one.
// Each engine module's tests live in scripts/tests/<suite>.test.ts (MNT-1, 14 Dec 2026).
import { TestCase } from './tests/harness.ts';
// Import order matters: sound.ts (in the ui suite) reads `window` when it loads, so it comes before the worker
// window stub, as it did when every test lived in this file. The data suite also imports the stub itself.
import { uiTests } from './tests/ui.test.ts';
import '../src/surfaces/workerWindow.ts';
import { scoringTests } from './tests/scoring.test.ts';
import { questionsTests } from './tests/questions.test.ts';
import { capitalsTests } from './tests/capitals.test.ts';
import { geoTests } from './tests/geo.test.ts';
import { dataTests } from './tests/data.test.ts';
import { globeLandTests } from './tests/globe-land.test.ts';
import { globeCameraTests } from './tests/globe-camera.test.ts';
import { dailyTests } from './tests/daily.test.ts';
import { dailyDrawTests } from './tests/daily-draw.test.ts';
import { dailyHistoryTests } from './tests/daily-history.test.ts';
import { sendTests } from './tests/send.test.ts';
import { storeTests } from './tests/store.test.ts';
import { levelsTests } from './tests/levels.test.ts';
import { srsTests } from './tests/srs.test.ts';
import { sharedRunTests } from './tests/shared-run.test.ts';
import { pinpointTests } from './tests/pinpoint.test.ts';
import { silhouetteTests } from './tests/silhouette.test.ts';
import { biggerTests } from './tests/bigger.test.ts';
import { flightTests } from './tests/flight.test.ts';
import { sprintTests } from './tests/sprint.test.ts';
import { charactersTests } from './tests/characters.test.ts';
import { passportTests } from './tests/passport.test.ts';
import { nameItTests } from './tests/name-it.test.ts';
import { resultsTests } from './tests/results.test.ts';
import { routesTests } from './tests/routes.test.ts';
import { sunTests } from './tests/sun.test.ts';
import { dialTests } from './tests/dial.test.ts';
import { estimateScaleTests } from './tests/estimate-scale.test.ts';
import { frontPlacesTests } from './tests/front-places.test.ts';
import { globeTurnTests } from './tests/globe-turn.test.ts';
import { warmUpTests } from './tests/warm-up.test.ts';
import { studyTests } from './tests/study.test.ts';
import { headersTests } from './tests/headers.test.ts';
import { manifestTests } from './tests/manifest.test.ts';
import { pageTests } from './tests/page.test.ts';
import { pagesTests } from './tests/pages.test.ts';
import { placesTests } from './tests/places.test.ts';
import { registryArcsTests } from './tests/registry-arcs.test.ts';
import { outlinesTests } from './tests/outlines.test.ts';
import { stageTests } from './tests/stage.test.ts';
import { roundReducerTests } from './tests/round-reducer.test.ts';
import { measureTests } from './tests/measure.test.ts';
import { roundSyncTests } from './tests/round-sync.test.ts';
import { roundEndTests, roundEndNewerStoreTests } from './tests/round-end.test.ts';
import { answerKeysTests } from './tests/answer-keys.test.ts';
import { apiTests } from './tests/api.test.ts';
import { reportsTests } from './tests/reports.test.ts';
import { betaTests } from './tests/beta.test.ts';
import { redealTests } from './tests/redeal.test.ts';
import { difficultyTests } from './tests/difficulty.test.ts';

/** Every suite, in the order a full run takes them. */
const suites: Record<string, TestCase[]> = {
  'scoring': scoringTests,
  'questions': questionsTests,
  'capitals': capitalsTests,
  'geo': geoTests,
  'data': dataTests,
  'globe-land': globeLandTests,
  'globe-camera': globeCameraTests,
  'daily': dailyTests,
  'daily-draw': dailyDrawTests,
  'daily-history': dailyHistoryTests,
  'send': sendTests, // before the store's (see the file)
  'store': storeTests,
  'levels': levelsTests,
  'srs': srsTests,
  'shared-run': sharedRunTests,
  'pinpoint': pinpointTests,
  'silhouette': silhouetteTests,
  'bigger': biggerTests,
  'flight': flightTests,
  'sprint': sprintTests,
  'characters': charactersTests,
  'passport': passportTests,
  'name-it': nameItTests,
  'difficulty': difficultyTests,
  'results': resultsTests,
  'routes': routesTests,
  'sun': sunTests,
  'dial': dialTests,
  'estimate-scale': estimateScaleTests,
  'front-places': frontPlacesTests,
  'globe-turn': globeTurnTests,
  'warm-up': warmUpTests,
  'study': studyTests,
  'ui': uiTests,
  'headers': headersTests,
  'manifest': manifestTests,
  'page': pageTests,
  'pages': pagesTests,
  'places': placesTests,
  'registry-arcs': registryArcsTests,
  'outlines': outlinesTests,
  'stage': stageTests,
  'round-reducer': roundReducerTests,
  'measure': measureTests,
  'round-sync': roundSyncTests,
  'redeal': redealTests,
  'round-end': [...roundEndTests, ...roundEndNewerStoreTests],
  'answer-keys': answerKeysTests,
  'api': apiTests,
  'reports': reportsTests,
  'beta': betaTests,
};

const only = process.argv[2];
if (only && !suites[only]) {
  console.error(`No suite "${only}". Suites: ${Object.keys(suites).join(', ')}`);
  process.exit(2);
}
const tests = only ? suites[only] : Object.values(suites).flat();
let passed = 0;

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