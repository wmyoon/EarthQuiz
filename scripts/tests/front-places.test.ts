// The day's five places on Home's globe (src/screens/frontPlaces.ts). Run by scripts/run-tests.ts.
import fs from 'node:fs';
import type { FactsFile } from '../../src/data/facts.ts';
import { buildDailyQuestions, DAILY_EPOCH, DAILY_ROUNDS } from '../../src/engine/daily.ts';
import { scoreBand } from '../../src/engine/scoring.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { IN_VIEW_DEG, marksFor, nearMiddle, PLACES_SAYS, placesOf, viewOfPlaces } from '../../src/screens/frontPlaces.ts';
import { TestCase, assert, assertEqual, readData } from './harness.ts';

const RAD = Math.PI / 180;
const LAT = 22;
const inView = (places: ReadonlyArray<{ lat: number; lng: number }>, lng: number): number =>
  places.filter((place) => nearMiddle(place, lng, LAT) >= Math.cos(IN_VIEW_DEG * RAD)).length;
const facts = (file: string): FactsFile => readData(file) as FactsFile;
const dayAfter = (day: string, n: number): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const frontPlacesTests: TestCase[] = [
  {
    name: 'Home’s five places (WM, 23 Dec 2026): each is where its name is written on a map, in the order asked; a place the facts don’t hold is left out',
    run: () => {
      const units = [
        { id: 'AAA', centroid: { lat: 1, lng: 2 }, labelPoint: { lat: 3, lng: 4 } },
        { id: 'BBB', centroid: { lat: 5, lng: 6 } },
      ];
      assertEqual(JSON.stringify(placesOf(units, ['BBB', 'AAA'])), JSON.stringify([{ lat: 5, lng: 6 }, { lat: 3, lng: 4 }]), 'the label point, or the middle where there is none');
      assertEqual(placesOf(units, ['AAA', 'ZZZ', 'BBB']).length, 2, 'a place the facts don’t hold');
      assertEqual(placesOf(units, []).length, 0, 'none asked');
    },
  },
  {
    name: 'Home’s five places: all five are marked or none, since the line under the globe says five; each has its answer’s band, as the banner’s squares have (WM, 23 Dec 2026)',
    run: () => {
      const units = facts('world-facts.json').units;
      const five = ['HRV', 'CZE', 'RWA', 'MMR', 'SGP'];
      const scores = [5000, 4000, 2500, 1500, 1499];
      const marks = marksFor(units, five, scores);
      assertEqual(marks?.length, DAILY_ROUNDS, 'five places the facts hold');
      assertEqual(JSON.stringify(marks?.map(({ lat, lng }) => ({ lat, lng }))), JSON.stringify(placesOf(units, five)), 'in the order asked');
      // The same lines as the banner's five medals (scoreBand): gold from 8 marks, silver from 5, bronze from 3.
      assertEqual(marks?.map((mark) => mark.band).join(' '), 'great great good close miss', 'each with its answer’s band');
      assertEqual(marks?.map((mark) => mark.band).join(' '), scores.map(scoreBand).join(' '), 'by the one rule the banner uses');
      assertEqual(marksFor(units, [], scores), null, 'a Daily kept without its places');
      assertEqual(marksFor(units, five.slice(0, 4), scores.slice(0, 4)), null, 'four places');
      assertEqual(marksFor(units, [...five, 'FRA'], [...scores, 0]), null, 'six places');
      assertEqual(marksFor(units, [...five.slice(0, 4), 'NOT-A-PLACE'], scores), null, 'a place the facts don’t hold');
      assertEqual(marksFor(units, [...five.slice(0, 4), 'HRV'], scores), null, 'one place twice');
      assertEqual(marksFor(units, five, scores.slice(0, 4)), null, 'a score missing');
      // Every band has its colours on both globes: the flat one's in the stylesheet, the 3D one's read from the palette.
      const css = fs.readFileSync('src/screens/home.css', 'utf8');
      const globe3d = fs.readFileSync('src/screens/HeroGlobe3D.tsx', 'utf8');
      for (const band of ['great', 'good', 'close', 'miss']) {
        assert(css.includes(`.hero-place.${band} {`), `the flat globe’s ${band} mark has its colours`);
        assert(new RegExp(`\\b${band}: \\{ fill: token\\('--color-`).test(globe3d), `the 3D globe’s ${band} mark has its colours`);
      }
      // A Miss is empty, so it has its square's cross on both globes.
      assert(css.includes('.hero-place-cross {'), 'the flat globe’s Miss has a cross');
      assert(/if \(point\.band !== 'miss'\) return;/.test(fs.readFileSync('src/screens/heroGlobeScene.ts', 'utf8')), 'the 3D globe’s Miss has a cross, and no other mark has');
      for (const band of ['great', 'good', 'close']) {
        assert(css.includes(`fill: var(--color-band-${band});\n  stroke: var(--color-band-${band}-ink);`), `${band}: the band’s colour and its ink, flat`);
        assert(globe3d.includes(`${band}: { fill: token('--color-band-${band}',`) && globe3d.includes(`edge: token('--color-band-${band}-ink',`), `${band}: the band’s colour and its ink, 3D`);
      }
      // Home asks for the marks of a finished Daily only (loadDaily), never of one under way (loadDailyProgress).
      const front = fs.readFileSync('src/screens/Front.tsx', 'utf8');
      assert(front.includes('const daily = loadDaily(scope, utcDay());'), 'the places are a finished Daily’s');
      const underWay = front.split('\n').filter((line) => line.includes('loadDailyProgress('));
      assertEqual(underWay.length, 1, 'one under way is asked after once');
      assert(underWay[0].trim().startsWith("const warmUp = useMemo(() => scope === 'world' && !loadDaily(scope, day) && !loadDailyProgress(scope, day),"), 'only to put the warm-up away, and never for its places');
    },
  },
  {
    name: 'Home’s five places: every Daily of a year, in the World and in 中国, has all five in the facts file Home reads, each a different place',
    run: () => {
      for (const [scope, file] of [['world', 'world-facts.json'], ['china', 'china-facts.json']] as const) {
        const file_ = facts(file);
        const units = lightUnitsFromFacts(file_);
        for (let n = 0; n < 365; n += 1) {
          const day = dayAfter(DAILY_EPOCH, n);
          const ids = buildDailyQuestions(scope, units, day).map((question) => question.unit.id);
          assertEqual(ids.length, DAILY_ROUNDS, `${scope} ${day}: questions`);
          assertEqual(new Set(ids).size, DAILY_ROUNDS, `${scope} ${day}: different places`);
          const places = placesOf(file_.units, ids);
          assertEqual(places.length, DAILY_ROUNDS, `${scope} ${day}: places found`);
          for (const place of places) assert(Math.abs(place.lat) <= 90 && Math.abs(place.lng) <= 180, `${scope} ${day}: a point on Earth`);
        }
      }
    },
  },
  {
    name: 'Home’s five places: the World’s globe opens with as many of them in view as any view has, and those near the middle',
    run: () => {
      // One place: face it.
      assertEqual(viewOfPlaces([{ lat: 10, lng: 77 }], LAT)[0], 77, 'one place');
      assertEqual(viewOfPlaces([{ lat: 10, lng: 77 }], LAT)[1], LAT, 'seen from the latitude asked');
      // Across the date line.
      const pacific = viewOfPlaces([{ lat: 0, lng: 170 }, { lat: 0, lng: -170 }], LAT)[0];
      assert(pacific === -180 || pacific === 180, `two places either side of the date line: ${pacific}`);
      // Too far south to count as in view from this latitude: still the side of the Earth it is on, not the far one.
      assertEqual(inView([{ lat: -30, lng: 25 }], 25), 0, 'a place 52° south of the view');
      assertEqual(viewOfPlaces([{ lat: -30, lng: 25 }], LAT)[0], 25, 'is faced all the same');
      assertEqual(viewOfPlaces([{ lat: -35, lng: 20 }, { lat: -40, lng: 30 }], LAT)[0], 25, 'and two such, between them');
      // Board P16's five (Croatia, Czechia, Rwanda, Myanmar, Singapore) fit in one view.
      const board = placesOf(facts('world-facts.json').units, ['HRV', 'CZE', 'RWA', 'MMR', 'SGP']);
      assertEqual(board.length, 5, 'the board’s five');
      assertEqual(inView(board, viewOfPlaces(board, LAT)[0]), 5, 'the board’s five, all in view');
      // Every Daily of a year: no other longitude shows more, and never fewer than two are in view.
      const file = facts('world-facts.json');
      const units = lightUnitsFromFacts(file);
      let all = 0;
      for (let n = 0; n < 365; n += 1) {
        const day = dayAfter(DAILY_EPOCH, n);
        const places = placesOf(file.units, buildDailyQuestions('world', units, day).map((question) => question.unit.id));
        const [lng] = viewOfPlaces(places, LAT);
        const shown = inView(places, lng);
        for (let other = -180; other < 180; other += 1) assert(inView(places, other) <= shown, `${day}: ${other}° shows more than ${lng}°`);
        assert(shown >= 2, `${day}: only ${shown} in view`);
        if (shown === DAILY_ROUNDS) all += 1;
      }
      assert(all >= 30, `all five fit in one view on only ${all} days of the year`);
    },
  },
  {
    name: 'Home’s five places: the line under the globe says the Daily’s own number, and 中国’s five are all in view from where its globe faces',
    run: () => {
      const words: Record<number, string> = { 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven' };
      assertEqual(PLACES_SAYS, `Today’s ${words[DAILY_ROUNDS]} places, and the medals you won.`, 'the line');
      const front = fs.readFileSync('src/screens/Front.tsx', 'utf8');
      assert(front.includes('const CHINA: [number, number] = [104, 33];'), '中国’s globe faces 104°E, 33°N');
      const least = Math.cos(IN_VIEW_DEG * RAD);
      for (const unit of facts('china-facts.json').units) {
        const [place] = placesOf([unit], [unit.id]);
        assert(nearMiddle(place, 104, 33) >= least, `${unit.id} is out of view from where 中国’s globe faces`);
      }
    },
  },
];
