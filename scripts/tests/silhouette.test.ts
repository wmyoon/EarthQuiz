// Silhouette (src/engine/silhouette.ts): directions, distances, neighbour clues.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { bearingDeg, evaluateSilhouetteGuess, findPlace, guessedNeighbours, landNeighbours, MAX_GUESSES, silhouetteScore } from '../../src/engine/silhouette.ts';
import { fittedScene, haversineDistanceKm } from '../../src/lib/geo.ts';
import { TestCase, assertEqual, assert, readData, realWorld, realChina, factsFile } from './harness.ts';

export const silhouetteTests: TestCase[] = [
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
];
