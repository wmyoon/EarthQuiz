// The Daily's draw from the set day (src/engine/dailyDraw.ts), and the list of days already asked that it reads
// in place of working them out again (src/engine/dailyRecord.json, scripts/daily-record.ts).
// Run by scripts/run-tests.ts.
import fs from 'node:fs';
import { DAILY_DRAW, DAILY_ORDER_FROM, drawNeededOn } from '../../src/api/contract.ts';
import { buildDailyQuestions, DAILY_EPOCH, DAILY_RECORD, dailyDays, dailySeed, firstDrawQuestions, readAsked, writeAsked, type DailyRecord } from '../../src/engine/daily.ts';
import { DRAW_RULES, GAVE_WAY, KEPT_ALL, canAsk, dailyOrder, drawDay, drawInputs, drawPool, isRationed, newMemory, remember, type Asked } from '../../src/engine/dailyDraw.ts';
import { capitalIsInName } from '../../src/engine/picker.ts';
import { shiftDay } from '../../src/lib/days.ts';
import type { GeoScope, GeoUnitRecord, QuizDimension } from '../../src/types.ts';
import { emptyRecord, extendRecord, lastDayOf, recordText, WEEK_TO_COME } from '../daily-record.ts';
import { TestCase, assert, assertEqual, realChina, realWorld } from './harness.ts';

const THREE_YEARS = 1096;
const real = { world: realWorld, china: realChina } as const;
const SCOPES: readonly GeoScope[] = ['world', 'china'];
const daysApart = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const same = (actual: unknown, expected: unknown, message: string): void => assertEqual(JSON.stringify(actual), JSON.stringify(expected), message);
const said = (questions: ReturnType<typeof buildDailyQuestions>): string => questions.map((q) => `${q.dimension}:${q.unit.id}`).join(',');

/** A made-up place: large, with a capital of its own, weighing as much as any other. */
const place = (id: string, more: Partial<GeoUnitRecord> = {}): GeoUnitRecord => ({
  id,
  code: id,
  name: `Land ${id}`,
  aliases: [],
  kind: 'country',
  regionHint: '',
  capitalPrimary: `City ${id}x`,
  capitalAliases: [],
  centroid: { lat: 0, lng: 0 },
  labelPoint: { lat: 0, lng: 0 },
  population: { value: 10_000_000, refDate: '' },
  areaKm2: { value: 100_000, refDate: '' },
  geometry: { type: 'Polygon', coordinates: [] },
  ...more,
});

