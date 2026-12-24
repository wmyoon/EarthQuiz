// Silhouette (src/engine/silhouette.ts): directions, distances, neighbour clues.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import fs from 'node:fs';
import {
  bearingDeg,
  borderGraph,
  borderingIds,
  buildSilhouetteRound,
  clueKm,
  DOT_OUTLINES,
  DOTS_AFTER,
  evaluateSilhouetteGuess,
  fairPool,
  findPlace,
  guessedNeighbours,
  heldBackOutlines,
  landNeighbours,
  LEAST_TURN,
  MAX_GUESSES,
  NEAR_MISS_SCORE,
  outlineTurn,
  proximityFor,
  silhouetteScore,
} from '../../src/engine/silhouette.ts';
import { decodeOutline, OutlineFile } from '../../src/data/outlines.ts';
import { answersXp } from '../../src/engine/levels.ts';
import { applyRoundToPassport } from '../../src/engine/passport.ts';
import { buildRoundQuestions } from '../../src/engine/picker.ts';
import { scoreBand, scoreByGuesses, srsRating } from '../../src/engine/scoring.ts';
import { applyRoundToCards, unitSrsWeight } from '../../src/engine/srs.ts';
import { fittedScene, geometryToFittedPath, haversineDistanceKm, turnedFit } from '../../src/lib/geo.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import type { QuestionResult, RegionGeometry } from '../../src/types.ts';
import { TestCase, assertEqual, assert, readData, realWorld, realChina, factsFile } from './harness.ts';

