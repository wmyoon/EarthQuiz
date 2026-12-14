// The unit tests: `npm test` runs every suite, in order; `npx tsx scripts/run-tests.ts <suite>` runs one.
// Each engine module's tests live in scripts/tests/<suite>.test.ts (MNT-1, 14 Dec 2026).
import type { QuestionResult } from '../src/types.ts';
import fs from 'node:fs';
import { awardDailyXp, awardPracticeXp, loadStore, HISTORY_LIMIT, loadHistory, recordScoredRound, sanitizeHistory, loadSettings, saveMapChoice, saveSettings } from '../src/store/progress.ts';
import { levelFromXp } from '../src/engine/levels.ts';
import { reviewCard } from '../src/engine/srs.ts';
import { bearingDeg, evaluateSilhouetteGuess, findPlace, guessedNeighbours, landNeighbours, MAX_GUESSES, silhouetteScore } from '../src/engine/silhouette.ts';
import { askFor, biggerPool, Carry, firstPair, MAX_STAY, MIN_RATIO, metricValue, nextInChain, nextPair, Pair, winner } from '../src/engine/bigger.ts';
import { applyRoundToPassport, earnsStamp, MEDAL_PERCENT, medalFor, nextMedal, percentOfFull, regionStandings, sanitizePassport, stampedIds } from '../src/engine/passport.ts';
import { parseHash, routeHash } from '../src/app/router.ts';
import { landShare, MAX_HALF_SPAN, MIN_LAND_SHARE, spotHalfSpan } from '../src/lib/spotFrame.ts';
import { placeToStudy } from '../src/engine/study.ts';
import { buildChoiceRound, CHOICE_SIZE, settleSpotLedger, SpotLedger, timedPoints } from '../src/engine/choice.ts';
import { buildCharacterRound, characterScore } from '../src/engine/characters.ts';
import { CHINA_ABBREVIATIONS } from '../src/data/china-abbreviations.ts';
import { filterOptions } from '../src/ui/NamePicker.tsx';
import { inRegion, pinpointPool, regionOptions, regionsOf, buildPinpointRound, chineseAsk, inTier, pinpointBestKey } from '../src/engine/pinpoint.ts';
import { CUES } from '../src/ui/sound.ts';
import '../src/surfaces/workerWindow.ts';
import { combinedHistory, nextFreezeIn, recentByDay, roundsByMode, roundsToNextLevel, streakCalendar, streakFacts, xpByDay } from '../src/engine/results.ts';
import { formatTime, sprintFrame, sprintOrder, sprintPool, sprintRegions, sprintTime } from '../src/engine/sprint.ts';
import { mulberry32 } from '../src/lib/random.ts';
import { sizeComparison } from '../src/engine/facts.ts';
import { chooseSurface } from '../src/surfaces/capability.ts';
import { fittedScene, haversineDistanceKm, localScene, outlineSpan } from '../src/lib/geo.ts';
import { shortChineseName, shortEnglishName } from '../src/lib/strings.ts';
import { TestCase, assertEqual, assert, memoryStorage, readData, realWorld, realChina, factsFile } from './tests/harness.ts';
import { scoringTests } from './tests/scoring.test.ts';
import { questionsTests } from './tests/questions.test.ts';
import { geoTests } from './tests/geo.test.ts';
import { dataTests } from './tests/data.test.ts';
import { dailyTests } from './tests/daily.test.ts';
import { storeTests } from './tests/store.test.ts';
import { levelsTests } from './tests/levels.test.ts';
import { srsTests } from './tests/srs.test.ts';
import { sharedRunTests } from './tests/shared-run.test.ts';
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
    name: 'Phase 3a: retired modes (Hot & Cold, Sprint) send old links to Home in the same scope, with a note',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/hotcold/china/play')), JSON.stringify({ name: 'home', scope: 'china', retired: 'Hot & Cold' }), 'hotcold china');
      assertEqual(JSON.stringify(parseHash('#/sprint/world/europe')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Find them all, fast' }), 'sprint');
      assertEqual(JSON.stringify(parseHash('#/hotcold')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Hot & Cold' }), 'no scope');
      assertEqual(parseHash('#/silhouette/world').name, 'silhouette', 'other modes untouched');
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