export const dailyDrawTests: TestCase[] = [
  {
    name: 'The Daily’s set day is a Monday, and until it the first draw runs: Daily #1 is as it was, and so is the day before the set day',
    run: () => {
      assertEqual(new Date(`${DAILY_ORDER_FROM}T00:00:00Z`).getUTCDay(), 1, 'a Monday (UTC)');
      assert(DAILY_ORDER_FROM > DAILY_EPOCH, 'after Daily #1');
      for (const scope of SCOPES) {
        for (const day of [DAILY_EPOCH, '2026-12-25', shiftDay(DAILY_ORDER_FROM, -1)]) {
          assertEqual(said(buildDailyQuestions(scope, real[scope].units, day)), said(firstDrawQuestions(scope, real[scope].units, day)), `${scope} ${day}: the first draw`);
        }
      }
      // Golden values: if these change, every player's Daily changes. Update only on purpose, with a new set day.
      assertEqual(said(buildDailyQuestions('world', realWorld.units, shiftDay(DAILY_ORDER_FROM, -1))), 'area:LBY,location:TGO,capital:PNG,population:CMR,outline:VCT', 'World, the last day of the first draw');
      assertEqual(said(buildDailyQuestions('world', realWorld.units, DAILY_ORDER_FROM)), 'outline:LKA,capital:SYR,population:MDA,area:BFA,location:COG', 'World, the set day');
      assertEqual(said(buildDailyQuestions('china', realChina.units, DAILY_ORDER_FROM)), 'outline:CN-QH,chineseName:CN-GZ,capital:CN-ZJ,population:CN-XZ,location:CN-GX', '中国, the set day');
    },
  },
  {
    name: 'From the set day the World’s Daily always asks Outline, Capital, Population, Area, then the pin; 中国’s ends on the pin, after four of its five other kinds in one order, each resting one day in five (three years)',
    run: () => {
      const turns: QuizDimension[] = ['outline', 'chineseName', 'capital', 'population', 'area'];
      const rested: QuizDimension[] = [];
      for (let n = 0; n < THREE_YEARS; n += 1) {
        const day = shiftDay(DAILY_ORDER_FROM, n);
        same(buildDailyQuestions('world', realWorld.units, day).map((q) => q.dimension), ['outline', 'capital', 'population', 'area', 'location'], `World ${day}`);
        const china = buildDailyQuestions('china', realChina.units, day).map((q) => q.dimension);
        assertEqual(china.length, 5, `中国 ${day}: five questions`);
        assertEqual(china[4], 'location', `中国 ${day}: the pin last`);
        const resting = turns.filter((dimension) => !china.includes(dimension));
        assertEqual(resting.length, 1, `中国 ${day}: one kind rests`);
        same(china.slice(0, 4), turns.filter((dimension) => dimension !== resting[0]), `中国 ${day}: the others in their order`);
        rested.push(resting[0]);
        for (const question of buildDailyQuestions('china', realChina.units, day)) {
          assertEqual(Boolean(question.choiceOptionIds), question.dimension === 'chineseName', `中国 ${day}: choices for the Chinese name only`);
          if (question.choiceOptionIds) {
            assertEqual(new Set(question.choiceOptionIds).size, 4, `中国 ${day}: four different choices`);
            assert(question.choiceOptionIds.includes(question.unit.id), `中国 ${day}: the answer is among them`);
          }
        }
      }
      for (let n = 5; n < rested.length; n += 1) {
        assertEqual(rested[n], rested[n - 5], `中国: the same kind rests every fifth day (day ${n})`);
        assertEqual(new Set(rested.slice(n - 5, n)).size, 5, `中国: every kind rests once in five days (day ${n})`);
      }
      // A map of 中国 without Chinese names (the app's fallback) asks as the World does.
      same(dailyOrder(false, DAILY_ORDER_FROM), ['outline', 'capital', 'population', 'area', 'location'], 'no Chinese names: the World’s order');
    },
  },
  {
    name: 'Three years from the set day keep every rule, and no rule ever has to give way: no place twice in 14 days, no question twice in three months and one small place or territory a week (World); no place two days running and a question four weeks apart (中国)',
    run: () => {
      same(DRAW_RULES, { world: { placeDays: 14, questionDays: 92, rationDays: 7 }, china: { placeDays: 2, questionDays: 28, rationDays: 0 } }, 'the rules');
      for (const scope of SCOPES) {
        const rules = DRAW_RULES[scope];
        const pool = drawPool(scope, real[scope].units);
        const all = dailyDays(scope, real[scope].units, shiftDay(DAILY_ORDER_FROM, THREE_YEARS - 1));
        const first = daysApart(all.from, DAILY_ORDER_FROM);
        assert(all.days.length - first >= THREE_YEARS, `${scope}: three years of days`);
        // The days of the first draw are remembered too: the first weeks don't repeat the weeks before them.
        const placeAt = new Map<string, number>();
        const questionAt = new Map<string, number>();
        let rationAt: number | null = null;
        const asked = new Set<string>();
        all.days.slice(0, first + THREE_YEARS).forEach((day, index) => {
          const name = shiftDay(all.from, index);
          const mine = index >= first;
          if (mine) {
            assertEqual(GAVE_WAY[all.gaveWay[index]], GAVE_WAY[KEPT_ALL], `${scope} ${name}: gave way on`);
            assertEqual(new Set(day.map(([, id]) => id)).size, 5, `${scope} ${name}: five different places`);
            assert(day.filter(([, id]) => pool.rationed.has(id)).length <= 1, `${scope} ${name}: two rationed places in a day`);
          }
          for (const [dimension, id] of day) {
            const unit = pool.byId.get(id);
            assert(unit, `${scope} ${name}: ${id} is no place`);
            if (!mine) continue;
            asked.add(id);
            assert(canAsk(dimension, unit), `${scope} ${name}: ${dimension} can't be asked about ${id}`);
            const placed = placeAt.get(id);
            assert(placed === undefined || index - placed >= rules.placeDays, `${scope} ${name}: ${id} again after ${index - (placed ?? 0)} days`);
            const questioned = questionAt.get(`${dimension}:${id}`);
            assert(questioned === undefined || index - questioned >= rules.questionDays, `${scope} ${name}: ${dimension} of ${id} again after ${index - (questioned ?? 0)} days`);
            if (pool.rationed.has(id)) assert(rationAt === null || index - rationAt >= rules.rationDays, `${scope} ${name}: a rationed place ${index - (rationAt ?? 0)} days after the last`);
          }
          for (const [dimension, id] of day) {
            placeAt.set(id, index);
            questionAt.set(`${dimension}:${id}`, index);
            if (pool.rationed.has(id)) rationAt = index;
          }
        });
        // The rules are not kept by leaving places out: nearly every place comes up (a few of the smallest may not).
        assert(asked.size >= real[scope].units.length - 6, `${scope}: only ${asked.size} of ${real[scope].units.length} places asked in three years`);
      }
    },
  },
  {
    name: 'The rationed places are the World’s 40 under 2,500 km² and four larger territories; a capital in the place’s own name is never asked',
    run: () => {
      const rationed = realWorld.units.filter((unit) => isRationed(unit, 'world'));
      assertEqual(rationed.length, 44, 'rationed');
      assertEqual(rationed.filter((unit) => unit.areaKm2.value < 2500).length, 40, 'under 2,500 km²');
      same(rationed.filter((unit) => unit.areaKm2.value >= 2500).map((unit) => unit.name).sort(), ['French Polynesia', 'Greenland', 'New Caledonia', 'Puerto Rico'], 'the four territories');
      assertEqual(realChina.units.filter((unit) => isRationed(unit, 'china')).length, 0, '中国 rations none');
      assertEqual(realWorld.units.filter((unit) => canAsk('capital', unit)).length, realWorld.units.filter((unit) => !capitalIsInName(unit)).length, 'the World’s capitals');
      // What 中国's four weeks rest on: 28 capitals asked four days in five, less five places from yesterday, leave one.
      assertEqual(realChina.units.filter((unit) => canAsk('capital', unit)).length, 28, '中国’s capitals that can be asked');
      assertEqual(realChina.units.filter((unit) => canAsk('chineseName', unit)).length, 34, 'every place of 中国 has a Chinese name');
    },
  },
  {
    name: 'When a map is too small to keep every rule the rules give way in a set order, the question rule first and the ration last, and the day still has five different places',
    run: () => {
      const day = DAILY_ORDER_FROM;
      const seed = dailySeed('world', day);
      const lands = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((id) => place(id));
      const drawn = (units: GeoUnitRecord[], before: (pool: ReturnType<typeof drawPool>) => [string, Asked[]][]) => {
        const pool = drawPool('world', units);
        const memory = newMemory();
        for (const [on, asked] of before(pool)) remember(memory, pool, on, asked);
        return drawDay(pool, day, seed, memory);
      };
      const different = (asked: Asked[]): number => new Set(asked.map(([, id]) => id)).size;
      // Nothing remembered: every rule kept.
      assertEqual(drawn(lands, () => []).gaveWay, KEPT_ALL, 'a first day');
      // Every outline asked three weeks ago: the place rule can be kept, the question rule can't.
      const outlines = drawn(lands, () => [[shiftDay(day, -21), lands.map((unit): Asked => ['outline', unit.id])]]);
      assertEqual(GAVE_WAY[outlines.gaveWay], 'the question rule', 'every outline asked lately');
      assertEqual(different(outlines.asked), 5, 'five places all the same');
      // Every place asked about yesterday: the place rule gives way too.
      const yesterday = drawn(lands, () => [[shiftDay(day, -1), lands.map((unit): Asked => ['area', unit.id])]]);
      assertEqual(GAVE_WAY[yesterday.gaveWay], 'the place rule', 'every place asked yesterday');
      assertEqual(different(yesterday.asked), 5, 'five places all the same');
      // Every place rationed, and the week's one already asked: the ration gives way, last.
      const small = lands.map((unit) => place(unit.id, { areaKm2: { value: 300, refDate: '' } }));
      const rationed = drawn(small, () => [[shiftDay(day, -30), [['area', 'A']]]]);
      assertEqual(GAVE_WAY[rationed.gaveWay], 'the ration', 'only rationed places, two in a day');
      assertEqual(different(rationed.asked), 5, 'five places all the same');
      // Two rationed places among six large ones: six days after one of them, the other can't be asked either.
      const mixed = [...lands.slice(0, 6), place('G', { areaKm2: { value: 300, refDate: '' } }), place('H', { areaKm2: { value: 300, refDate: '' } })];
      const afterOne = drawn(mixed, () => [[shiftDay(day, -6), [['area', 'G']]]]);
      assert(!afterOne.asked.some(([, id]) => id === 'G' || id === 'H'), 'a rationed place, six days after another');
      assertEqual(afterOne.gaveWay, KEPT_ALL, 'and no rule gave way for it');
      // Fewer places than questions (no real map): still an answer, never a failure.
      const three = drawn(lands.slice(0, 3), () => []);
      assertEqual(three.asked.length, 5, 'three places: five questions');
      assertEqual(GAVE_WAY[three.gaveWay], 'a place for each question', 'three places');
      same(drawDay(drawPool('world', []), day, seed, newMemory()).asked, [], 'no places: no questions');
      // A whole made-up map through the app's own door: five different places every day, the same on every device.
      for (let n = 0; n < 60; n += 1) {
        const on = shiftDay(day, n);
        const questions = buildDailyQuestions('world', lands, on);
        assertEqual(new Set(questions.map((q) => q.unit.id)).size, 5, `made-up map ${on}: five different places`);
        assertEqual(said(buildDailyQuestions('world', [...lands].reverse(), on)), said(questions), `made-up map ${on}: whatever the order of the places`);
      }
    },
  },
  {
    name: 'The list of days asked: every line reads back as written, names real places, starts at Daily #1 with no day missing, and was made with the places’ data as it is now',
    run: () => {
      const file = JSON.parse(fs.readFileSync(new URL('../../src/engine/dailyRecord.json', import.meta.url), 'utf8')) as Record<GeoScope, DailyRecord>;
      assertEqual(fs.readFileSync(new URL('../../src/engine/dailyRecord.json', import.meta.url), 'utf8'), recordText(file), 'the file is as the script writes it');
      for (const scope of SCOPES) {
        const list = DAILY_RECORD[scope];
        const pool = drawPool(scope, real[scope].units);
        assertEqual(list.from, DAILY_EPOCH, `${scope}: starts at Daily #1`);
        assert(list.days.length >= 1, `${scope}: no days listed`);
        // If this fails, a change to the places' data changed what the draw reads. Don't edit the list by hand:
        // run `git fetch origin && npx tsx scripts/build-daily-record.ts` and commit the file (README, "The Daily's questions").
        assertEqual(list.inputs, drawInputs(pool), `${scope}: the places’ data now draws differently from when the list was made. Run: git fetch origin && npx tsx scripts/build-daily-record.ts`);
        list.days.forEach((line, index) => {
          const day = shiftDay(list.from, index);
          const asked = readAsked(line);
          assert(asked && asked.length === 5, `${scope} ${day}: "${line}" is not five questions`);
          assertEqual(writeAsked(asked), line, `${scope} ${day}: reads back`);
          assertEqual(new Set(asked.map(([, id]) => id)).size, 5, `${scope} ${day}: five different places`);
          for (const [dimension, id] of asked) {
            const unit = pool.byId.get(id);
            assert(unit, `${scope} ${day}: ${id} is no place`);
            assert(canAsk(dimension, unit), `${scope} ${day}: ${dimension} can't be asked about ${id}`);
          }
          same(dailyDays(scope, real[scope].units, day).days[index], asked, `${scope} ${day}: the Daily is the listed one`);
        });
      }
      assertEqual(readAsked('oFRA xPER'), null, 'a kind that does not exist');
      assertEqual(readAsked(''), null, 'an empty line');
      same(readAsked('oFRA cPER pIND aCHL lKEN'), [['outline', 'FRA'], ['capital', 'PER'], ['population', 'IND'], ['area', 'CHL'], ['location', 'KEN']], 'a World day');
      same(readAsked('nCN-GD lCN-HK'), [['chineseName', 'CN-GD'], ['location', 'CN-HK']], '中国’s ids');
    },
  },
  {
    name: 'A listed day is read, never worked out again: the Daily follows the list even where the draw would choose otherwise, the days after it remember it, and a change to the places’ data changes only the days after the list',
    run: () => {
      const units = realWorld.units;
      const through = shiftDay(DAILY_ORDER_FROM, 20);
      const live = extendRecord('world', { list: emptyRecord(), units }, { list: emptyRecord(), units }, through).list;
      assertEqual(lastDayOf(live), through, 'listed through the day asked for');
      assertEqual(live.inputs, drawInputs(drawPool('world', units)), 'marked with the data it was made with');
      same(live.days.slice(0, DAILY_RECORD.world.days.length), DAILY_RECORD.world.days, 'the days already listed are the same days');
      // With the list or without, the same data draws the same days: the list only saves the working out.
      const without = dailyDays('world', units, shiftDay(through, 200), emptyRecord());
      const withList = dailyDays('world', units, shiftDay(through, 200), live);
      const until = daysApart(DAILY_EPOCH, shiftDay(through, 200)) + 1;
      same(withList.days.slice(0, until), without.days.slice(0, until), 'the list changes nothing while the data is the same');

      // The data changes: half the world's populations are out by ten times, so the draw's weights move.
      const changed = units.map((unit, index) => (index % 2 === 0 ? { ...unit, population: { ...unit.population, value: unit.population.value * 10 } } : unit));
      assert(drawInputs(drawPool('world', changed)) !== live.inputs, 'the changed data draws differently');
      const listed = daysApart(live.from, through);
      const after = dailyDays('world', changed, shiftDay(through, 200), live);
      same(after.days.slice(0, listed + 1), without.days.slice(0, listed + 1), 'every listed day is as it was asked');
      assert(JSON.stringify(after.days.slice(listed + 1, until)) !== JSON.stringify(without.days.slice(listed + 1, until)), 'the days after the list are drawn with the new data');
      // And those days still keep the rules against what was really asked before them.
      const placeAt = new Map<string, number>();
      after.days.slice(0, until).forEach((day, index) => {
        for (const [, id] of day) {
          const placed = placeAt.get(id);
          if (index > listed) assert(placed === undefined || index - placed >= DRAW_RULES.world.placeDays, `${shiftDay(after.from, index)}: ${id} again after ${index - (placed ?? 0)} days`);
        }
        for (const [, id] of day) placeAt.set(id, index);
        if (index > listed) assertEqual(after.gaveWay[index], KEPT_ALL, `${shiftDay(after.from, index)}: gave way`);
      });
      // Without the list the same change would have re-drawn the past.
      assert(JSON.stringify(dailyDays('world', changed, through, emptyRecord()).days.slice(daysApart(DAILY_EPOCH, DAILY_ORDER_FROM))) !== JSON.stringify(without.days.slice(daysApart(DAILY_EPOCH, DAILY_ORDER_FROM), listed + 1)), 'which is what the list is for');

      // A list that says otherwise than the draw would: the list wins, and tomorrow knows it.
      const madeUp = 'oFRA cPER pIND aCHL lKEN';
      const odd: DailyRecord = { ...live, days: [...live.days.slice(0, daysApart(live.from, DAILY_ORDER_FROM)), madeUp] };
      assertEqual(writeAsked(dailyDays('world', units, DAILY_ORDER_FROM, odd).days[daysApart(odd.from, DAILY_ORDER_FROM)]), madeUp, 'the listed day');
      for (let n = 1; n < DRAW_RULES.world.placeDays; n += 1) {
        const next = dailyDays('world', units, shiftDay(DAILY_ORDER_FROM, n), odd).days[daysApart(odd.from, DAILY_ORDER_FROM) + n];
        assert(!next.some(([, id]) => ['FRA', 'PER', 'IND', 'CHL', 'KEN'].includes(id)), `${n} days after the listed day: one of its places again`);
      }
      // A listed day naming a place this map hasn't (a made-up map in a test) is drawn instead.
      const strange: DailyRecord = { ...odd, days: [...odd.days.slice(0, -1), 'oXX1 cXX2 pXX3 aXX4 lXX5'] };
      assertEqual(writeAsked(dailyDays('world', units, DAILY_ORDER_FROM, strange).days[daysApart(odd.from, DAILY_ORDER_FROM)]), writeAsked(without.days[daysApart(without.from, DAILY_ORDER_FROM)]), 'places that do not exist: the draw’s own day');
    },
  },
  {
    name: 'Adding to the list: the live site’s data draws the week to come, this folder’s data marks the list and draws what follows; a day once listed never changes, and a list made from other data is refused',
    run: () => {
      assertEqual(WEEK_TO_COME, 7, 'a week for phones to take the new copy');
      for (const scope of SCOPES) {
        const units = real[scope].units;
        // Half the places now have a capital in their own name, which can't be asked.
        const changed = units.map((unit, index) => (index % 2 === 0 ? { ...unit, capitalPrimary: unit.name } : unit));
        const liveList = extendRecord(scope, { list: emptyRecord(), units }, { list: emptyRecord(), units }, '2027-02-01').list;
        // No change to the data: more days, the same ones first.
        const later = extendRecord(scope, { list: liveList, units }, { list: liveList, units }, '2027-03-01');
        assertEqual(later.dataChanged, false, `${scope}: the same data`);
        assertEqual(lastDayOf(later.list), '2027-03-01', `${scope}: through the day asked for`);
        same(later.list.days.slice(0, liveList.days.length), liveList.days, `${scope}: a day once listed never changes`);
        assertEqual(later.added, later.list.days.length - liveList.days.length, `${scope}: days added`);
        // Asked for fewer days than it has: none is dropped.
        assertEqual(extendRecord(scope, { list: liveList, units }, { list: later.list, units }, '2027-01-20').list.days.length, later.list.days.length, `${scope}: never shorter`);
        // This folder's data differs: the week to come is the live site's, the mark is this folder's.
        const moved = extendRecord(scope, { list: liveList, units }, { list: liveList, units: changed }, '2027-02-08');
        assertEqual(moved.dataChanged, true, `${scope}: the data differs`);
        same(moved.list.days, extendRecord(scope, { list: liveList, units }, { list: liveList, units }, '2027-02-08').list.days, `${scope}: the days are the live site’s`);
        assertEqual(moved.list.inputs, drawInputs(drawPool(scope, changed)), `${scope}: marked with this folder’s data`);
        // Run again a week later, the release still not out: it starts from the live site again.
        const again = extendRecord(scope, { list: liveList, units }, { list: moved.list, units: changed }, '2027-02-15');
        same(again.list.days.slice(0, moved.list.days.length), moved.list.days, `${scope}: again, the same days first`);
        assertEqual(lastDayOf(again.list), '2027-02-15', `${scope}: and a week more`);
        // A list here that the live site would not draw: refused, nothing written.
        const wrong: DailyRecord = { ...liveList, days: [...liveList.days.slice(0, -1), liveList.days[0]] };
        let refused = '';
        try {
          extendRecord(scope, { list: liveList, units }, { list: wrong, units }, '2027-02-08');
        } catch (error) {
          refused = String(error);
        }
        assert(/is listed here as/.test(refused), `${scope}: a list the live site would not draw: ${refused || 'accepted'}`);
        // A live list marked with other data than the live site has: refused too.
        refused = '';
        try {
          extendRecord(scope, { list: { ...liveList, inputs: 'other' }, units }, { list: liveList, units }, '2027-02-08');
        } catch (error) {
          refused = String(error);
        }
        assert(/was made with other data/.test(refused), `${scope}: a live list made with other data: ${refused || 'accepted'}`);
      }
    },
  },
  {
    name: 'What the draw reads of the places: a population, an area across 2,500 km², a capital in the place’s name or a place added change it; a shape, a point or a date don’t',
    run: () => {
      const units = realWorld.units;
      const base = drawInputs(drawPool('world', units));
      const withOne = (id: string, change: (unit: GeoUnitRecord) => GeoUnitRecord): string => drawInputs(drawPool('world', units.map((unit) => (unit.id === id ? change(unit) : unit))));
      assertEqual(drawInputs(drawPool('world', [...units].reverse())), base, 'the order of the places');
      assertEqual(withOne('FRA', (unit) => ({ ...unit, centroid: { lat: 1, lng: 1 }, geometry: { type: 'Polygon', coordinates: [] }, regionHint: 'x', aliases: ['x'] })), base, 'a shape, a point, a hint');
      assertEqual(withOne('FRA', (unit) => ({ ...unit, areaKm2: { value: unit.areaKm2.value + 5, refDate: '2030' } })), base, 'an area that stays on its side of 2,500 km²');
      assert(withOne('FRA', (unit) => ({ ...unit, population: { ...unit.population, value: unit.population.value + 1000 } })) !== base, 'a population');
      assert(withOne('FRA', (unit) => ({ ...unit, areaKm2: { ...unit.areaKm2, value: 2000 } })) !== base, 'an area across 2,500 km²');
      assert(withOne('FRA', (unit) => ({ ...unit, capitalPrimary: 'France City' })) !== base, 'a capital that is now in the name');
      assert(drawInputs(drawPool('world', [...units, place('ZZZ')])) !== base, 'a place added');
      assert(drawInputs(drawPool('world', units.slice(1))) !== base, 'a place removed');
      const china = realChina.units;
      assert(drawInputs(drawPool('china', china.map((unit) => (unit.id === 'CN-GD' ? { ...unit, nameLocal: '' } : unit)))) !== drawInputs(drawPool('china', china)), 'a Chinese name removed');
      assertEqual(drawInputs(drawPool('china', china.map((unit) => ({ ...unit, population: { ...unit.population, value: 1 } })))), drawInputs(drawPool('china', china)), '中国’s populations, which its draw does not weigh');
    },
  },
  {
    name: 'The draw’s number is 2, and the server asks for it only from the set day: until then no copy is behind',
    run: () => {
      assertEqual(DAILY_DRAW, 2, 'the number every copy with these rules sends');
      assertEqual(drawNeededOn(shiftDay(DAILY_ORDER_FROM, -1)), 1, 'the day before the set day');
      assertEqual(drawNeededOn(DAILY_ORDER_FROM), 2, 'the set day');
      assertEqual(drawNeededOn('2030-01-01'), 2, 'ever after');
      assertEqual(drawNeededOn(DAILY_EPOCH), 1, 'Daily #1');
    },
  },
];
