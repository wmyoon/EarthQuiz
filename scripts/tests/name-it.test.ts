// Quick Pick (src/engine/choice.ts, src/lib/spotFrame.ts): fair options, map scenes, XP ledger, frames.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import type { QuestionResult } from '../../src/types.ts';
import { reviewCard } from '../../src/engine/srs.ts';
import { pinpointPool } from '../../src/engine/pinpoint.ts';
import { applyRoundToPassport, stampedIds } from '../../src/engine/passport.ts';
import { parseHash, routeHash } from '../../src/app/router.ts';
import { aboveFoot, FAR_WORTH, landShare, MAX_HALF_SPAN, MIN_LAND_SHARE, smallestSpot, spotHalfSpan, WIDEST_SPOT } from '../../src/lib/spotFrame.ts';
import { buildChoiceRound, CHOICE_LEVEL_LABEL, CHOICE_LEVELS, CHOICE_POINTS, CHOICE_SIZE, choiceLevelLine, choicePoints, choicePool, choiceTier, isTimed, settleSpotLedger, SpotLedger, timedPoints } from '../../src/engine/choice.ts';
import { haversineDistanceKm, localScene, outlineSpan } from '../../src/lib/geo.ts';
import { shortEnglishName } from '../../src/lib/strings.ts';
import { TestCase, assertEqual, assert, realWorld, realChina } from './harness.ts';

