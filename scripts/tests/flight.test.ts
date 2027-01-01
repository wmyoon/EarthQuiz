// Capital Flight (src/engine/flight.ts): the pool, the levels, the fairness rules and the scoring WM approved with the
// sample questions on 21 Dec 2026. Run by scripts/run-tests.ts.
import {
  answerHasCompany,
  buildFlightGame,
  CLEAR_GAP_KM,
  CLEAR_RATIO,
  flightAnswerScore,
  flightMax,
  flightPool,
  FlightQuestion,
  FLIGHT_LEVEL_LABEL,
  FLIGHT_LEVEL_LINE,
  FLIGHT_LEVELS,
  FLIGHT_MARK_POINTS,
  FLIGHT_MARKS,
  FLIGHT_QUESTIONS,
  flightBestKey,
  flightBestKeyBefore,
  FlightLevel,
  flightLevelIn,
  flightPickPoints,
  GLOBE_MARKS,
  LEVEL_MARKS,
  QUESTION_MARKS,
  questionMarks,
  hasClearWinner,
  isFlightAnswer,
  levelOfDistances,
  replaceFlightQuestion,
  scoreFlight,
  TERRITORIES,
  turnBetween,
  HARD_MIN_TURN,
  HARD_MIN_SPREAD,
} from '../../src/engine/flight.ts';
import { chineseCapital } from '../../src/engine/capitals.ts';
import { scoreBand } from '../../src/engine/scoring.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { haversineDistanceKm } from '../../src/lib/geo.ts';
import { TestCase, assertEqual, assert, factsFile } from './harness.ts';

const pools = {
  world: flightPool('world', lightUnitsFromFacts(factsFile('world'))),
  china: flightPool('china', lightUnitsFromFacts(factsFile('china'))),
};
const GAMES = 400;
const gamesOf = (scope: 'world' | 'china', level: FlightLevel): FlightQuestion[][] =>
  Array.from({ length: GAMES }, (_, i) => buildFlightGame(scope, pools[scope], 1000 + i, level));
/** The mixed game that was played until a level was chosen for all five (26 Dec 2026): its questions carry no marks of their own. */
const MIXED: Record<'world' | 'china', FlightLevel[]> = { world: ['easy', 'easy', 'medium', 'medium', 'hard'], china: ['medium', 'medium', 'medium', 'hard', 'hard'] };

/** A question as WM saw it in the samples: choices as [capital, km], the answer first. `marks`: its own, in a game of one level. */
const sampleQuestion = (level: FlightQuestion['level'], choices: Array<[string, number]>, marks?: number): FlightQuestion => ({
  level,
  ...(marks === undefined ? {} : { marks }),
  from: { id: 'X', capital: 'Given' },
  choices: choices.map(([capital, km]) => ({ id: capital, capital, km })),
  answerId: choices[0][0],
});

