// Answer checking (src/engine/questions.ts, src/lib/strings.ts): names, capitals, numbers, pins and clicks on real data.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { sampleChinaRegistry } from '../../src/data/sample-china-registry.ts';
import { sampleWorldRegistry } from '../../src/data/sample-world-registry.ts';
import { answerDetail, evaluateChineseNameChoiceQuestion, evaluateLocationQuestion, evaluateOutlineTextQuestion, evaluateTextQuestion, clickedPlace, resolveClick, skippedResult, unitAtPoint, unitNearPoint } from '../../src/engine/questions.ts';
import { markOf } from '../../src/engine/scoring.ts';
import { markersFor } from '../../src/lib/smallPlaces.ts';
import { sprintPool } from '../../src/engine/sprint.ts';
import { haversineDistanceKm, distanceToGeometryKm, isPointInsideGeometry } from '../../src/lib/geo.ts';
import { parseHumanNumber, shortChineseName, shortEnglishName } from '../../src/lib/strings.ts';
import { TestCase, assertEqual, assert, usa, palau, guangdong, realWorld, realChina } from './harness.ts';

export const questionsTests: TestCase[] = [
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
    name: 'A skipped question, of any kind: no points, hint or not, nothing said, and the right answer as after a wrong one',
    run: () => {
      const elsewhere = sampleChinaRegistry.units.find((unit) => unit.id !== guangdong.id)!;
      for (const hint of [false, true]) {
        const wrong = [
          [usa, evaluateOutlineTextQuestion(usa, 'Atlantis', hint)],
          [usa, evaluateLocationQuestion(usa, { lat: -80, lng: 100 }, hint)],
          [usa, evaluateTextQuestion('capital', usa, 'Atlantis', hint)],
          [usa, evaluateTextQuestion('population', usa, '1', hint)],
          [usa, evaluateTextQuestion('area', usa, '1', hint)],
          [guangdong, evaluateChineseNameChoiceQuestion(guangdong, elsewhere, hint)],
        ] as const;
        assertEqual(new Set(wrong.map(([, result]) => result!.dimension)).size, 6, 'all six kinds');
        for (const [unit, result] of wrong) {
          const skipped = skippedResult(result!.dimension, unit, hint);
          const what = `${skipped.dimension}${hint ? ', hint used' : ''}`;
          assertEqual(`${skipped.rawScore} ${skipped.finalScore} ${skipped.isCorrect}`, '0 0 false', `${what}: no points`);
          assertEqual(skipped.hintUsed, hint, `${what}: the hint is kept`);
          assertEqual(skipped.guessLabel, '', `${what}: nothing said`);
          assertEqual(skipped.answerLabel, result!.answerLabel, `${what}: the right answer`);
        }
      }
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
    name: 'Capitals that moved, or have a second name: the current one is shown, and both are right',
    run: () => {
      // [place, the capital shown, another right answer]: checked against Wikidata's list, 15 Dec 2026.
      const capitals: Array<[string, string, string]> = [
        ['BDI', 'Gitega', 'Bujumbura'],
        ['GNQ', 'Ciudad de la Paz', 'Malabo'],
        ['ALB', 'Tirana', 'Tirane'],
        ['KIR', 'Tarawa', 'South Tarawa'],
        ['TCA', 'Grand Turk', 'Cockburn Town'],
      ];
      for (const [id, shown, other] of capitals) {
        const unit = realWorld.units.find((u) => u.id === id)!;
        assertEqual(unit.capitalPrimary, shown, `${unit.name}: the capital shown`);
        for (const answer of [shown, other]) {
          const r = evaluateTextQuestion('capital', unit, answer, false, realWorld.units);
          assert(r !== null && r.isCorrect && r.rawScore === 5000, `${unit.name}: "${answer}" should be right, not ${r?.rawScore}`);
        }
      }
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
    name: 'Real data: a pin at Nakhon Ratchasima on Laos is ~296 km out, scores an 8 (4,013), and is not "known"',
    run: () => {
      const laos = realWorld.units.find((u) => u.id === 'LAO')!;
      const r = evaluateLocationQuestion(laos, { lat: 14.97, lng: 102.1 }, false, { scope: 'world', units: realWorld.units });
      assert(r !== null, 'result');
      assertEqual(r.rawScore, 4013, 'score');
      assertEqual(markOf(r.rawScore), 8, 'within 300 km: an 8');
      assert(!r.isCorrect, 'not knew-it');
      assert(r.guessLabel.startsWith('Thailand'), r.guessLabel);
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
    // For the beta's totals (src/beta/answers.ts): counted for each place, under no player.
    name: 'Totals: a wrong answer names the other place it was about, and an estimate says too high or too low; nothing else',
    run: () => {
      const units = realWorld.units;
      const [fra, esp] = ['FRA', 'ESP'].map((id) => units.find((u) => u.id === id)!);
      type Given = Parameters<typeof answerDetail>[2];
      const nothing: Given = { text: '', point: null, pickedId: null };
      const detail = (dimension: Parameters<typeof answerDetail>[0], given: Partial<Given>, unit = fra, among = units) => answerDetail(dimension, unit, { ...nothing, ...given }, among);
      // A pin: the place it landed in, if that's another one. On the place itself, or in the sea, nothing.
      assertEqual(JSON.stringify(detail('location', { point: esp.labelPoint })), '{"picked":"ESP"}', 'a pin in Spain for France');
      assertEqual(JSON.stringify(detail('location', { point: fra.labelPoint })), '{}', 'a pin in France');
      assertEqual(JSON.stringify(detail('location', { point: { lat: 45, lng: -30 } })), '{}', 'a pin in the Atlantic');
      assertEqual(JSON.stringify(detail('location', {})), '{}', 'no pin');
      // A capital or an outline, typed or picked: the place that name belongs to. A name that is no place's, nothing.
      assertEqual(JSON.stringify(detail('capital', { text: ' madrid ' })), '{"picked":"ESP"}', 'Spain’s capital for France’s');
      assertEqual(JSON.stringify(detail('capital', { text: 'Paris' })), '{}', 'the right capital');
      assertEqual(JSON.stringify(detail('capital', { text: 'Atlantis' })), '{}', 'no capital of the quiz');
      assertEqual(JSON.stringify(detail('outline', { text: 'Spain' })), '{"picked":"ESP"}', 'an outline named as Spain');
      assertEqual(JSON.stringify(detail('outline', { text: 'Spain', pickedId: 'ESP' })), '{"picked":"ESP"}', 'or picked from the list');
      assertEqual(JSON.stringify(detail('outline', { text: 'France', pickedId: 'FRA' })), '{}', 'the right outline');
      const [beijing, shanghai] = ['CN-BJ', 'CN-SH'].map((id) => realChina.units.find((u) => u.id === id)!);
      assertEqual(JSON.stringify(detail('chineseName', { pickedId: shanghai.id }, beijing, realChina.units)), '{"picked":"CN-SH"}', 'Shanghai’s characters for Beijing');
      assertEqual(JSON.stringify(detail('chineseName', { pickedId: beijing.id }, beijing, realChina.units)), '{}', 'the right characters');
      // An estimate: only which way it was out. Never the figure.
      assertEqual(JSON.stringify(detail('population', { text: '500 million' })), '{"way":"over"}', 'too high');
      assertEqual(JSON.stringify(detail('population', { text: '5 million' })), '{"way":"under"}', 'too low');
      assertEqual(JSON.stringify(detail('area', { text: String(fra.areaKm2.value) })), '{}', 'exactly right');
      assertEqual(JSON.stringify(detail('area', { text: 'lots' })), '{}', 'not a number');
      assertEqual(JSON.stringify(detail('population', { text: 'Spain', pickedId: 'ESP', point: esp.labelPoint })), '{}', 'and never a place');
    },
  },
];
