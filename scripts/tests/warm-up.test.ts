// The warm-up on Home's globe: its rules (src/engine/warmUp.ts), and where a place is in the picture of either globe
// (src/lib/globeLens.ts). Run by scripts/run-tests.ts.
import { PerspectiveCamera, Vector3 } from 'three';
import { decodeGlobe, GlobeFile } from '../../src/data/globe.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import { buildDailyQuestions } from '../../src/engine/daily.ts';
import { unitAtPoint } from '../../src/engine/questions.ts';
import {
  AIM_PUSH,
  ask,
  askable,
  Askable,
  ASK_OVER_KM2,
  Attract,
  attractOn,
  CARRIED_DEG,
  choiceOf,
  degreesApart,
  FAR_ENOUGH_DEG,
  guess,
  headline,
  HOW_IT_WORKS,
  isRight,
  leave,
  LIGHT_UNDER,
  lineOf,
  look,
  lose,
  NEAREST,
  nearFor,
  nextQuestion,
  NOT_BEGUN,
  painted,
  PROMPT_AFTER_MS,
  SHOW_CORRECT_MS,
  SHOW_WRONG_MS,
  STILL_AFTER_MS,
  touch,
  TURN_MS,
  WARM_UP_SAYS,
} from '../../src/engine/warmUp.ts';
import { GlobeLens, onBall, placeInPicture, putter, ringsOnBall } from '../../src/lib/globeLens.ts';
import { orthographic } from '../../src/lib/projection.ts';
import { TURN_THE_GLOBE } from '../../src/screens/handWords.ts';
import { LIT_ALTITUDE, litAltitude } from '../../src/screens/heroGlobeScene.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { TestCase, assert, assertEqual, readData } from './harness.ts';

const units = () => lightUnitsFromFacts(readData('world-facts.json') as FactsFile);
const places = (): Askable[] => askable(units(), new Set());
const place = (id: string): Askable => places().find((one) => one.id === id)!;
/** The same "random" numbers each time. */
const dice = (): (() => number) => {
  let seed = 7;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
};
const nameOf = (id: string): string => units().find((unit) => unit.id === id)!.name;
const near = (actual: number, expected: number, within: number, message: string): void =>
  assert(Math.abs(actual - expected) <= within, `${message} (expected: ${expected} ± ${within}, actual: ${actual})`);

