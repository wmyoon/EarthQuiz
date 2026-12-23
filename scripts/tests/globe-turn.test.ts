// Home's globe turned by hand (src/engine/globeTurn.ts): the place in front and its give, the next place, the short
// way round, the push and its run-on; the note that opens a result on one answer (src/app/openAnswer.ts); and how a
// place in front is named (src/screens/frontPlaces.ts). Run by scripts/run-tests.ts.
import fs from 'node:fs';
import { openAnswerNext, takeOpenAnswer } from '../../src/app/openAnswer.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import {
  degreesPerPx,
  firstPush,
  FRONT_DEG,
  FRONT_GIVE_DEG,
  FRONT_GROW,
  inFront,
  nearestWithin,
  nextPlace,
  OPENING_MS,
  PUSH_STALE_MS,
  PUSH_WINDOW_MS,
  pushSpeed,
  REST_MS,
  RUN_ON_LEAST,
  RUN_ON_MAX,
  RUN_ON_MS,
  RUN_ON_STOP,
  runOn,
  shortWay,
  TAP_REACH_PX,
  TAP_SLOP_PX,
  tapMeans,
  TURN_MS_LEAST,
  TURN_MS_MOST,
  turnMs,
  wrapLng,
} from '../../src/engine/globeTurn.ts';
import { dimensionLabel } from '../../src/engine/questions.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { shortEnglishName } from '../../src/lib/strings.ts';
import { marksFor } from '../../src/screens/frontPlaces.ts';
import { TestCase, assert, assertEqual, readData } from './harness.ts';

const near = (actual: number, expected: number, within: number, message: string): void => {
  assert(Math.abs(actual - expected) <= within, `${message} (expected: ${expected} ± ${within}, actual: ${actual})`);
};