export const silhouetteTests: TestCase[] = [
  {
    name: 'Silhouette: map directions (from the mystery place to the guess) and compass words, proximity, alias matching, 10, 9, 7, 6, 4 and 3 marks by guess',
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
      assertEqual(silhouetteScore(3, true), 3500, 'third');
      assertEqual(silhouetteScore(6, true), 1500, 'sixth');
      assertEqual(silhouetteScore(6, false), 0, 'not solved');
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
  // --- Fair clues (World only, 21 Dec 2026) ---------------------------------------------------------------
  {
    name: 'Fair clues: the World’s proximity falls off as 100·e^(−km/2,000) from the rounded distance; China’s is as it was; a wrong guess never shows 100',
    run: () => {
      assertEqual(clueKm(0), 50, 'under 100 km: its middle');
      assertEqual(clueKm(99.9), 50, 'still under');
      assertEqual(clueKm(100), 100, '100');
      assertEqual(clueKm(149), 100, 'down');
      assertEqual(clueKm(150), 200, 'up');
      assertEqual(clueKm(4469), 4500, 'Poland to Russia');
      assertEqual(proximityFor('world', 2000), 37, 'World: 1/e at 2,000 km');
      assertEqual(proximityFor('china', 1500), 77, 'China, as before: a straight line to 0 at 6,508 km');
      assertEqual(proximityFor('china', 3254), 50, 'China, half way');
      assertEqual(proximityFor('china', 10), 99, 'China: a wrong guess never reads 100');
      assertEqual(proximityFor('world', 1000), 61, 'World, 1,000 km');
      assertEqual(proximityFor('world', 20000), 0, 'the far side of the world');
      // Places that the same clue distance stands for read the same: the figure gives away nothing more.
      assertEqual(proximityFor('world', 951), proximityFor('world', 1049), 'one figure for a whole step');
      for (const [scope, reg] of [['world', realWorld], ['china', realChina]] as const) {
        let top = 0;
        for (const target of reg.units) {
          for (const guess of reg.units) {
            const f = evaluateSilhouetteGuess(scope, target, guess);
            if (guess.id === target.id) {
              assert(f.correct && f.proximity === 100 && !f.borders, `${target.id}: the answer is 100`);
              continue;
            }
            assert(Number.isInteger(f.proximity) && f.proximity >= 0 && f.proximity <= 99, `${guess.id} for ${target.id}: ${f.proximity}`);
            assertEqual(f.proximity, proximityFor(scope, f.distanceKm), 'from the distance');
            top = Math.max(top, f.proximity);
          }
        }
        assert(top >= 97, `${scope}: the nearest wrong guess reads ${top}`);
      }
      // Saint Martin for Sint Maarten showed 100%.
      const unit = (id: string) => realWorld.units.find((u) => u.id === id)!;
      assert(evaluateSilhouetteGuess('world', unit('SXM'), unit('MAF')).proximity < 100, 'Saint Martin for Sint Maarten');
      // The exact distance is kept.
      const f = evaluateSilhouetteGuess('world', unit('FRA'), unit('DEU'));
      assertEqual(f.distanceKm, haversineDistanceKm(unit('DEU').labelPoint, unit('FRA').labelPoint), 'exact km in the engine');
      // Closer is never lower.
      let last = 100;
      for (let km = 0; km <= 20000; km += 37) {
        const p = proximityFor('world', km);
        assert(p <= last, `falls with distance at ${km} km`);
        last = p;
      }
    },
  },
  {
    name: 'Fair clues: a guess says it borders the answer when it is one of the places outlined beside it, and only then',
    run: () => {
      const world = lightUnitsFromFacts(factsFile('world')); // the places as Silhouette has them: no shapes
      const links = (scope: 'world' | 'china', id: string) => factsFile(scope).units.find((u) => u.id === id)!.neighbours;
      const unit = (id: string) => world.find((u) => u.id === id)!;
      const outlines = JSON.parse(fs.readFileSync('public/data/outlines.json', 'utf8')) as Record<string, OutlineFile>;
      const zaf = borderingIds(unit('ZAF'), world, links('world', 'ZAF'), outlines.ZAF.near);
      assert(evaluateSilhouetteGuess('world', unit('ZAF'), unit('ZWE'), zaf).borders, 'Zimbabwe borders South Africa');
      assert(!evaluateSilhouetteGuess('world', unit('ZAF'), unit('KOR'), zaf).borders, 'South Korea does not');
      assert(!evaluateSilhouetteGuess('world', unit('ZAF'), unit('ZAF'), zaf).borders, 'the answer does not border itself');
      assert(!evaluateSilhouetteGuess('world', unit('ZAF'), unit('ZWE')).borders, 'with no list, nothing borders');
      assertEqual(borderingIds(unit('ISL'), world, links('world', 'ISL'), outlines.ISL.near).size, 0, 'an island: none');
      // The outline's own list is what the screen draws from: for every World place it is the set used.
      for (const u of world) {
        const near = outlines[u.id].near;
        assertEqual([...borderingIds(u, world, links('world', u.id), near)].sort().join(), [...near].sort().join(), `${u.id}: the outline's neighbours`);
        // Without the outline (not yet loaded), the land links of the facts: never fewer.
        const fromFacts = borderingIds(u, world, links('world', u.id));
        assert(near.every((id) => fromFacts.has(id)), `${u.id}: the facts have every neighbour the outline has`);
      }
      // The one known difference, left as it is: France's outline (the mainland) leaves out French Guiana's neighbours.
      const fra = borderingIds(unit('FRA'), world, links('world', 'FRA'));
      assertEqual([...fra].filter((id) => !outlines.FRA.near.includes(id)).sort().join(), 'BRA,SUR', 'France, by the facts alone');
      // China, and the World with its maps: the places landNeighbours gives.
      for (const [scope, reg] of [['world', realWorld], ['china', realChina]] as const) {
        for (const u of reg.units) {
          const want = landNeighbours(u, links(scope, u.id), reg.units).map((n) => n.unit.id).sort().join();
          assertEqual([...borderingIds(u, reg.units, links(scope, u.id))].sort().join(), want, `${scope} ${u.id}`);
        }
      }
      const gd = borderingIds(realChina.units.find((u) => u.id === 'CN-HK')!, realChina.units, links('china', 'CN-HK'));
      assert(gd.has('CN-GD') && gd.size === 1, 'Hong Kong borders Guangdong only');
    },
  },
  {
    name: 'Fair clues: an outline unsolved after six guesses scores 500 if a guess bordered it; giving up scores 0; solves are as before',
    run: () => {
      assertEqual(NEAR_MISS_SCORE, 500, '1 mark');
      assertEqual(scoreBand(NEAR_MISS_SCORE), 'miss', 'which scores, without a medal');
      assertEqual(silhouetteScore(MAX_GUESSES, false, true), 500, 'all six used, one bordered it');
      assertEqual(silhouetteScore(MAX_GUESSES, false, false), 0, 'all six used, none bordered it');
      assertEqual(silhouetteScore(MAX_GUESSES, false), 0, 'as it was when nothing is said of borders');
      for (let used = 0; used < MAX_GUESSES; used += 1) assertEqual(silhouetteScore(used, false, true), 0, `gave up after ${used}: nothing, neighbour or not`);
      for (let used = 1; used <= MAX_GUESSES; used += 1) {
        assertEqual(silhouetteScore(used, true, true), scoreByGuesses(used, true), `solved in ${used}: the neighbour changes nothing`);
        assert(silhouetteScore(used, true) > NEAR_MISS_SCORE, `any solve (${used}) beats a near miss`);
      }
      // The other games' rule is untouched.
      assertEqual(scoreByGuesses(6, false), 0, 'scoreByGuesses');
      // What a 500 does downstream: a mark with no medal, so no XP; the card is rated as a miss is, and nothing stored changes shape.
      assertEqual(answersXp([500]), 0, 'no XP without a medal');
      assertEqual(answersXp([0]), 0, 'none for a miss');
      assertEqual(srsRating(500, false, false), 'again', 'rated Again, as a miss is');
      assertEqual(srsRating(500, false, false), srsRating(0, false, false), 'the same rating as 0');
      const result = (score: number): QuestionResult => ({ dimension: 'outline', rawScore: score, finalScore: score, hintUsed: false, isCorrect: false, guessLabel: '6 guesses', answerLabel: 'France', feedback: '' });
      const questions = [{ dimension: 'outline' as const, unit: { id: 'FRA' } }];
      const now = new Date('2026-12-21T12:00:00Z');
      const [miss, near] = [0, 500].map((score) => applyRoundToCards({}, 'world', questions, [result(score)], now));
      assertEqual(JSON.stringify(near), JSON.stringify(miss), 'the same card as after a miss');
      assertEqual(unitSrsWeight(near, 'world', 'FRA', new Date(now.getTime() + 2 * 86_400_000)), 1.8, 'it comes back as a miss does');
      const [pm, pn] = [0, 500].map((score) => applyRoundToPassport({}, 'world', questions, [result(score)], now));
      assertEqual(pn.newStamps.length, 0, 'no stamp');
      assertEqual(JSON.stringify(pn.passport).replace('500]', '0]'), JSON.stringify(pm.passport), 'the passport differs only by the score kept');
    },
  },
  {
    name: 'Fair rounds: no two places that border each other, the dot outlines wait for 15 outlines answered, and the same seed gives the same round',
    run: () => {
      const world = lightUnitsFromFacts(factsFile('world'));
      const graphs = { world: borderGraph(world, factsFile('world')), china: borderGraph(realChina.units, factsFile('china')) };
      // Both ways round, and France and Suriname count (French Guiana), whichever is asked.
      for (const graph of Object.values(graphs)) for (const [a, set] of graph) for (const b of set) assert(graph.get(b)!.has(a), `${a}–${b} both ways`);
      assert(graphs.world.get('FRA')!.has('SUR') && graphs.world.get('SUR')!.has('FRA') && graphs.world.get('BRA')!.has('FRA'), 'France, Suriname and Brazil');
      assert(graphs.world.get('ZAF')!.has('LSO') && graphs.world.get('ISL')!.size === 0, 'an enclave; an island');
      assert(graphs.china.get('CN-HK')!.has('CN-GD') && graphs.china.get('CN-HI')!.size === 0, 'Hong Kong; Hainan');
      // The World from its maps gives the same pairs as from the facts alone.
      const full = borderGraph(realWorld.units, factsFile('world'));
      for (const u of world) assertEqual([...full.get(u.id)!].sort().join(), [...graphs.world.get(u.id)!].sort().join(), `${u.id}: maps and facts agree`);

      const bordering = (graph: typeof graphs.world, ids: string[]): boolean => ids.some((a) => ids.some((b) => a !== b && graph.get(a)!.has(b)));
      const newPlayer = heldBackOutlines('world', []);
      assertEqual(newPlayer.size, 15, 'the dot outlines');
      assertEqual(heldBackOutlines('china', []).size, 0, 'none in China');
      const keys = (n: number, kind = 'outline') => world.slice(0, n).map((u) => `world:${u.id}:${kind}`);
      assertEqual(heldBackOutlines('world', keys(DOTS_AFTER - 1)).size, 15, 'still held back at 14');
      assertEqual(heldBackOutlines('world', keys(DOTS_AFTER)).size, 0, 'let in at 15');
      assertEqual(heldBackOutlines('world', [...keys(40, 'capital'), ...keys(40).map((k) => k.replace('world:', 'china:'))]).size, 15, 'other question types and China’s cards don’t count');

      let withPair = 0;
      let dots = 0;
      for (const scope of ['world', 'china'] as const) {
        const units = scope === 'world' ? world : realChina.units;
        const fair = { borders: graphs[scope], heldBack: heldBackOutlines(scope, []) };
        let previous = new Set<string>();
        for (let seed = 1; seed <= 3000; seed += 1) {
          const round = buildSilhouetteRound(scope, units, 5, seed * 7919 + 53, previous, undefined, fair).map((u) => u.id);
          assertEqual(new Set(round).size, 5, `${scope} ${seed}: five different places`);
          assert(!bordering(graphs[scope], round), `${scope} ${seed}: ${round.join()} has two that border each other`);
          assert(!round.some((id) => fair.heldBack.has(id)), `${scope} ${seed}: a dot outline for a new player`);
          assert(!round.some((id) => previous.has(id)), `${scope} ${seed}: none from the round before`);
          if (seed <= 50) assertEqual(buildSilhouetteRound(scope, units, 5, seed * 7919 + 53, previous, undefined, fair).map((u) => u.id).join(), round.join(), 'the same seed, the same round');
          previous = new Set(round);
        }
        // What the rule is for: the picker alone does deal such rounds.
        if (scope === 'world') {
          for (let seed = 1; seed <= 3000; seed += 1) {
            const old = buildRoundQuestions(scope, units, Array.from({ length: 5 }, () => 'outline' as const), seed * 7919 + 53, new Set(), {}).map((q) => q.unit.id);
            if (bordering(graphs[scope], old)) withPair += 1;
            if (old.some((id) => DOT_OUTLINES.has(id))) dots += 1;
          }
        }
      }
      assert(withPair > 300 && dots > 150, `the picker alone: ${withPair} of 3,000 rounds with a bordering pair, ${dots} with a dot outline`);
      // With some history, the dots come back, and are still never beside a neighbour (they have none).
      const open = { borders: graphs.world, heldBack: heldBackOutlines('world', keys(DOTS_AFTER)) };
      let seen = 0;
      for (let seed = 1; seed <= 3000; seed += 1) if (buildSilhouetteRound('world', world, 5, seed, new Set(), undefined, open).some((u) => DOT_OUTLINES.has(u.id))) seen += 1;
      assert(seen > 150, `dot outlines for a player with history: ${seen} of 3,000 rounds`);
      // A different seed, a different round; and the repetition weights are used (a weight of 0 is never drawn).
      const fair = { borders: graphs.world, heldBack: newPlayer };
      const a = buildSilhouetteRound('world', world, 5, 11, new Set(), undefined, fair).map((u) => u.id).join();
      assert([12, 13, 14].some((seed) => buildSilhouetteRound('world', world, 5, seed, new Set(), undefined, fair).map((u) => u.id).join() !== a), 'other seeds differ');
      for (let seed = 1; seed <= 300; seed += 1) {
        const round = buildSilhouetteRound('world', world, 5, seed, new Set(), (id) => (id < 'M' ? 0 : 1), fair);
        assert(round.every((u) => u.id >= 'M'), 'weights of 0 are never drawn');
      }
      // Each rule gives way rather than leave nothing: a pool where everything borders what is picked.
      const three = world.filter((u) => ['FRA', 'DEU', 'BEL'].includes(u.id));
      assertEqual(new Set(buildSilhouetteRound('world', three, 3, 5, new Set(), undefined, fair).map((u) => u.id)).size, 3, 'three neighbours, all asked');
      assertEqual(fairPool(world, ['FRA'], fair).some((u) => ['DEU', 'ESP', 'SUR', 'BRA', 'FRA'].includes(u.id)), false, 'nothing beside France');
      assertEqual(fairPool(world, [], fair, new Set(['JPN'])).some((u) => u.id === 'JPN' || DOT_OUTLINES.has(u.id)), false, 'not the round before, not a dot');
    },
  },
  {
    name: 'Fair rounds: the dot outlines are the World outlines drawn with under 2% of the picture inked',
    run: () => {
      // As drawn: the outline's path in the 280 × 220 picture, 18 of padding (OutlinePreview), its polygons' areas summed.
      const outlines = JSON.parse(fs.readFileSync('public/data/outlines.json', 'utf8')) as Record<string, OutlineFile>;
      const ink = (file: OutlineFile): number => {
        const geometry = decodeOutline(file).geometry;
        const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates).length;
        const rings = geometryToFittedPath(geometry, 280, 220, 18).split('Z').map((ring) => ring.replace(/[ML]/g, ' ').trim().split(/\s+/).map(Number)).filter((ring) => ring.length >= 6);
        const areas = rings
          .map((ring) => {
            let twice = 0;
            for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) twice += (ring[j] + ring[i]) * (ring[j + 1] - ring[i + 1]);
            return Math.abs(twice / 2);
          })
          .sort((a, b) => b - a);
        return (100 * areas.slice(0, polygons).reduce((sum, area) => sum + area, 0)) / (280 * 220);
      };
      const dots = Object.values(outlines).filter((file) => ink(file) < 2).map((file) => file.id).sort();
      assertEqual(dots.join(), [...DOT_OUTLINES].sort().join(), 'DOT_OUTLINES (engine/silhouette.ts) matches the outlines');
    },
  },
  // --- Rotated (WM, 24 Dec 2026) ----------------------------------------------------------------------------
  {
    name: 'Rotated: each outline is turned by an amount of its own, the same again in the same round, and never nearly upright',
    run: () => {
      const runs = Array.from({ length: 40 }, (_, i) => `mjk2x9p${i}-a1b2c3`);
      const turns = runs.flatMap((run) => realWorld.units.map((unit) => outlineTurn(run, unit.id)));
      assert(turns.every((turn) => Number.isInteger(turn) && Math.abs(turn) >= LEAST_TURN && Math.abs(turn) <= 180), 'whole degrees, at least 45 either way');
      assertEqual(outlineTurn(runs[0], 'FRA'), outlineTurn(runs[0], 'FRA'), 'the same round and place: the same turn');
      assert(new Set(runs.map((run) => outlineTurn(run, 'FRA'))).size > 30, 'another round: another turn');
      assert(new Set(realWorld.units.map((unit) => outlineTurn(runs[0], unit.id))).size > 100, 'another place: another turn');
      // Every way about as often as any other: nine parts of 30 degrees or so, from 45 round to 315.
      const parts = new Array<number>(9).fill(0);
      for (const turn of turns) parts[Math.min(8, Math.floor(((turn + 360) % 360 - LEAST_TURN) / (271 / 9)))] += 1;
      for (const count of parts) assert(Math.abs(count / turns.length - 1 / 9) < 0.02, `an even spread: ${parts.join(', ')}`);
    },
  },
  {
    name: 'Rotated: every outline fills the picture as it lies, in the middle of it, with every neighbour in view; upright ones are drawn as before',
    run: () => {
      const [W, H, PAD, FLOOR] = [280, 220, 18, 0.45]; // as in OutlinePreview
      type XY = [number, number];
      const points = (d: string): XY[] => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]]);
      /** What the stylesheet does to each path: scale(size · zoom) translate(x, y) rotate(turn), about the frame's middle. */
      const shown = (all: XY[], turn: number, fit: { size: number; x: number; y: number }, zoom: number): XY[] => {
        const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
        const scale = fit.size * zoom;
        return all.map(([px, py]) => {
          const [x, y] = [px - W / 2, py - H / 2];
          return [W / 2 + scale * (x * cos - y * sin + fit.x), H / 2 + scale * (x * sin + y * cos + fit.y)];
        });
      };
      const boxOf = (all: XY[]) => {
        const [xs, ys] = [all.map(([x]) => x), all.map(([, y]) => y)];
        const least = (values: number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
        const most = (values: number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity);
        return { left: least(xs), right: most(xs), top: least(ys), bottom: most(ys) };
      };
      const outlines = JSON.parse(fs.readFileSync('public/data/outlines.json', 'utf8')) as Record<string, OutlineFile>;
      const world = Object.fromEntries(Object.values(outlines).map((file) => [file.id, decodeOutline(file)]));
      const china = Object.fromEntries(realChina.units.map((unit) => [unit.id, unit]));
      const places: Array<{ id: string; geometry: RegionGeometry; around: RegionGeometry[] }> = [
        ...Object.entries(world).map(([id, place]) => ({ id, geometry: place.geometry, around: place.near.slice(0, MAX_GUESSES - 1).map((near) => world[near].beside) })),
        ...realChina.units.map((unit) => ({
          id: unit.id,
          geometry: unit.outlineGeometry ?? unit.geometry,
          around: landNeighbours(unit, factsFile('china').units.find((u) => u.id === unit.id)!.neighbours, realChina.units)
            .slice(0, MAX_GUESSES - 1)
            .map((near) => china[near.unit.id].outlineGeometry ?? china[near.unit.id].geometry),
        })),
      ];
      for (const { id, geometry, around } of places) {
        const turn = outlineTurn('fit', id);
        const fit = turnedFit(geometry, turn, W, H, PAD);
        const alone = boxOf(shown(points(geometryToFittedPath(geometry, W, H, PAD)), turn, fit, 1));
        const sides = [alone.left - PAD, W - PAD - alone.right, alone.top - PAD, H - PAD - alone.bottom];
        assert(sides.every((gap) => gap > -0.1), `${id} turned ${turn}°: inside the picture (${sides.map((gap) => gap.toFixed(1)).join(', ')})`);
        assert(Math.min(sides[0] + sides[1], sides[2] + sides[3]) < 0.2, `${id} turned ${turn}°: fills it one way`);
        assert(Math.abs(sides[0] - sides[1]) < 0.2 && Math.abs(sides[2] - sides[3]) < 0.2, `${id} turned ${turn}°: in the middle`);
        if (!around.length) continue;
        const scene = fittedScene(geometry, around, W, H, PAD, undefined, { floor: FLOOR, turn });
        assert(scene.zoom! > 0 && scene.zoom! <= 1.0001, `${id}: the picture only ever pulls back (${scene.zoom})`);
        scene.others.forEach((other, i) => {
          assert(shown(points(other), turn, fit, scene.zoom!).some(([x, y]) => x >= 0 && x <= W && y >= 0 && y <= H), `${id} turned ${turn}°: neighbour ${i + 1} is in view`);
        });
        // The paths themselves are those of the upright picture: only the transform turns them.
        const upright = fittedScene(geometry, around, W, H, PAD, undefined, { floor: FLOOR });
        assertEqual([scene.target, ...scene.others].join(), [upright.target, ...upright.others].join(), `${id}: the same paths, turned or not`);
      }
      const none = turnedFit(world.ITA.geometry, 0, W, H, PAD);
      assertEqual([none.size, none.x, none.y].map((value) => value.toFixed(6)).join(), '1.000000,0.000000,0.000000', 'no turn: nothing moves');
      const [plain, zero] = [undefined, 0].map((turn) => JSON.stringify(fittedScene(world.BOL.geometry, world.BOL.near.map((id) => world[id].beside), W, H, PAD, undefined, { floor: FLOOR, turn })));
      assertEqual(plain, zero, 'a turn of nothing is no turn');
    },
  },
];
