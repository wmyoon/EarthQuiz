// The unit tests: `npm test` runs every suite, in order; `npx tsx scripts/run-tests.ts <suite>` runs one.
// Each engine module's tests live in scripts/tests/<suite>.test.ts (MNT-1, 14 Dec 2026).
import fs from 'node:fs';
import { awardDailyXp, awardPracticeXp, loadStore, HISTORY_LIMIT, loadHistory, recordScoredRound, sanitizeHistory, loadSettings, saveMapChoice, saveSettings } from '../src/store/progress.ts';
import { levelFromXp } from '../src/engine/levels.ts';
import { parseHash, routeHash } from '../src/app/router.ts';
import { placeToStudy } from '../src/engine/study.ts';
import { filterOptions } from '../src/ui/NamePicker.tsx';
import { CUES } from '../src/ui/sound.ts';
import '../src/surfaces/workerWindow.ts';
import { combinedHistory, nextFreezeIn, recentByDay, roundsByMode, roundsToNextLevel, streakCalendar, streakFacts, xpByDay } from '../src/engine/results.ts';
import { chooseSurface } from '../src/surfaces/capability.ts';
import { TestCase, assertEqual, assert, memoryStorage } from './tests/harness.ts';
import { scoringTests } from './tests/scoring.test.ts';
import { questionsTests } from './tests/questions.test.ts';
import { geoTests } from './tests/geo.test.ts';
import { dataTests } from './tests/data.test.ts';
import { dailyTests } from './tests/daily.test.ts';
import { storeTests } from './tests/store.test.ts';
import { levelsTests } from './tests/levels.test.ts';
import { srsTests } from './tests/srs.test.ts';
import { sharedRunTests } from './tests/shared-run.test.ts';
import { pinpointTests } from './tests/pinpoint.test.ts';
import { silhouetteTests } from './tests/silhouette.test.ts';
import { biggerTests } from './tests/bigger.test.ts';
import { sprintTests } from './tests/sprint.test.ts';
import { charactersTests } from './tests/characters.test.ts';
import { passportTests } from './tests/passport.test.ts';
import { nameItTests } from './tests/name-it.test.ts';
import { headersTests } from './tests/headers.test.ts';
import { registryArcsTests } from './tests/registry-arcs.test.ts';
import { stageTests } from './tests/stage.test.ts';
import { roundReducerTests } from './tests/round-reducer.test.ts';
import { roundSyncTests } from './tests/round-sync.test.ts';
import { roundEndTests, roundEndNewerStoreTests } from './tests/round-end.test.ts';
import { answerKeysTests } from './tests/answer-keys.test.ts';
import { apiTests } from './tests/api.test.ts';
import { reportsTests } from './tests/reports.test.ts';
import { betaTests } from './tests/beta.test.ts';

/** Tests not yet moved to their own file. */
const inlineTests: TestCase[] = [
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
    name: 'Phase 3a: retired modes (Hot & Cold, Sprint) send old links to Home in the same scope, with a note',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/hotcold/china/play')), JSON.stringify({ name: 'home', scope: 'china', retired: 'Hot & Cold' }), 'hotcold china');
      assertEqual(JSON.stringify(parseHash('#/sprint/world/europe')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Find them all, fast' }), 'sprint');
      assertEqual(JSON.stringify(parseHash('#/hotcold')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Hot & Cold' }), 'no scope');
      assertEqual(parseHash('#/silhouette/world').name, 'silhouette', 'other modes untouched');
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
  },
  {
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
    name: 'Study after a round opens the place you did worst on (the earliest on a tie), not the first place',
    run: () => {
      const items = [{ id: 'FRA', score: 5000 }, { id: 'BMU', score: 0 }, { id: 'JPN', score: 0 }, { id: 'PER', score: 2400 }];
      assertEqual(placeToStudy(items, (i) => i.id, (i) => i.score), 'BMU', 'lowest score, earliest on a tie');
      assertEqual(placeToStudy([{ id: 'FRA', score: 5000 }, { id: 'DEU', score: 5000 }], (i) => i.id, (i) => i.score), 'FRA', 'all right: the first');
      assertEqual(placeToStudy([] as { id: string }[], (i) => i.id, () => 0), undefined, 'empty round');
    },
  },
];

/** Every suite, in the order a full run takes them. */
const suites: Record<string, TestCase[]> = {
  'run-tests': inlineTests,
  'scoring': scoringTests,
  'questions': questionsTests,
  'geo': geoTests,
  'data': dataTests,
  'daily': dailyTests,
  'store': storeTests,
  'levels': levelsTests,
  'srs': srsTests,
  'shared-run': sharedRunTests,
  'pinpoint': pinpointTests,
  'silhouette': silhouetteTests,
  'bigger': biggerTests,
  'sprint': sprintTests,
  'characters': charactersTests,
  'passport': passportTests,
  'name-it': nameItTests,
  'headers': headersTests,
  'registry-arcs': registryArcsTests,
  'stage': stageTests,
  'round-reducer': roundReducerTests,
  'round-sync': roundSyncTests,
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