export const warmUpTests: TestCase[] = [
  {
    name: 'The warm-up: the settings are the ones WM approved on the mock-up (23 Dec 2026)',
    run: () => {
      assertEqual(ASK_OVER_KM2, 300_000, 'only places over 300,000 km²');
      assertEqual(FAR_ENOUGH_DEG, 45, 'a new one is at least 45° from the middle');
      assertEqual(AIM_PUSH.lasts, 300, 'a push runs on for less than half as long as with the day’s places marked');
      assertEqual(AIM_PUSH.most, 300, 'and is never faster than this');
      assertEqual(LIGHT_UNDER, 140, 'the place under the ring is lit under 140 px a second');
      assertEqual(STILL_AFTER_MS, 70, 'a finger that has stopped sending moves is still');
      assertEqual(CARRIED_DEG, 78, 'a chosen place is carried 78° round');
      assertEqual(TURN_MS, 800, 'the turn to the answer');
      assertEqual(SHOW_CORRECT_MS, 2000, 'a correct answer shows for two seconds');
      assertEqual(SHOW_WRONG_MS, 3000, 'a wrong one for three');
      assertEqual(NEAREST, 3, 'the nearest it comes');
      assertEqual(WARM_UP_SAYS, 'Warm-up · not scored', 'its label');
    },
  },
  {
    name: 'The warm-up: the 72 places over 300,000 km² are asked for, each one lying under the middle of the globe when it is turned to it, and none that today’s Daily asks about',
    run: () => {
      const all = places();
      assertEqual(all.length, 72, 'how many');
      assert(all.some(({ id }) => id === 'GRL') && !all.some(({ id }) => id === 'GBR'), 'Greenland is one; the United Kingdom is too small');
      const shapes = decodeGlobe(readData('world-globe.json') as GlobeFile);
      const list = [...shapes.units].map(([id, geometry]) => ({ id, geometry }));
      for (const one of all) assertEqual(unitAtPoint(one.at, list)?.id, one.id, `${one.name}: what is drawn where the globe turns to`);
      // The Daily of 5 January 2027 asks about Chile and Malaysia, both large: the warm-up would give their places away.
      const today = new Set(buildDailyQuestions('world', units(), '2027-01-05').map((question) => question.unit.id));
      const large = all.filter(({ id }) => today.has(id));
      assert(large.length > 0, 'a day with a large place in it');
      const without = askable(units(), today);
      assertEqual(without.length, 72 - large.length, 'less that day’s');
      assert(!without.some(({ id }) => today.has(id)), 'none of the day’s five');
    },
  },
  {
    name: 'The warm-up: no place comes round again until every one has been asked for, a new one is far from the middle of the picture, and never the one just asked for',
    run: () => {
      const all = places();
      const random = dice();
      let left: Askable[] = [];
      let was: Askable | null = null;
      let middle = { lng: 20, lat: 22 };
      for (let round = 0; round < 3; round += 1) {
        const asked = new Set<string>();
        for (let i = 0; i < all.length; i += 1) {
          // After the first round the one just asked for is left out of the next, so that one is a place short.
          if (round && i === all.length - 1) break;
          const next: NonNullable<ReturnType<typeof nextQuestion>> = nextQuestion(left, all, middle, was?.id ?? null, random)!;
          assert(!asked.has(next.target.id), `${next.target.name} is asked for once in a round`);
          assert(next.target.id !== was?.id, `${next.target.name} does not follow itself`);
          const somewhereFar = [next.target, ...next.left].some((one) => degreesApart(one.at, middle) >= FAR_ENOUGH_DEG);
          if (somewhereFar) assert(degreesApart(next.target.at, middle) >= FAR_ENOUGH_DEG, `${next.target.name} is far enough from the middle`);
          asked.add(next.target.id);
          left = next.left;
          was = next.target;
          middle = next.target.at;
        }
        assertEqual(left.length, 0, `round ${round + 1}: every one`);
      }
      // One place only: it is asked for, near or not. None at all: nothing is.
      const [one] = all;
      assertEqual(nextQuestion([], [one], one.at, null)?.target.id, one.id, 'one place');
      assertEqual(nextQuestion([], [], one.at, null), null, 'no places');
      near(degreesApart({ lng: 170, lat: 0 }, { lng: -170, lat: 0 }), 20, 1e-9, 'across the date line');
      near(degreesApart({ lng: 0, lat: 90 }, { lng: 77, lat: -90 }), 180, 1e-9, 'pole to pole');
    },
  },
  {
    name: 'The warm-up: Guess answers with what is under the ring, once a hand has been on the globe; what it was left on stays chosen as the globe carries it round, and the sea chooses nothing',
    run: () => {
      assertEqual(choiceOf(look(NOT_BEGUN, 'BOL')), null, 'not begun: nothing to answer');
      const asked = ask(look(NOT_BEGUN, 'BOL'), place('ZWE'));
      assertEqual(choiceOf(asked), null, 'asked for, and the globe not touched since');
      assertEqual(guess(asked), asked, 'Guess then does nothing');
      const held = touch(asked);
      assertEqual(choiceOf(held), 'BOL', 'a hand on it: what is under the ring');
      assertEqual(choiceOf(look(held, null)), null, 'the sea');
      assertEqual(choiceOf(look(held, 'ZWE')), 'ZWE', 'turned to another');
      // Left alone.
      const carried = leave(look(held, 'ZWE'));
      assertEqual(choiceOf(look(carried, 'MOZ')), 'ZWE', 'the globe turns on: still the one it was left on');
      assertEqual(leave(look(carried, 'MOZ')).carried, 'ZWE', 'said twice, it is the same one');
      assertEqual(choiceOf(touch(look(carried, 'MOZ'))), 'MOZ', 'a hand again: what is under the ring now');
      assertEqual(choiceOf(lose(look(carried, 'MOZ'))), null, 'gone round out of sight: nothing');
      assertEqual(choiceOf(look(leave(look(held, null)), 'MDG')), null, 'left on the sea: the land that comes round is not chosen');
      assertEqual(touch(NOT_BEGUN), NOT_BEGUN, 'a touch before the first question has come changes nothing');
    },
  },
  {
    name: 'The warm-up: an answer, the next question, and which way the arrow points: to the Daily after the first correct answer, to Games after every later one, nowhere after a wrong one',
    run: () => {
      const answerWith = (now: typeof NOT_BEGUN, target: string, given: string) => guess(look(touch(ask(now, place(target))), given));
      const wrong = answerWith(NOT_BEGUN, 'ZWE', 'BOL');
      assert(wrong.phase === 'done' && !isRight(wrong), 'a wrong answer');
      assertEqual(wrong.arrow, null, 'no arrow');
      assertEqual(guess(wrong), wrong, 'Guess pressed again: nothing');
      const first = answerWith(wrong, 'CAN', 'CAN');
      assert(isRight(first), 'the first correct one');
      assertEqual(first.arrow, 'play', 'to the Daily');
      const next = ask(first, place('PER'));
      assertEqual(next.arrow, 'play', 'it stays as the next question comes');
      assertEqual(next.last?.id, 'CAN', 'and so does the place’s colour');
      assertEqual(touch(next).arrow, null, 'until a hand is on the globe');
      assertEqual(touch(next).last, null, 'which takes the colour too');
      assertEqual(answerWith(next, 'PER', 'PER').arrow, 'games', 'the second: to Games');
      assertEqual(answerWith(answerWith(next, 'PER', 'PER'), 'FRA', 'ESP').arrow, null, 'a wrong one after it');
      assertEqual(answerWith(answerWith(next, 'PER', 'PER'), 'FRA', 'FRA').arrow, 'games', 'the third: to Games');
      assertEqual(touch(first), first, 'a hand on the globe while the answer shows changes nothing');
    },
  },
  {
    name: 'The warm-up: what is drawn: the ring while a place is asked for, gold for the one chosen (not while the globe turns quickly), claret for the one asked for',
    run: () => {
      const drawn = (now: typeof NOT_BEGUN, slow = true) => {
        const { found, lit, ring } = painted(now, slow);
        return `${found ?? '-'} ${lit ?? '-'}${ring ? ' ring' : ''}`;
      };
      assertEqual(drawn(NOT_BEGUN), '- -', 'not begun: the globe as it is');
      const asked = look(touch(ask(NOT_BEGUN, place('ZWE'))), 'BOL');
      assertEqual(drawn(asked), '- BOL ring', 'turning slowly, or still');
      assertEqual(drawn(asked, false), '- - ring', 'turning quickly');
      assertEqual(drawn(leave(asked)), '- BOL', 'left alone: still lit, and the ring goes');
      assertEqual(drawn(guess(asked)), 'ZWE BOL', 'a wrong answer: both');
      const right = guess(look(asked, 'ZWE'));
      assertEqual(drawn(right), 'ZWE -', 'a correct one: the place asked for');
      assertEqual(drawn(ask(right, place('CAN'))), 'ZWE - ring', 'and it stays into the next question');
    },
  },
  {
    name: 'The warm-up: its words',
    run: () => {
      const said = (now: typeof NOT_BEGUN) => {
        const { text, swatch, strong } = lineOf(now, nameOf);
        return `${headline(now)} | ${text}${swatch ? ` (${swatch})` : ''}${strong ? ' strong' : ''}`;
      };
      const asked = look(touch(ask(NOT_BEGUN, place('ZWE'))), 'BOL');
      assertEqual(said(asked), `Find Zimbabwe | ${HOW_IT_WORKS}`, 'the first question says how');
      const wrong = guess(asked);
      assertEqual(said(wrong), 'Zimbabwe | Your guess: Bolivia (lit)', 'a wrong answer');
      const second = ask(wrong, place('USA'));
      assertEqual(said(second), 'Find the United States | Zimbabwe (found)', 'the next question names the place still coloured');
      assertEqual(said(touch(second)), 'Find the United States | ', 'until a hand is on the globe');
      const right = guess(look(touch(second), 'USA'));
      assertEqual(said(right), 'United States | Correct strong', 'a correct one: “Correct”, and nothing more');
      assertEqual(said(ask(right, place('CAF'))), 'Find the Central African Republic | United States (found)', 'the arrow is at Play');
      const again = guess(look(touch(ask(right, place('CAF'))), 'CAF'));
      assertEqual(said(ask(again, place('COG'))), 'Find the Republic of the Congo | ', 'the arrow to Games starts where the line is');
      assertEqual(headline(NOT_BEGUN), '', 'nothing before it has begun');
      // Every other name is said as it is: none that begins as those three do has been missed.
      const the = places().filter((one) => headline(ask(NOT_BEGUN, one)).startsWith('Find the ')).map(({ id }) => id);
      assertEqual(the.join(' '), 'CAF COG USA', 'the names with “the”');
      const looksLike = places().filter(({ name }) => /Republic|United|Islands|Kingdom|^DR /.test(name)).map(({ id }) => id);
      assertEqual(looksLike.join(' '), 'CAF COD COG USA', 'DR Congo alone is said without it');
    },
  },
  {
    name: 'The warm-up: the globe comes near enough for a place to fill two fifths of it, three times at most, and not at all for the largest',
    run: () => {
      assertEqual(nearFor(place('ZWE').areaKm2), NEAREST, 'Zimbabwe: as near as it comes');
      const russia = nearFor(place('RUS').areaKm2);
      assert(russia >= 1 && russia < 1.4, `Russia: hardly at all (${russia})`);
      assert(nearFor(place('AUS').areaKm2) > russia && nearFor(place('AUS').areaKm2) < NEAREST, 'Australia: between');
      assertEqual(nearFor(510e6), 1, 'never further off than the whole globe');
    },
  },
  {
    name: 'The warm-up on the moving globe: it comes no nearer for Russia, Canada and the United States, which it already draws large enough, hardly for China, and nearer for every other place',
    run: () => {
      // What the moving globe says of itself (data-near): how many times nearer than the whole globe its camera is.
      const nearer = (one: Askable): number => LIT_ALTITUDE / litAltitude(nearFor(one.areaKm2));
      for (const id of ['RUS', 'CAN', 'USA']) assertEqual(nearer(place(id)), 1, `${id}: no nearer`);
      const china = nearer(place('CHN'));
      assert(china > 1 && china < 1.02, `China: by a hundredth (${china})`);
      const rest = places().filter((one) => !['RUS', 'CAN', 'USA', 'CHN'].includes(one.id));
      assertEqual(rest.length, 68, 'the other places asked for');
      const least = rest.reduce((a, b) => (nearer(a) < nearer(b) ? a : b));
      assertEqual(least.id, 'BRA', 'Brazil is the largest of them');
      assert(nearer(least) > 1.06, `and the globe comes nearer for it (${nearer(least)})`);
      const most = Math.max(...rest.map(nearer));
      assert(most > 1.9 && most < 2, `nearly twice as near for the smallest (${most}): its middle is already drawn half as large again as the flat globe’s`);
    },
  },
  {
    name: 'A place in the picture of the globe: on the flat one as its own projection has it, on the 3D one as its camera sees it, and one behind either is held on the rim',
    run: () => {
      const lng = 28;
      const lat = -31;
      const spots = [
        [30, -20],
        [28, -31],
        [-20, 10],
        [80, 5],
        [28, 50],
      ] as const;
      const flat: GlobeLens = { lng, lat, eye: Infinity, scale: 150, ground: 1 };
      const project = orthographic(lng, lat);
      for (const [x, y] of spots) {
        const [px, py, front] = project(x, y);
        const at = placeInPicture(flat, { lng: x, lat: y });
        assertEqual(at.front, front, `flat, ${x} ${y}: in front`);
        near(at.x, 150 * px, 1e-6, `flat, ${x} ${y}: across`);
        near(at.y, -150 * py, 1e-6, `flat, ${x} ${y}: down`);
      }
      // The 3D globe's camera (heroGlobeScene.ts): 50° from top to bottom, looking at the middle, north up.
      const size = 360;
      const eye = 2.469;
      const ground = 1.004;
      const lens: GlobeLens = { lng, lat, eye, scale: size / 2 / Math.tan((25 * Math.PI) / 180), ground };
      const xyz = (x: number, y: number, r: number): Vector3 => {
        const [phi, theta] = [((90 - y) * Math.PI) / 180, ((90 - x) * Math.PI) / 180];
        return new Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
      };
      const camera = new PerspectiveCamera(50, 1, 0.05, 1000);
      camera.position.copy(xyz(lng, lat, eye));
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      for (const [x, y] of spots) {
        const at = placeInPicture(lens, { lng: x, lat: y });
        const seen = xyz(x, y, ground).project(camera);
        if (!at.front) continue;
        near(at.x, (seen.x * size) / 2, 1e-3, `3D, ${x} ${y}: across`);
        near(at.y, (-seen.y * size) / 2, 1e-3, `3D, ${x} ${y}: down`);
      }
      assert(!placeInPicture(lens, { lng: lng + 100, lat }).front, 'a quarter of the way round and more: behind');
      // The disc is 95% of the picture across (LIT_ALTITUDE), and what is behind is held on its rim.
      for (const [of, rim] of [[flat, 150], [{ ...lens, ground: 1 }, size * 0.475]] as const) {
        const { x, y, front } = placeInPicture(of, { lng: lng + 150, lat: 10 });
        assert(!front, 'behind');
        near(Math.hypot(x, y), rim, 0.2, 'on the rim');
      }
    },
  },
  {
    name: 'Before the warm-up is begun: the words come two seconds after the globe is drawn, or begins to turn by itself, and a touch ends them (WM, 27 Dec 2026)',
    run: () => {
      assertEqual(PROMPT_AFTER_MS, 2000, 'two seconds');
      // The flat globe says once that it is drawn, and never turns by itself.
      assertEqual(attractOn('unseen', false), 'still', 'drawn');
      assertEqual(attractOn('still', false), 'still', 'and still drawn: the two seconds are not begun again');
      // The moving globe takes its place and turns: the two seconds are counted from then.
      assertEqual(attractOn('unseen', true), 'turning', 'turning from the first');
      assertEqual(attractOn('still', true), 'turning', 'the moving globe has come');
      assertEqual(attractOn('turning', true), 'turning', 'each picture it turns in changes nothing');
      assertEqual(attractOn('turning', false), 'turning', 'nor does a rest: only a hand ends it');
      // A hand has been on the globe: nothing the globe does brings the words back.
      for (const turns of [true, false]) assertEqual(attractOn('over', turns), 'over', 'over stays over');
      const all: Attract[] = ['unseen', 'still', 'turning', 'over'];
      assert(all.every((was) => attractOn(was, true) !== 'unseen' && attractOn(was, false) !== 'unseen'), 'a globe that has been seen is never unseen again');
    },
  },
  {
    name: 'The words written by hand under the globe: “turn the globe”, as closed outlines inside their own box',
    run: () => {
      const { text, width, height, d } = TURN_THE_GLOBE;
      assertEqual(text, 'turn the globe', 'the words WM approved');
      assert(/^(M\d+ \d+l[-\d ]+z)+$/.test(d), 'only rings of straight lines, in whole tenths of a px');
      const rings = d.split('z').filter(Boolean);
      // Twelve letters, and the hollows of e, g, o, b and e.
      assertEqual(rings.length, 17, 'rings');
      for (const ring of rings) {
        const [start, steps] = ring.slice(1).split('l');
        let [x, y] = start.split(' ').map(Number);
        const numbers = steps.match(/-?\d+/g)!.map(Number);
        assertEqual(numbers.length % 2, 0, 'each step goes across and down');
        const inside = (): boolean => x >= 0 && y >= 0 && x <= Math.round(width * 10) && y <= Math.round(height * 10);
        assert(inside(), 'a ring starts inside the box');
        for (let i = 0; i < numbers.length; i += 2) {
          x += numbers[i];
          y += numbers[i + 1];
          assert(inside(), `a corner at ${x}, ${y} is outside the box`);
        }
      }
    },
  },
  {
    name: 'A place’s outline on the ball: every point is on it, and only the 3D globe’s has its long edges split',
    run: () => {
      const shapes = decodeGlobe(readData('world-globe.json') as GlobeFile);
      const canada = shapes.units.get('CAN')!;
      const [whole, split] = [ringsOnBall(canada, false), ringsOnBall(canada, true)];
      assertEqual(split.length, whole.length, 'the same rings');
      const count = (rings: Float32Array[]) => rings.reduce((sum, ring) => sum + ring.length / 3, 0);
      assert(count(split) > count(whole), 'more points');
      for (const ring of split) for (let i = 0; i < ring.length; i += 3) near(Math.hypot(ring[i], ring[i + 1], ring[i + 2]), 1, 1e-6, 'on the ball');
      const [x, y, z] = onBall(90, 0);
      near(Math.hypot(x, y - 1, z), 0, 1e-12, '90° east on the equator');
      // Into a buffer, two numbers a point.
      const out = new Float32Array(4);
      putter({ lng: 0, lat: 0, eye: Infinity, scale: 100, ground: 1 })(...onBall(30, 0), out, 2);
      near(out[2], 50, 1e-4, 'half way across');
      near(out[3], 0, 1e-4, 'on the equator');
    },
  },
];