export const flightTests: TestCase[] = [
  {
    name: 'Capital Flight: World has 173 countries, no territories, no micro-states but three; China all 34 places, Taipei included',
    run: () => {
      assertEqual(pools.world.length, 173, 'World countries');
      assert(!pools.world.some((c) => TERRITORIES.has(c.id)), 'no territory');
      // Micro-states are left out, as in Size Off (WM, 21 Dec 2026): the Caribbean's small islands among them...
      for (const id of ['NRU', 'SMR', 'LCA', 'GRD', 'BRB', 'ATG', 'VCT', 'KNA', 'DMA', 'MLT']) {
        assert(!pools.world.some((c) => c.id === id), `${id} is a micro-state`);
      }
      // ...except the three WM kept.
      for (const capital of ['Singapore', 'Monaco', 'Manama']) assert(pools.world.some((c) => c.capital === capital), `${capital} kept`);
      assert(pools.world.some((c) => c.id === 'XKX'), 'Kosovo is a country here');
      assertEqual(pools.china.length, 34, 'China places');
      assert(pools.china.some((c) => c.capital === 'Taipei'), 'Taipei');
      const capital = (id: string) => pools.world.find((c) => c.id === id)!.capital;
      assertEqual(capital('ZAF'), 'Pretoria', 'the main capital only');
      assertEqual(capital('BOL'), 'La Paz', 'the main capital only');
      // Every country has a UN subregion, Kosovo and the island states included.
      const continents = new Set(['Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'Seven seas (open ocean)']); // South America is also a subregion
      const unplaced = pools.world.filter((c) => continents.has(c.region)).map((c) => c.id);
      assertEqual(unplaced.join(), '', 'countries with no subregion');
      assertEqual(new Set(pools.world.map((c) => c.region)).size, 21, 'subregions (all of Micronesia is micro-states)');
      assert(pools.china.some((c) => c.id === 'CN-MO'), 'Macau stays in China, as in Size Off');
    },
  },
  {
    name: "Capital Flight: in China each capital has its own name in Chinese, not its province's",
    run: () => {
      const units = lightUnitsFromFacts(factsFile('china'));
      const chinese = (id: string) => chineseCapital(units.find((unit) => unit.id === id)!);
      assertEqual(chinese('CN-JL'), '长春', 'Changchun, not Jilin');
      assertEqual(chinese('CN-HA'), '郑州', 'Zhengzhou, not Henan');
      assertEqual(chinese('CN-NM'), '呼和浩特', 'Hohhot, past its other name in English letters');
      assertEqual(chinese('CN-TW'), '台北', 'Taipei, in simplified characters');
      assertEqual(pools.china.filter((c) => !chinese(c.id)).map((c) => c.capital).join(), '', 'capitals with no Chinese name');
      // Only the six places that are a city themselves share its name.
      const shared = units.filter((unit) => unit.nameLocal?.startsWith(chineseCapital(unit)!)).map((unit) => unit.id);
      assertEqual(shared.sort().join(), 'CN-BJ,CN-CQ,CN-HK,CN-MO,CN-SH,CN-TJ', 'places with the name of their capital');
    },
  },
  {
    name: "Capital Flight: the levels and the clear winner, as in WM's samples",
    run: () => {
      // Easy: one capital far beyond three near ones (Paris: Tokyo, Madrid, London, Brussels).
      assertEqual(levelOfDistances([9713, 1053, 343, 264]), 'easy', 'Paris');
      // Medium: Berlin (Madrid ×2.1), Nairobi (Cairo ×1.8).
      assertEqual(levelOfDistances([1868, 877, 811, 517]), 'medium', 'Berlin');
      assertEqual(levelOfDistances([3534, 1944, 1167, 505]), 'medium', 'Nairobi');
      // Hard (WM, 21 Dec 2026): Tunis (Luxembourg ×1.21, Zagreb at 76% of it); Tokyo (Buenos Aires only ×1.19, but
      // 2,878 km further).
      assertEqual(levelOfDistances([1461, 1203, 1147, 1112]), 'hard', 'Tunis');
      assertEqual(levelOfDistances([18370, 15492, 13503, 10763]), 'hard', 'Tokyo: further by more than 1,000 km');
      // No longer hard: Moscow (Madrid ×1.38: too clear), Mbabane (Pretoria, 298 km, ruled out at a glance).
      assertEqual(levelOfDistances([3440, 2501, 2464, 1795]), null, 'Moscow');
      assertEqual(levelOfDistances([3770, 2977, 2709, 298]), null, 'Mbabane');
      // Rejected: too close to call (London: Tokyo against Pretoria, ×1.06 and 533 km; Nairobi: Cairo against Abuja).
      assertEqual(levelOfDistances([9559, 9026, 8929, 8792]), null, 'London');
      assertEqual(levelOfDistances([3534, 3447, 3080, 2873]), null, 'Nairobi');
      assert(hasClearWinner([1200, 1000]) && !hasClearWinner([1190, 1000]), `×${CLEAR_RATIO}`);
      assert(hasClearWinner([16000, 15000]) && !hasClearWinner([15990, 15000]), `${CLEAR_GAP_KM} km`);
    },
  },
  {
    name: 'Capital Flight: the answer is never the only capital from its part of the world (Lima: Washington among Latin Americans)',
    run: () => {
      const capital = (id: string) => pools.world.find((c) => c.id === id)!;
      // WM, 21 Dec 2026: from Lima, Washington D.C. stands out among Mexico City, Buenos Aires and Caracas.
      assert(!answerHasCompany(capital('USA'), [capital('MEX'), capital('ARG'), capital('VEN')]), 'Washington alone');
      assert(answerHasCompany(capital('USA'), [capital('CAN'), capital('ARG'), capital('VEN')]), 'Washington with Ottawa');
      // New Delhi among South-East Asian capitals, though all are in Asia.
      assert(!answerHasCompany(capital('IND'), [capital('MYS'), capital('VNM'), capital('KHM')]), 'New Delhi alone');
    },
  },
  {
    name: 'Capital Flight: a game is five questions at the level chosen, each worth 20 (WM, 26 Dec 2026); China has no easy level',
    run: () => {
      assertEqual(FLIGHT_LEVELS.world.join(), 'easy,medium,hard', 'World: the levels to choose from');
      // China: no easy level, where the answer was nearly always Urumqi, Lhasa or Harbin (WM, 23 Dec 2026).
      assertEqual(FLIGHT_LEVELS.china.join(), 'medium,hard', 'China: the levels to choose from');
      // Easy, Normal and Hard to a player, as in every game; `medium` in the code and the records is the World's
      // Normal, and it alone has no line (WM, 26 Dec 2026). China's two are its Easy and Normal (WM, 28 Dec 2026),
      // so "only just furthest" is Normal there and Hard in the World.
      assertEqual(FLIGHT_LEVELS.world.map((level) => FLIGHT_LEVEL_LABEL.world[level]).join(), 'Easy,Normal,Hard', 'their names, in the World');
      assertEqual(FLIGHT_LEVELS.china.map((level) => FLIGHT_LEVEL_LABEL.china[level]).join(), 'Easy,Normal', 'and in China');
      assertEqual(
        FLIGHT_LEVELS.china.map((level) => FLIGHT_LEVEL_LINE[level] ?? '(none)').join(' | '),
        '(none) | One capital is only just furthest.',
        'China’s lines go with their questions',
      );
      assertEqual(
        FLIGHT_LEVELS.world.map((level) => FLIGHT_LEVEL_LINE[level] ?? '(none)').join(' | '),
        'One capital is furthest by a long way. | (none) | One capital is only just furthest.',
        'and what each asks',
      );
      assertEqual(QUESTION_MARKS, 20, 'a question');
      assertEqual(QUESTION_MARKS * FLIGHT_QUESTIONS, FLIGHT_MARKS, 'five of them');
      // A level that a map hasn't got (China's easy, or nothing saved) is its first.
      assertEqual(flightLevelIn('china', 'easy'), 'medium', 'China has no easy level');
      assertEqual(flightLevelIn('world', undefined), 'easy', 'the World starts at Easy');
      assertEqual(flightLevelIn('world', 'hard'), 'hard', 'a level it has is kept');
      // A best for each level, afresh since the globe was hidden (WM, 28 Dec 2026): under a new name, and the ones
      // made with the globe in view stay where they were, read only to tell whether the game has been played.
      assertEqual(flightBestKey('world', 'medium'), 'marks:flight2:world:medium', 'the World’s Normal');
      assertEqual(flightBestKey('world', 'easy'), 'marks:flight2:world:easy', 'Easy');
      assertEqual(flightBestKey('china', 'hard'), 'marks:flight2:china:hard', 'China’s Normal');
      assertEqual(flightBestKeyBefore('world', 'medium'), 'marks:flight:world', 'before: the middle one’s was the game’s first');
      assertEqual(flightBestKeyBefore('china', 'hard'), 'marks:flight:china:hard', 'before, in China');
      for (const scope of ['world', 'china'] as const) {
        for (const level of FLIGHT_LEVELS[scope]) assert(flightBestKey(scope, level) !== flightBestKeyBefore(scope, level), `${scope} ${level}: never the old best’s name`);
      }
      for (const scope of ['world', 'china'] as const) {
        for (const level of FLIGHT_LEVELS[scope]) {
          const game = buildFlightGame(scope, pools[scope], 1, level);
          assertEqual(game.length, FLIGHT_QUESTIONS, `${scope} ${level}: five questions`);
          assertEqual(flightMax(scope, game) / FLIGHT_MARK_POINTS, FLIGHT_MARKS, `${scope} ${level}: a perfect game is 100`);
          for (const question of game) {
            assertEqual(question.level, level, `${scope} ${level}: every question`);
            assertEqual(questionMarks(scope, question), QUESTION_MARKS, `${scope} ${level}: worth 20`);
            assertEqual(scoreFlight(scope, question, question.answerId), QUESTION_MARKS * FLIGHT_MARK_POINTS, `${scope} ${level}: a right answer`);
            for (const choice of question.choices) {
              if (choice.id === question.answerId) continue;
              const marks = scoreFlight(scope, question, choice.id) / FLIGHT_MARK_POINTS;
              assert(Number.isInteger(marks) && marks >= 0 && marks <= QUESTION_MARKS / 2, `${scope} ${level}: ${choice.capital} scores ${marks} of ${QUESTION_MARKS}`);
            }
          }
        }
      }
      // The same question at any level: worth the same, and part credit by how far the pick was.
      const berlin = sampleQuestion('hard', [['Madrid', 1868], ['Paris', 877], ['Stockholm', 811], ['Warsaw', 517]], QUESTION_MARKS);
      assertEqual(scoreFlight('world', berlin, 'Madrid'), 1000, 'right');
      assertEqual(scoreFlight('china', berlin, 'Madrid'), 1000, 'right, in China as in the World');
      assertEqual(scoreFlight('world', berlin, 'Paris'), 150, 'Paris');
      assertEqual(scoreFlight('world', berlin, 'Warsaw'), 0, 'the nearest earns nothing');
    },
  },
  {
    name: 'Capital Flight: showing the globe takes 10 marks off what the pick earns, and never below nothing (WM, 28 Dec 2026)',
    run: () => {
      assertEqual(GLOBE_MARKS, 10, 'what the button says');
      const berlin = sampleQuestion('medium', [['Madrid', 1868], ['Paris', 877], ['Stockholm', 811], ['Warsaw', 517]], QUESTION_MARKS);
      assertEqual(scoreFlight('world', berlin, 'Madrid', true) / FLIGHT_MARK_POINTS, 10, 'a correct answer: 10 of 20');
      assertEqual(scoreFlight('world', berlin, 'Madrid', false) / FLIGHT_MARK_POINTS, 20, 'with the globe hidden: all 20');
      // A wrong pick earns half the marks at most, so with the globe it earns none.
      const wellington = sampleQuestion('hard', [['Madrid', 19855], ['London', 18813], ['Cairo', 16504], ['Tokyo', 9257]], QUESTION_MARKS);
      assertEqual(flightPickPoints('world', wellington, 'London') / FLIGHT_MARK_POINTS, 9, 'a near miss earns 9');
      assertEqual(scoreFlight('world', wellington, 'London', true), 0, 'and nothing with the globe shown');
      for (const scope of ['world', 'china'] as const) {
        for (const level of FLIGHT_LEVELS[scope]) {
          for (const question of buildFlightGame(scope, pools[scope], 7, level)) {
            for (const choice of question.choices) {
              const shown = scoreFlight(scope, question, choice.id, true);
              assertEqual(shown, choice.id === question.answerId ? (QUESTION_MARKS - GLOBE_MARKS) * FLIGHT_MARK_POINTS : 0, `${scope} ${level}: ${choice.capital} with the globe`);
              assertEqual(scoreFlight(scope, question, choice.id), flightPickPoints(scope, question, choice.id), `${scope} ${level}: ${choice.capital} without it`);
            }
          }
        }
      }
      // A correct answer with the globe is half the question's marks: silver, where one without is gold.
      assertEqual(scoreBand(flightAnswerScore('world', berlin, scoreFlight('world', berlin, 'Madrid', true))), 'good', 'silver');
      assertEqual(scoreBand(flightAnswerScore('world', berlin, scoreFlight('world', berlin, 'Madrid'))), 'great', 'gold');
    },
  },
  {
    name: "Capital Flight: a game begun before a level was chosen is marked by each question's level, and part credit by how far a wrong pick was (WM's samples)",
    run: () => {
      const berlin = sampleQuestion('medium', [['Madrid', 1868], ['Paris', 877], ['Stockholm', 811], ['Warsaw', 517]]);
      assertEqual(scoreFlight('world', berlin, 'Madrid'), 1000, 'right, medium');
      // Part credit is rounded to 50, a whole mark of this game (WM, 22 Dec 2026): 133 and 109 before rounding.
      assertEqual(scoreFlight('world', berlin, 'Paris'), 150, 'Paris');
      assertEqual(scoreFlight('world', berlin, 'Stockholm'), 100, 'Stockholm');
      assertEqual(scoreFlight('world', berlin, 'Warsaw'), 0, 'the nearest earns nothing');
      const wellington = sampleQuestion('hard', [['Madrid', 19855], ['London', 18814], ['Cairo', 16523], ['Washington D.C.', 14083]]);
      assertEqual(scoreFlight('world', wellington, 'Madrid'), 2000, 'right, hard');
      assertEqual(scoreFlight('world', wellington, 'London'), 800, 'London');
      assertEqual(scoreFlight('world', wellington, 'Cairo'), 400, 'Cairo');
      const canberra = sampleQuestion('easy', [['London', 16981], ['Suva', 3458], ['Port Moresby', 2880], ['Wellington', 2327]]);
      assertEqual(scoreFlight('world', canberra, 'London'), 500, 'right, easy');
      assertEqual(scoreFlight('world', canberra, 'Suva'), 0, 'Suva: under half a mark');
      assert(isFlightAnswer(canberra, 'London') && !isFlightAnswer(canberra, 'Suva'), 'the answer');
      assertEqual(scoreFlight('world', canberra, 'Nowhere'), 0, 'not a choice');
    },
  },
  {
    name: 'Capital Flight: a game begun before a level was chosen was out of 100 marks in World and in China alike (WM, 23 Dec 2026), and still is',
    run: () => {
      for (const scope of ['world', 'china'] as const) {
        // The marks of the five questions that were asked add up to 100 exactly.
        assertEqual(flightMax(scope, MIXED[scope].map((level) => ({ level }))) / FLIGHT_MARK_POINTS, FLIGHT_MARKS, `${scope}: the five questions' marks`);
        for (const level of ['easy', 'medium', 'hard'] as const) {
          assert(Number.isInteger(LEVEL_MARKS[scope][level]) && LEVEL_MARKS[scope][level] > 0, `${scope} ${level}: a whole number of marks`);
          assertEqual(questionMarks(scope, { level }), LEVEL_MARKS[scope][level], `${scope} ${level}: a question with no marks of its own has its level's`);
        }
      }
      assertEqual(JSON.stringify(LEVEL_MARKS.world), '{"easy":10,"medium":20,"hard":40}', 'World: 10, 20, 40');
      assertEqual(JSON.stringify(LEVEL_MARKS.china), '{"easy":7,"medium":14,"hard":29}', 'China: 14 and 29 (and 7, for a game older still)');
      // A China game older still (two easy, two medium, one hard) is out of what its own questions are worth.
      assertEqual(flightMax('china', MIXED.world.map((level) => ({ level }))) / FLIGHT_MARK_POINTS, 7 + 7 + 14 + 14 + 29, 'by the game itself');
      // A wrong pick in such a game never passes half the question's marks: half of China's 29 is 14.5, so 14 at most.
      const hard = sampleQuestion('hard', [['A', 2000], ['B', 1999], ['C', 1500], ['D', 1000]]);
      assertEqual(scoreFlight('china', hard, 'A') / FLIGHT_MARK_POINTS, 29, 'China, hard, right');
      assertEqual(scoreFlight('china', hard, 'B') / FLIGHT_MARK_POINTS, 14, 'China, hard, the nearest miss');
    },
  },
  {
    name: 'Capital Flight: every game keeps every rule (400 games at each level the World and China offer)',
    run: () => {
      for (const [scope, level] of (['world', 'china'] as const).flatMap((s) => FLIGHT_LEVELS[s].map((l) => [s, l] as const))) {
        const byId = new Map(pools[scope].map((c) => [c.id, c]));
        for (const [g, game] of gamesOf(scope, level).entries()) {
          const where = `${scope} ${level} game ${g}`;
          assertEqual(game.map((q) => q.level).join(), Array(FLIGHT_QUESTIONS).fill(level).join(), `${where}: all five at the level`);
          const froms = game.map((q) => q.from.id);
          const answers = game.map((q) => q.answerId);
          assertEqual(new Set(froms).size, 5, `${where}: no given capital twice`);
          assertEqual(new Set(answers).size, 5, `${where}: no answer twice`);
          for (const q of game) {
            const ids = q.choices.map((c) => c.id);
            assertEqual(new Set(ids).size, 4, `${where}: four different choices`);
            assert(!ids.includes(q.from.id), `${where}: the given capital isn't a choice`);
            assert(!(ids.includes('CN-HK') && ids.includes('CN-MO')) && !([q.from.id, ...ids].includes('CN-HK') && [q.from.id, ...ids].includes('CN-MO')), `${where}: Hong Kong and Macau apart`);
            const from = byId.get(q.from.id)!;
            for (const c of q.choices) {
              assertEqual(c.km, Math.round(haversineDistanceKm(from.point, byId.get(c.id)!.point)), `${where}: ${c.id} distance`);
              assertEqual(c.capital, byId.get(c.id)!.capital, `${where}: ${c.id} capital`);
            }
            const furthest = q.choices.reduce((a, b) => (b.km > a.km ? b : a));
            assertEqual(q.answerId, furthest.id, `${where}: the answer is the furthest`);
            assertEqual(levelOfDistances(q.choices.map((c) => c.km)), q.level, `${where}: ${q.from.capital} is ${q.level}`);
            if (q.level === 'hard') {
              const [first, second] = [...q.choices].sort((a, b) => b.km - a.km);
              const turn = turnBetween(from.point, byId.get(first.id)!.point, byId.get(second.id)!.point);
              assert(turn >= HARD_MIN_TURN, `${where}: ${first.capital} and ${second.capital} only ${Math.round(turn)}° apart`);
              // No two choices in about the same direction (WM, 21 Dec 2026).
              for (const [i, a] of q.choices.entries()) {
                for (const b of q.choices.slice(i + 1)) {
                  const spread = turnBetween(from.point, byId.get(a.id)!.point, byId.get(b.id)!.point);
                  assert(spread >= HARD_MIN_SPREAD, `${where}: ${a.capital} and ${b.capital} only ${Math.round(spread)}° apart`);
                }
              }
            }
            if (scope === 'world' && q.level !== 'easy') {
              const answer = byId.get(q.answerId)!;
              const others = q.choices.filter((c) => c.id !== q.answerId).map((c) => byId.get(c.id)!);
              assert(answerHasCompany(answer, others), `${where}: ${answer.capital} is the odd one out`);
            }
          }
        }
      }
    },
  },
  {
    name: 'Capital Flight: the same seed gives the same game, choices are shuffled, and games vary',
    run: () => {
      for (const [scope, level] of (['world', 'china'] as const).flatMap((s) => FLIGHT_LEVELS[s].map((l) => [s, l] as const))) {
        assertEqual(JSON.stringify(buildFlightGame(scope, pools[scope], 7, level)), JSON.stringify(buildFlightGame(scope, pools[scope], 7, level)), `${scope} ${level}: repeatable`);
        const games = gamesOf(scope, level);
        const questions = games.flat();
        // The answer isn't always in the same place among the choices.
        const slots = new Set(questions.map((q) => q.choices.findIndex((c) => c.id === q.answerId)));
        assertEqual(slots.size, 4, `${scope}: the answer can be any of the four`);
        // Plenty of different questions (the same given capital and the same four choices count as one), and most
        // capitals turn up as the given one. A game of hard questions alone has fewer to draw on than the game that
        // mixed the levels had, in China above all (34 capitals): of 2,000 questions about 1,460 differ in the World
        // and about 1,000 in China, measured on 26 Dec 2026 and reported to WM. These floors hold it there.
        const [least, given] = level === 'hard' ? (scope === 'china' ? [0.45, 0.85] : [0.7, 0.8]) : [0.8, 0.9];
        const distinct = new Set(questions.map((q) => `${q.from.id}>${q.choices.map((c) => c.id).sort().join()}`)).size;
        assert(distinct > questions.length * least, `${scope} ${level}: ${distinct} different questions in ${questions.length}`);
        const givens = new Set(questions.map((q) => q.from.id)).size;
        assert(givens >= pools[scope].length * given, `${scope} ${level}: ${givens} of ${pools[scope].length} capitals given`);
      }
    },
  },
  {
    name: 'Capital Flight: a question left unanswered is replaced by a new one of the same level, with nothing repeated',
    run: () => {
      for (const [scope, level] of (['world', 'china'] as const).flatMap((s) => FLIGHT_LEVELS[s].map((l) => [s, l] as const))) {
        for (let seed = 1; seed <= 40; seed += 1) {
          const game = buildFlightGame(scope, pools[scope], seed, level);
          const index = seed % game.length;
          const next = replaceFlightQuestion(scope, pools[scope], game, index, seed + 999);
          assertEqual(next.length, game.length, `${scope} ${seed}: five questions`);
          next.forEach((q, i) => {
            if (i !== index) assertEqual(JSON.stringify(q), JSON.stringify(game[i]), `${scope} ${seed}: question ${i + 1} kept`);
          });
          const fresh = next[index];
          assertEqual(fresh.level, game[index].level, `${scope} ${seed}: same level`);
          assertEqual(fresh.marks, QUESTION_MARKS, `${scope} ${seed}: same marks`);
          assert(!game.some((q) => q.from.id === fresh.from.id), `${scope} ${seed}: a new given city`);
          assert(!game.some((q) => q.answerId === fresh.answerId), `${scope} ${seed}: a new answer`);
          assertEqual(new Set(next.map((q) => q.from.id)).size, 5, `${scope} ${seed}: no given city twice`);
          assertEqual(new Set(next.map((q) => q.answerId)).size, 5, `${scope} ${seed}: no answer twice`);
        }
      }
    },
  },
  {
    name: 'Capital Flight: for XP, a right answer counts as great at every level, part credit as less',
    run: () => {
      const question = (level: 'easy' | 'medium' | 'hard'): FlightQuestion => ({ level, from: { id: 'A', capital: 'A' }, choices: [], answerId: 'B' });
      assertEqual(flightAnswerScore('world', question('easy'), 500), 5000, 'easy, right');
      assertEqual(flightAnswerScore('world', question('hard'), 2000), 5000, 'hard, right');
      assertEqual(flightAnswerScore('world', question('medium'), 500), 2500, 'medium, the most part credit');
      assertEqual(flightAnswerScore('world', question('hard'), 0), 0, 'the nearest');
      // China's own marks: a right answer is still gold, and half a medium question's 14 is still silver.
      assertEqual(flightAnswerScore('china', question('medium'), 700), 5000, 'China, medium, right');
      assertEqual(flightAnswerScore('china', question('hard'), 1450), 5000, 'China, hard, right');
      assertEqual(flightAnswerScore('china', question('medium'), 350), 2500, 'China, medium, the most part credit');
      // In a game of one level a question is worth 20 at any level: 1,000 points is gold.
      for (const level of ['easy', 'medium', 'hard'] as const) {
        assertEqual(flightAnswerScore('world', { ...question(level), marks: QUESTION_MARKS }, 1000), 5000, `${level}, worth 20, right`);
        assertEqual(flightAnswerScore('china', { ...question(level), marks: QUESTION_MARKS }, 500), 2500, `${level}, worth 20, the most part credit`);
      }
    },
  },
];