export const globeTurnTests: TestCase[] = [
  {
    name: 'Home’s globe by hand: the settings are the ones WM is given to tune (23 Dec 2026)',
    run: () => {
      assertEqual(FRONT_DEG, 15, 'in front: within 15° of longitude of the middle');
      assertEqual(FRONT_GIVE_DEG, 3, 'its give');
      assertEqual(FRONT_GROW, 1.35, 'the mark in front is a third larger');
      assertEqual(OPENING_MS, 4000, 'the line says what the marks are for four seconds first');
      assertEqual(TAP_SLOP_PX, 8, 'a press that moves under 8 px is a tap, as before');
      assertEqual(TAP_REACH_PX, 22, 'a tap’s reach');
      assertEqual(PUSH_WINDOW_MS, 100, 'the push is read over the finger’s last tenth of a second');
      assertEqual(PUSH_STALE_MS, 60, 'a finger that had stopped has not pushed');
      assertEqual(RUN_ON_MS, 650, 'the run-on');
      assertEqual(RUN_ON_MAX, 400, 'the fastest push');
      assertEqual(RUN_ON_LEAST, 10, 'the least push');
      assertEqual(RUN_ON_STOP, 2, 'where a run-on stops');
      assertEqual(REST_MS, 2000, 'two seconds at rest before it turns by itself again (WM, 23 Dec 2026)');
      assertEqual(TURN_MS_LEAST, 350, 'the shortest turn to a place');
      assertEqual(TURN_MS_MOST, 900, 'the longest');
    },
  },
  {
    name: 'Home’s globe by hand: the short way round, east or west, across the date line too',
    run: () => {
      assertEqual(wrapLng(190), -170, '190° east is 170° west');
      assertEqual(wrapLng(-180), -180, '180° west stays');
      assertEqual(wrapLng(180), -180, '180° east is the same meridian');
      assertEqual(wrapLng(-540), -180, 'a turn and a half the other way');
      assertEqual(wrapLng(725), 5, 'two turns and five degrees');
      assertEqual(shortWay(10, 40), 30, 'east');
      assertEqual(shortWay(40, 10), -30, 'west');
      assertEqual(shortWay(170, -170), 20, 'east across the date line, not 340° west');
      assertEqual(shortWay(-170, 170), -20, 'and west across it');
      assertEqual(Math.abs(shortWay(0, 180)), 180, 'the far side: half a turn either way');
      for (let from = -180; from < 180; from += 37) {
        for (let to = -180; to < 180; to += 41) {
          const by = shortWay(from, to);
          assert(by >= -180 && by < 180, `${from} to ${to}: never more than half a turn (${by})`);
          near(wrapLng(from + by), wrapLng(to), 1e-9, `${from} to ${to}: it arrives`);
        }
      }
      // A turn takes longer the further it goes, between the two settings.
      assertEqual(turnMs(0), TURN_MS_LEAST, 'no way to go');
      assertEqual(turnMs(180), TURN_MS_MOST, 'the far side');
      assertEqual(turnMs(-180), TURN_MS_MOST, 'either way');
      assertEqual(turnMs(90), Math.round((TURN_MS_LEAST + TURN_MS_MOST) / 2), 'a quarter turn, half way between');
      assertEqual(turnMs(400), TURN_MS_MOST, 'never longer');
    },
  },
  {
    name: 'Home’s globe by hand: the place in front is the one nearest the middle within the angle, and the give keeps the line from flickering between two',
    run: () => {
      assertEqual(inFront([], null), null, 'no places');
      assertEqual(inFront([40, -60, 100, 170, -120], null), null, 'none within the angle');
      assertEqual(inFront([40, -FRONT_DEG, 100, 170, -120], null), 1, 'one just inside it, to the west');
      assertEqual(inFront([40, FRONT_DEG + 0.1, 100, 170, -120], null), null, 'and just outside it');
      assertEqual(inFront([8, -5, 100, 170, -120], null), 1, 'the nearer of two');
      // The give: the place in front stays there a little past the angle...
      assertEqual(inFront([40, FRONT_DEG + FRONT_GIVE_DEG, 100, 170, -120], 1), 1, 'held to the angle and the give');
      assertEqual(inFront([40, FRONT_DEG + FRONT_GIVE_DEG + 0.1, 100, 170, -120], 1), null, 'and no further');
      // ...and until another is nearer by more than the give.
      assertEqual(inFront([4, -6, 100, 170, -120], 1), 1, 'another two degrees nearer: it stays');
      assertEqual(inFront([4, -(4 + FRONT_GIVE_DEG), 100, 170, -120], 1), 1, 'nearer by the give exactly: it stays');
      assertEqual(inFront([4, -(4.1 + FRONT_GIVE_DEG), 100, 170, -120], 1), 0, 'nearer by more: the other one');
      // A globe turning steadily past two places a few degrees apart names each once, with no going back and forth.
      const places = [20, 26];
      let was: number | null = null;
      const said: Array<number | null> = [];
      for (let lng = 60; lng >= -20; lng -= 0.25) {
        const now = inFront(places.map((place) => shortWay(lng, place)), was);
        if (now !== was) said.push(now);
        was = now;
      }
      assertEqual(JSON.stringify(said), JSON.stringify([1, 0, null]), 'the eastern one, then the western one, then none');
      // A place a tap is turning the globe to has the front from the tap, whatever else is nearer meanwhile: the line
      // names where the globe is going, and no place it passes on the way.
      assertEqual(inFront([0.5, 0, 100, 170, -120], 1, 0), 0, 'the one aimed at, over the one that was in front');
      assertEqual(inFront([FRONT_DEG + 1, 0, 100, 170, -120], 1, 0), 0, 'and before it is within the angle');
      assertEqual(inFront([170, 0, 100, 5, -120], 1, 0), 0, 'from the far side of the globe too');
      // The turn over, it is the place that was in front, and keeps the front over a neighbour by the give.
      assertEqual(inFront([0, -2.2, 100, 170, -120], 0), 0, 'arrived: it stays in front of a neighbour two degrees off');
      assertEqual(inFront([0, 2], null, 7), 0, 'an aim that is no place is no aim');
      assertEqual(inFront([0, 2], 7), 0, 'nor is such a place in front');
    },
  },
  {
    name: 'Home’s globe by hand: a tap on the mark in front opens that answer, on another mark turns to it, and anywhere else turns to the next of the five in the order asked',
    run: () => {
      assertEqual(nextPlace(null, 5), 0, 'from none: the first asked');
      assertEqual(nextPlace(0, 5), 1, 'the next');
      assertEqual(nextPlace(4, 5), 0, 'after the last, the first again');
      assertEqual(nextPlace(2, 0), null, 'no places');
      // Tapping away five times from nothing goes round all five, each once.
      const seen: number[] = [];
      let from: number | null = null;
      for (let i = 0; i < 5; i += 1) {
        const what = tapMeans(null, null, from, 5);
        assert(what !== null && 'turn' in what, 'a tap away turns');
        seen.push(what.turn);
        from = what.turn;
      }
      assertEqual(seen.join(' '), '0 1 2 3 4', 'every place, without a drag');
      assertEqual(JSON.stringify(tapMeans(2, 2, 0, 5)), JSON.stringify({ open: 2 }), 'on the mark in front');
      assertEqual(JSON.stringify(tapMeans(3, 2, 0, 5)), JSON.stringify({ turn: 3 }), 'on another mark');
      assertEqual(JSON.stringify(tapMeans(3, null, null, 5)), JSON.stringify({ turn: 3 }), 'on a mark with none in front');
      assertEqual(JSON.stringify(tapMeans(null, 2, 0, 5)), JSON.stringify({ turn: 3 }), 'away: the one after the place in front');
      assertEqual(JSON.stringify(tapMeans(null, null, 4, 5)), JSON.stringify({ turn: 0 }), 'away, none in front: the one after the last turned to');
      assertEqual(tapMeans(null, null, null, 0), null, 'no places: nothing');
      // The mark a tap is on: the nearest within reach, never one on the far side.
      const points = [{ x: 100, y: 100 }, { x: 130, y: 100 }, null, { x: 300, y: 300 }, null];
      assertEqual(nearestWithin(points, 104, 103), 0, 'beside the first');
      assertEqual(nearestWithin(points, 118, 100), 1, 'between two: the nearer');
      assertEqual(nearestWithin(points, 100, 100 + TAP_REACH_PX), 0, 'at the end of its reach');
      assertEqual(nearestWithin(points, 100, 100 + TAP_REACH_PX + 1), null, 'and beyond it');
      assertEqual(nearestWithin(points, 200, 200), null, 'open sea');
      assertEqual(nearestWithin([null, null], 0, 0), null, 'all on the far side');
      assertEqual(nearestWithin(points, 104, 103, 2), null, 'a shorter reach');
    },
  },
  {
    name: 'Home’s globe by hand: a push is the finger’s speed as it lifts; one that had stopped is none; the run-on slows by the clock and is the same length however many pictures are drawn',
    run: () => {
      // 300 px a second to the right, read every 10 ms.
      const steady = Array.from({ length: 12 }, (_, i) => ({ t: 1000 + i * 10, x: 50 + i * 3 }));
      near(pushSpeed(steady, 1112), 300, 1e-6, 'a steady hand');
      near(pushSpeed(steady.map(({ t, x }) => ({ t, x: -x })), 1112), -300, 1e-6, 'to the left');
      assertEqual(pushSpeed(steady, 1110 + PUSH_STALE_MS + 1), 0, 'a finger that stopped before it lifted');
      assertEqual(pushSpeed([{ t: 1000, x: 0 }], 1001), 0, 'one reading is no speed');
      assertEqual(pushSpeed([], 1000), 0, 'nor none');
      // Only the last tenth of a second counts: a quick start that slowed is a slow push.
      const slowed = [...Array.from({ length: 10 }, (_, i) => ({ t: i * 10, x: i * 20 })), ...Array.from({ length: 12 }, (_, i) => ({ t: 400 + i * 10, x: 200 + i }))];
      near(pushSpeed(slowed, 512), 100, 1e-6, 'the speed at the end, not at the start');
      assert(PUSH_WINDOW_MS >= 100, 'the stretch read is long enough to hold several readings');
      // Readings with the same time (a test's, sent all at once) are a real speed, not a division by nothing.
      assert(Number.isFinite(pushSpeed([{ t: 5, x: 0 }, { t: 5, x: 40 }], 5)) && pushSpeed([{ t: 5, x: 0 }, { t: 5, x: 40 }], 5) > 0, 'readings at one moment');

      assertEqual(firstPush(RUN_ON_LEAST - 0.1), 0, 'under the least: no push');
      assertEqual(firstPush(-(RUN_ON_LEAST - 0.1)), 0, 'either way');
      assertEqual(firstPush(120), 120, 'a push');
      assertEqual(firstPush(-120), -120, 'the other way');
      assertEqual(firstPush(5000), RUN_ON_MAX, 'never faster than the most');
      assertEqual(firstPush(-5000), -RUN_ON_MAX, 'either way');

      // The whole run is the first speed times the setting, to within what the last crawl would add.
      const whole = (speed: number, step: number): { turned: number; ms: number } => {
        let turned = 0;
        let ms = 0;
        let now = speed;
        while (now !== 0) {
          const ran = runOn(now, step);
          turned += ran.turned;
          now = ran.speed;
          ms += step;
          assert(ms < 60_000, 'it stops');
        }
        return { turned, ms };
      };
      const at60 = whole(200, 1000 / 60);
      const at12 = whole(200, 1000 / 12);
      const at240 = whole(200, 1000 / 240);
      near(at60.turned, 200 * (RUN_ON_MS / 1000), RUN_ON_STOP * (RUN_ON_MS / 1000) + 0.01, 'how far a push of 200° a second runs');
      near(at12.turned, at60.turned, 1.5, 'at 12 pictures a second as at 60');
      near(at240.turned, at60.turned, 1.5, 'and at 240');
      near(at12.ms, at60.ms, 100, 'in the same time');
      near(whole(-200, 1000 / 60).turned, -at60.turned, 1e-9, 'the other way, the same');
      // It only ever slows, and a stopped globe stays stopped.
      let speed = RUN_ON_MAX;
      for (let i = 0; i < 400 && speed; i += 1) {
        const next = runOn(speed, 16).speed;
        assert(Math.abs(next) < Math.abs(speed), 'slower each time');
        speed = next;
      }
      assertEqual(speed, 0, 'stopped');
      assertEqual(JSON.stringify(runOn(0, 16)), JSON.stringify({ turned: 0, speed: 0 }), 'and stays so');
      assertEqual(runOn(RUN_ON_STOP, 16).speed, 0, 'under the stopping speed: it stops');
      // The fastest push is spent in about three and a half seconds; the rest is counted from when it has stopped.
      const fastest = whole(RUN_ON_MAX, 16).ms;
      assert(fastest > 3000 && fastest < 3600, `the longest run-on lasts about three and a half seconds (${fastest} ms)`);
    },
  },
  {
    name: 'Home’s globe by hand: the land in the middle keeps under the finger, on the flat globe and the 3D one',
    run: () => {
      // On the equator a drag of the disc's radius is a radian.
      near(degreesPerPx(150, 0) * 150, 180 / Math.PI, 1e-9, 'a radius, a radian');
      // Seen from further north the middle of the picture is a smaller circle of latitude: more degrees to the px.
      near(degreesPerPx(150, 60), degreesPerPx(150, 0) * 2, 1e-9, 'twice as many at 60° north');
      assert(degreesPerPx(150, 22) > degreesPerPx(150, 0), 'more at 22° north than on the equator');
      near(degreesPerPx(300, 0), degreesPerPx(150, 0) / 2, 1e-12, 'a picture twice as large: half as many');
      assert(Number.isFinite(degreesPerPx(150, 90)), 'from over the pole it is still a number');
      // Both globes ask this one rule, each with its own px to a radian; and the hand's own file has no numbers of its own.
      const flat = fs.readFileSync('src/screens/HeroGlobe.tsx', 'utf8');
      const scene = fs.readFileSync('src/screens/heroGlobeScene.ts', 'utf8');
      assert(flat.includes('degreesPerPx(R * scale(), view.current.opens[1])'), 'the flat globe: its disc’s radius');
      assert(scene.includes('return degreesPerPx(pxPerRadian, toLatLng(this.camera.position).lat);'), 'the 3D globe: its camera’s');
      const hand = fs.readFileSync('src/screens/globeHand.ts', 'utf8');
      assert(hand.includes("import { pushSpeed, TAP_SLOP_PX } from '../engine/globeTurn';"), 'the hand reads its settings from the rules');
      // The 3D globe turns by the clock: nothing in it is counted in frames any more.
      assert(!/spinDelta|DAMPING/.test(scene), 'no damping by the frame');
      assert(scene.includes('const ran = runOn(this.speed, dt * 1000);'), 'the run-on is the rules’');
      // The box takes sideways drags only: up, down and a pinch are the page's.
      const css = fs.readFileSync('src/screens/home.css', 'utf8');
      assert(/\.front-stage \.hero-globe-box \{\n {2}touch-action: pan-y pinch-zoom;/.test(css), 'touch-action on Home’s globe');
      // It is still a picture to a screen reader, and the line under it is hidden with it.
      assert(flat.includes('<div className="hero-globe" aria-hidden="true" ref={stage}>'), 'the globe is hidden from screen readers');
      assert(!/tabIndex|role=/.test(flat), 'and takes no focus and has no role');
    },
  },
  {
    name: 'Home’s globe by hand: the place in front is named as its row on the result names it: the kind of question and the place, with the answer’s exact score for its disc',
    run: () => {
      const file = readData('world-facts.json') as FactsFile;
      const names = new Map(lightUnitsFromFacts(file).map((unit) => [unit.id, unit.name]));
      const five = ['HRV', 'CZE', 'RWA', 'MMR', 'SGP'];
      const scores = [5000, 4200, 3100, 1700, 0];
      const kinds = ['outline', 'capital', 'population', 'area', 'location'] as const;
      const marks = marksFor(file.units, five, scores, kinds, names);
      assert(marks !== null, 'five marks');
      assertEqual(marks.map((mark) => `${mark.kind} · ${mark.name}`).join('; '), 'Outline · Croatia; Capital · Czech Republic; Population · Rwanda; Area · Myanmar; Location · Singapore', 'kind and place');
      assertEqual(marks.map((mark) => mark.score).join(' '), scores.join(' '), 'each answer’s own score');
      // The same two functions the result's rows are written with (app/AnswerRows.tsx, roundRows).
      marks.forEach((mark, i) => {
        assertEqual(mark.kind, dimensionLabel(kinds[i]), `${five[i]}: the kind`);
        assertEqual(mark.name, shortEnglishName(names.get(five[i])!), `${five[i]}: the name`);
      });
      const rows = fs.readFileSync('src/app/AnswerRows.tsx', 'utf8');
      assert(rows.includes('lead: dimensionLabel(item.dimension),') && rows.includes("const place = unit ? shortEnglishName(unit.name) : 'Unknown';"), 'the row’s own words are made the same way');
      // A Daily kept without its kinds (an old one): the place alone. One without names: no name, and Home then names nothing.
      assertEqual(marksFor(file.units, five, scores, [], names)?.map((mark) => mark.kind).join(), ',,,,', 'no kinds kept');
      assertEqual(marksFor(file.units, five, scores, kinds.slice(0, 4), names)?.[0].kind, null, 'too few kinds: none');
      assertEqual(marksFor(file.units, five, scores)?.map((mark) => mark.name).join(''), '', 'no names given');
      // 中国's places are named without "Province" and the like, as its rows are.
      const china = readData('china-facts.json') as FactsFile;
      const chinaNames = new Map(lightUnitsFromFacts(china).map((unit) => [unit.id, unit.name]));
      const chinaMarks = marksFor(china.units, ['CN-GD', 'CN-BJ', 'CN-ZJ', 'CN-HA', 'CN-GX'], scores, kinds, chinaNames);
      assertEqual(chinaMarks?.map((mark) => mark.name).join('; '), ['CN-GD', 'CN-BJ', 'CN-ZJ', 'CN-HA', 'CN-GX'].map((id) => shortEnglishName(chinaNames.get(id)!)).join('; '), '中国’s names');
      assert(chinaMarks?.every((mark) => mark.name.length > 0), 'each has one');
    },
  },
  {
    name: 'Home’s globe by hand: the note that opens a result on one answer is taken once, by that Daily’s result only, and is forgotten if it is not taken soon',
    run: () => {
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1000), null, 'no note');
      openAnswerNext('world', '2026-12-23', 3, 1000);
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1500), 3, 'taken by its Daily’s result');
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1600), null, 'once only');
      openAnswerNext('world', '2026-12-23', 0, 1000);
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1001), 0, 'the first answer is number 0');
      openAnswerNext('world', '2026-12-23', 2, 1000);
      assertEqual(takeOpenAnswer('china', '2026-12-23', 1500), null, '中国’s result does not take the World’s');
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1600), null, 'and it is used up all the same');
      openAnswerNext('world', '2026-12-23', 2, 1000);
      assertEqual(takeOpenAnswer('world', '2026-12-22', 1500), null, 'nor another day’s');
      openAnswerNext('world', '2026-12-23', 2, 1000);
      assertEqual(takeOpenAnswer('world', '2026-12-23', 1000 + 60_000), null, 'a minute later it is forgotten');
      openAnswerNext('world', '2026-12-23', 2, 1000);
      assertEqual(takeOpenAnswer('world', null, 1500), null, 'a result with no day takes none');
      // The address is not used: the router has nothing about it.
      assert(!/openAnswer|answer=/.test(fs.readFileSync('src/app/router.ts', 'utf8')), 'nothing in the router');
    },
  },
];