export const nameItTests: TestCase[] = [
  {
    name: 'Quick Pick (3g): fair fours (every knowledge-free rule at 25 ±2%), no repeats, uniform position; recognition never stamps',
    run: () => {
      // World at both its levels: Well-known has fewer countries to a four, and Oceania's go with Asia's.
      for (const [reg, level] of [[realWorld, 'medium'], [realWorld, 'easy'], [realChina, 'medium']] as const) {
        const at = `${reg.scope}${reg.scope === 'world' ? ` ${level}` : ''}`;
        const byId = new Map(reg.units.map((u) => [u.id, u]));
        const hits: Record<string, number> = {};
        let n = 0;
        const hit = (key: string, ok: boolean) => {
          hits[key] = (hits[key] ?? 0) + (ok ? 1 : 0);
        };
        for (let r = 0; r < 500; r += 1) {
          const round = buildChoiceRound(reg.scope, reg.units, 1 + r * 7919, 'all', level);
          assertEqual(round.length, CHOICE_SIZE[reg.scope], `${at}: full round`);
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
          assert(Math.abs(rate - 0.25) < 0.02, `${at} ${key}: ${(rate * 100).toFixed(1)}% over ${n}`);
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
    name: 'Quick Pick’s three difficulties: Easy has no clock, Normal asks the same countries against it, Hard asks more (WM, 28 Dec 2026); every country the window counts can come up',
    run: () => {
      // By their codes: the two there were before keep theirs, which name the tier each draws its countries from.
      assertEqual(CHOICE_LEVELS.join(), 'untimed,easy,medium', 'the codes, in their order');
      assertEqual(CHOICE_LEVELS.map((level) => CHOICE_LEVEL_LABEL[level]).join(), 'Easy,Normal,Hard', 'their names');
      assertEqual(CHOICE_LEVELS.map(isTimed).join(), 'false,true,true', 'only Easy has no clock');
      assert(isTimed(undefined), 'a round with no difficulty (China, one region) is against the clock');
      assertEqual(
        CHOICE_LEVELS.map((level) => choiceLevelLine(level, choicePool('world', realWorld.units, level).length)).join(' | '),
        '125 countries. Untimed. | 125 countries. 10 seconds each. | 175 countries. 10 seconds each.',
        'what each asks, as WM wrote it',
      );
      // With no clock a right name is worth all its marks however long it took; against it, by the time left.
      assertEqual(choicePoints('untimed', 45_000), CHOICE_POINTS, 'Easy: 10 after three quarters of a minute');
      assertEqual(choicePoints('untimed', 0), CHOICE_POINTS, 'Easy: 10 at once');
      assertEqual(choicePoints('easy', 4_500), timedPoints(4_500), 'Normal: by the clock');
      assertEqual(choicePoints('medium', 4_500), timedPoints(4_500), 'Hard: by the clock');
      assertEqual(choicePoints(undefined, 4_500), timedPoints(4_500), 'China, or one region: by the clock');
      for (const level of CHOICE_LEVELS) {
        const pool = choicePool('world', realWorld.units, level);
        assertEqual(pool.map((u) => u.id).join(), pinpointPool('world', realWorld.units, choiceTier(level), 'all').map((u) => u.id).join(), `${level}: the same countries`);
        const asked = new Set<string>();
        const offered = new Set<string>();
        for (let r = 0; r < 1500; r += 1) {
          for (const q of buildChoiceRound('world', realWorld.units, 5 + r * 7919, 'all', level)) {
            asked.add(q.unitId);
            q.options.forEach((id) => offered.add(id));
          }
        }
        // Oceania has only three well-known countries, too few for a four of its own; Mauritius is in no region.
        assertEqual(pool.filter((u) => !asked.has(u.id)).map((u) => u.name).join(), '', `${level}: never asked`);
        assertEqual([...offered].filter((id) => !pool.some((u) => u.id === id)).join(), '', `${level}: offered, but not one of its countries`);
      }
    },
  },
  {
    name: 'Quick Pick map (Gate 3 R1-1): no scene is drawn inside out; land points are land under the nonzero fill rule',
    run: () => {
      const rings = (d: string): Array<Array<[number, number]>> =>
        d
          .split('Z')
          .filter((part) => part.trim())
          .map((part) => {
            const numbers = (part.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
            const points: Array<[number, number]> = [];
            for (let i = 0; i + 1 < numbers.length; i += 2) points.push([numbers[i], numbers[i + 1]]);
            return points;
          });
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
    name: 'Quick Pick XP ledger (Gate 3 R2-3): guessing earns almost nothing, even in 3-question rounds; knowing pays',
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
      // 10 seconds a question (WM, 8 Dec 2026; was 20). A right pick is 10 marks in the first second, a mark less for
      // each second after it, and never under 1 (WM, 22 Dec 2026).
      assertEqual(timedPoints(0), 5000, 'at once');
      assertEqual(timedPoints(1000), 5000, 'full marks within a second');
      assertEqual(timedPoints(1001), 4500, 'the second second: a 9');
      assertEqual(timedPoints(1234), 4500, '1.2 s');
      assertEqual(timedPoints(2000), 4500, 'to the end of it');
      assertEqual(timedPoints(3500), 3500, '3.5 s: a 7');
      assertEqual(timedPoints(5000), 3000, '5 s: a 6');
      assertEqual(timedPoints(9001), 500, 'the tenth second: a 1');
      assertEqual(timedPoints(10_000), 500, 'at the bell');
      assertEqual(timedPoints(30_000), 500, 'a right pick never scores under 1 mark');
      for (let ms = 0; ms <= 12_000; ms += 37) assertEqual(timedPoints(ms) % 500, 0, `a whole mark at ${ms} ms`);
      assertEqual(settleSpotLedger({ balance: 0, best: 0 }, 7, 3).xp, 22, '7 of 10');
      // After a long mash the balance is at most LEDGER_DEPTH under its best: good play earns again.
      assert(ledger.best - ledger.balance <= 50, 'deficit is capped');
      const after = settleSpotLedger({ balance: ledger.best - 50, best: ledger.best }, 10, 0);
      assertEqual(after.xp, 0, 'a good round pays back the deficit first');
    },
  },
  {
    name: 'Quick Pick frames: every World place shows enough other land to place it (Bermuda, the Pacific)',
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
    name: 'Quick Pick’s place stands in the middle of the part of the map in view, at the same size as on a map of just that part (WM, 23 Dec 2026)',
    run: () => {
      const chad = realWorld.units.find((u) => u.id === 'TCD')!;
      const [w, h] = [800, 1140];
      for (const foot of [0, 300, h / 2]) {
        const frame = aboveFoot(w, h, foot, 0.4);
        const drawn = localScene(chad.labelPoint, frame.halfSpan, [chad.geometry], w, frame.height);
        const [x, y] = drawn.toScreen(chad.labelPoint);
        assert(Math.abs(x - w / 2) < 0.01 && Math.abs(y + frame.shift - (h - foot) / 2) < 0.01, `in the middle, ${foot} covered: ${x}, ${y + frame.shift}`);
        // A degree further north is as far from it as on a map no taller than the part in view.
        const north = { lng: chad.labelPoint.lng, lat: chad.labelPoint.lat + 1 };
        const alone = localScene(chad.labelPoint, 0.4, [chad.geometry], w, h - foot);
        const step = (scene: typeof drawn) => scene.toScreen(chad.labelPoint)[1] - scene.toScreen(north)[1];
        assert(Math.abs(step(drawn) - step(alone)) < 0.01, `the same size, ${foot} covered`);
        // The map is drawn to its foot, behind the window too.
        assertEqual(frame.height + frame.shift, h, 'to the foot');
      }
    },
  },
  {
    name: 'Quick Pick’s map from further off: up to three times as much of the world each way, never past the edge of the half of the world a map can show; the place stays where it is and the land beyond the frame it opens on comes into view; a map that would hardly change has no button (WM, 26 Dec 2026)',
    run: () => {
      // How small the place is then: a third, unless the map's edge (√2 from its centre) would come into view first.
      assertEqual(smallestSpot(223, 1333), 1 / WIDEST_SPOT, 'a small country: a third');
      assert(Math.abs(smallestSpot(223, 400) - 223 / (Math.SQRT2 * 400)) < 1e-12, 'a large one: until the edge reaches the corner of the part in view');
      assertEqual(smallestSpot(223, 150), 1, 'a map that opens as wide as a map can be: no further');

      // The frame the game draws on a phone, with a window over its foot (SpotMap.tsx).
      const [w, h, foot] = [320, 460, 150];
      const room = h - foot;
      const context = (realWorld.contextLand ?? []).map((c) => c.geometry);
      const framed = (id: string) => {
        const unit = realWorld.units.find((u) => u.id === id)!;
        const others = realWorld.units.filter((u) => u.id !== id);
        const halfSpan = spotHalfSpan(unit.labelPoint, Math.min(0.9, Math.max(0.12, outlineSpan(unit.outlineGeometry ?? unit.geometry) * 1.5)), w / room, [...context, ...others.map((u) => u.geometry)]);
        const frame = aboveFoot(w, h, foot, halfSpan);
        return { unit, others, frame, size: smallestSpot(Math.hypot(w / 2, room / 2), Math.min(w, frame.height) / (2 * frame.halfSpan)) };
      };
      const { unit: belgium, others, frame, size } = framed('BEL');
      assertEqual(size, 1 / WIDEST_SPOT, 'Belgium from further off is a third of the size');
      assert(size <= FAR_WORTH, 'so its map has the button');
      // Russia's map opens nearly as wide as a map can be; a remote island's (Tonga's) as wide.
      assert(framed('RUS').size > FAR_WORTH, `Russia’s map has no button: ${framed('RUS').size.toFixed(2)}`);
      assertEqual(framed('TON').size, 1, 'nor Tonga’s');

      const shapes = [belgium.geometry, ...others.map((u) => u.geometry)];
      const draw = (halfSpan: number) => {
        const scene = localScene(belgium.labelPoint, halfSpan, shapes, w, frame.height);
        const at = (point: { lng: number; lat: number }): [number, number] => [scene.toScreen(point)[0], scene.toScreen(point)[1] + frame.shift];
        const path = (id: string): string => scene.paths[1 + others.findIndex((u) => u.id === id)];
        return { at, path };
      };
      const [opens, far] = [draw(frame.halfSpan), draw(frame.halfSpan / size)];
      // The place is where it was, in the middle of the part in view, and a degree is a third as long.
      const north = { lng: belgium.labelPoint.lng, lat: belgium.labelPoint.lat + 1 };
      for (const scene of [opens, far]) {
        const [x, y] = scene.at(belgium.labelPoint);
        assert(Math.abs(x - w / 2) < 0.01 && Math.abs(y - room / 2) < 0.01, `Belgium in the middle of the part in view: ${x}, ${y}`);
      }
      assert(Math.abs((room / 2 - far.at(north)[1]) / (room / 2 - opens.at(north)[1]) - size) < 0.001, 'a third of the scale');
      // France is in both; Iceland, Greece and Morocco are beyond the frame the map opens on, and in view from further off.
      assert(opens.path('FRA') !== '' && far.path('FRA') !== '', 'France is drawn either way');
      for (const id of ['ISL', 'GRC', 'MAR']) {
        assertEqual(opens.path(id), '', `${id} is beyond the frame the map opens on`);
        assert(far.path(id) !== '', `${id} is drawn from further off`);
        const [x, y] = far.at(realWorld.units.find((u) => u.id === id)!.labelPoint);
        assert(x > 0 && x < w && y > 0 && y < h, `${id} is in view: ${x.toFixed(0)}, ${y.toFixed(0)}`);
      }

    },
  },
];
