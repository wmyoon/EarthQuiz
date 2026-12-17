// The cities a capital is picked from (src/engine/capitals.ts), on the real data of both maps, and what is said of a pick.
import { capitalsOf, cityList, cityNamed, otherCitiesOf } from '../../src/engine/capitals.ts';
import { evaluateTextQuestion, questionHint } from '../../src/engine/questions.ts';
import { normalizeGuess, shortEnglishName } from '../../src/lib/strings.ts';
import { ALSO } from '../../src/pages/notes.ts';
import type { GeoUnitRecord } from '../../src/types.ts';
import { filterOptions } from '../../src/ui/NamePicker.tsx';
import { TestCase, assert, assertEqual, realChina, realWorld } from './harness.ts';

const MAPS = { world: realWorld.units, china: realChina.units };
const place = (id: string): GeoUnitRecord => [...MAPS.world, ...MAPS.china].find((unit) => unit.id === id)!;
const pick = (id: string, city: string) => evaluateTextQuestion('capital', place(id), city, false, id.startsWith('CN-') ? MAPS.china : MAPS.world)!;

export const capitalsTests: TestCase[] = [
  {
    name: 'Cities to pick from: every right city has a line of its own, and no two lines read alike',
    run: () => {
      for (const [map, units] of Object.entries(MAPS)) {
        const list = cityList(units);
        const read = list.map(({ label }) => normalizeGuess(label));
        assertEqual(new Set(read).size, list.length, `${map}: lines that read alike: ${read.filter((name, i) => read.indexOf(name) !== i).join()}`);
        assertEqual(list.map(({ label }) => label).join(), list.map(({ label }) => label).sort((a, b) => a.localeCompare(b)).join(), `${map}: A to Z`);
        for (const unit of units) {
          for (const { label } of capitalsOf(unit)) {
            const result = evaluateTextQuestion('capital', unit, label, false, units)!;
            assert(list.some((city) => city.label === label), `${map}: ${label} is in the list`);
            assert(result.isCorrect && result.rawScore === 5000, `${unit.name}: ${label} is right, not ${result.rawScore}`);
            assertEqual(result.answerLabel, label, `${unit.name}: the answer shown is the one picked`);
          }
          // Every other name the data has leads to one of the place's own lines.
          for (const name of unit.capitalAliases) {
            const found = filterOptions(list, name)[0]?.label;
            assert(capitalsOf(unit).some(({ label }) => label === found), `${unit.name}: looking for ${name} finds ${found}`);
          }
        }
      }
      // Two lines that are nearly the same, and too easily taken for each other: either is right for both places.
      for (const id of ['GUY', 'CYM']) for (const city of ['Georgetown', 'George Town']) assert(pick(id, city).isCorrect, `${city} for ${place(id).name}`);
    },
  },
  {
    name: 'Cities to pick from: each second capital the public pages name has its own line, unless it’s the same town by another name',
    run: () => {
      const sameTown = ['Hagåtña', 'Cockburn Town'];
      for (const [id, cities] of Object.entries(ALSO)) {
        for (const city of cities) {
          const line = cityNamed(city, capitalsOf(place(id)));
          assertEqual(line, sameTown.includes(city) ? place(id).capitalPrimary : city, `${place(id).name}: ${city}`);
        }
      }
    },
  },
  {
    name: 'Cities to pick from: a famous city that is no capital is right nowhere, and the answer says where it is',
    run: () => {
      for (const [map, units] of Object.entries(MAPS)) {
        const list = cityList(units);
        let famous = 0;
        for (const unit of units) {
          const elsewhere = units.find((other) => other.id !== unit.id)!;
          for (const { label, keys } of otherCitiesOf(unit)) {
            famous += 1;
            assert(list.some((city) => city.label === label), `${map}: ${label} is in the list`);
            for (const name of [label, ...keys]) {
              const right = units.find((other) => cityNamed(name, capitalsOf(other)));
              assert(!right, `${name} is right for ${right?.name}`);
              assertEqual(filterOptions(list, name)[0]?.label, label, `looking for ${name}`);
            }
            const [here, there] = [unit, elsewhere].map((asked) => evaluateTextQuestion('capital', asked, label, false, units)!);
            assertEqual(`${here.rawScore} ${here.feedback}`, '0 Not the capital.', `${label}, asked about ${unit.name}`);
            assertEqual(`${there.rawScore} ${there.feedback}`, `0 ${label} is in ${shortEnglishName(unit.name)}.`, `${label}, asked about ${elsewhere.name}`);
          }
        }
        assert(famous > 5, `${map}: ${famous} famous cities`);
      }
    },
  },
  {
    name: 'A capital picked from the list is right or wrong: no marks for a city that only looks like the answer',
    run: () => {
      const wrong: Array<[string, string, string]> = [
        ['AUS', 'Vienna', 'Vienna is the capital of Austria.'],
        ['AUS', 'Cape Town', 'Cape Town is in South Africa.'],
        ['AUS', 'Sydney', 'Not the capital.'],
        ['CN-FJ', 'Suzhou', 'Suzhou is in Jiangsu.'],
        ['CN-FJ', 'Guangzhou', 'Guangzhou is the capital of Guangdong.'],
      ];
      for (const [id, city, feedback] of wrong) {
        const result = pick(id, city);
        assertEqual(`${result.rawScore} ${result.feedback}`, `0 ${feedback}`, `${city} for ${place(id).name}`);
        assertEqual(result.answerLabel, place(id).capitalPrimary, `${city} for ${place(id).name}: the right answer`);
      }
      // Typed, as a version from before the list still sends it: near in spelling earns part of the marks, as it did.
      assertEqual(pick('AUS', 'Canbera').rawScore, 2500, 'a typed near miss');
    },
  },
  {
    name: 'A capital’s hint is its first letter, which leaves more than one city to choose from',
    run: () => {
      assertEqual(questionHint('capital', place('AUS')), 'Starts with “C”.', 'the hint');
      const cities = cityList(MAPS.world);
      const left = MAPS.world.map((unit) => filterOptions(cities, '').filter(({ label }) => label[0] === unit.capitalPrimary[0]).length).sort((a, b) => a - b);
      assert(left[Math.floor(left.length / 2)] >= 10, `half the hints leave fewer than ${left[Math.floor(left.length / 2)]}`);
    },
  },
];
