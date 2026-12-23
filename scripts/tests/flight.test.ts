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
  FLIGHT_MARK_POINTS,
  FLIGHT_MARKS,
  GAME_LEVELS,
  LEVEL_MARKS,
  levelPoints,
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
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { haversineDistanceKm } from '../../src/lib/geo.ts';
import { TestCase, assertEqual, assert, factsFile } from './harness.ts';

const pools = {
  world: flightPool('world', lightUnitsFromFacts(factsFile('world'))),
  china: flightPool('china', lightUnitsFromFacts(factsFile('china'))),
};
const GAMES = 400;
const gamesOf = (scope: 'world' | 'china'): FlightQuestion[][] =>
  Array.from({ length: GAMES }, (_, i) => buildFlightGame(scope, pools[scope], 1000 + i));

/** A question as WM saw it in the samples: choices as [capital, km], the answer first. */
const sampleQuestion = (level: FlightQuestion['level'], choices: Array<[string, number]>): FlightQuestion => ({
  level,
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
    name: "Capital Flight: scoring by level, and part credit by how far a wrong pick was (WM's samples)",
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
      // Two easy, two medium, then one hard, and still 5,000 for a perfect game (WM, 21 Dec 2026).
      assertEqual(GAME_LEVELS.world.join(), 'easy,easy,medium,medium,hard', 'World: the levels in order');
      assertEqual(GAME_LEVELS.world.reduce((sum, level) => sum + levelPoints('world', level), 0), 5000, 'World: a perfect game');
      // China: no easy ones, where the answer was nearly always Urumqi, Lhasa or Harbin (WM, 23 Dec 2026).
      assertEqual(GAME_LEVELS.china.join(), 'medium,medium,medium,hard,hard', 'China: the levels in order');
    },
  },
  {
    name: 'Capital Flight: a game is out of 100 marks in World and in China alike (WM, 23 Dec 2026: China’s is scaled to 100, not left at 140)',
    run: () => {
      for (const scope of ['world', 'china'] as const) {
        // The marks of the five questions asked add up to 100 exactly, so what each answer shows adds up to the total.
        assertEqual(GAME_LEVELS[scope].reduce((sum, level) => sum + LEVEL_MARKS[scope][level], 0), FLIGHT_MARKS, `${scope}: the five questions' marks`);
        assertEqual(flightMax(scope, buildFlightGame(scope, pools[scope], 1)) / FLIGHT_MARK_POINTS, FLIGHT_MARKS, `${scope}: a perfect game`);
        for (const level of ['easy', 'medium', 'hard'] as const) {
          assert(Number.isInteger(LEVEL_MARKS[scope][level]) && LEVEL_MARKS[scope][level] > 0, `${scope} ${level}: a whole number of marks`);
          assertEqual(levelPoints(scope, level), LEVEL_MARKS[scope][level] * 50, `${scope} ${level}: 50 points a mark`);
        }
      }
      assertEqual(JSON.stringify(LEVEL_MARKS.world), '{"easy":10,"medium":20,"hard":40}', 'World: 10, 20, 40');
      // China's medium and hard are the World's 20 and 40 scaled by 100/140 and rounded: 14.3 and 28.6.
      assertEqual(LEVEL_MARKS.china.medium, Math.round((20 * 100) / 140), 'China: a medium question');
      assertEqual(LEVEL_MARKS.china.hard, Math.round((40 * 100) / 140), 'China: a hard question');
      // A China game begun before its levels changed (two easy, two medium, one hard) is out of what its own questions are worth.
      assertEqual(flightMax('china', GAME_LEVELS.world.map((level) => ({ level }))) / FLIGHT_MARK_POINTS, 7 + 7 + 14 + 14 + 29, 'by the game itself');
      // Every answer in China is a whole number of marks too, and a wrong pick never passes half the question's.
      for (let seed = 1; seed <= 200; seed += 1) {
        for (const question of buildFlightGame('china', pools.china, seed)) {
          const worth = LEVEL_MARKS.china[question.level];
          assertEqual(scoreFlight('china', question, question.answerId), worth * FLIGHT_MARK_POINTS, `China ${seed}: a right answer`);
          for (const choice of question.choices) {
            if (choice.id === question.answerId) continue;
            const marks = scoreFlight('china', question, choice.id) / FLIGHT_MARK_POINTS;
            assert(Number.isInteger(marks) && marks >= 0 && marks <= worth / 2, `China ${seed}: ${choice.capital} scores ${marks} of ${worth}`);
          }
        }
      }
    },
  },
  {
    name: 'Capital Flight: every game keeps every rule (400 games each for World and China)',
    run: () => {
      for (const scope of ['world', 'china'] as const) {
        const byId = new Map(pools[scope].map((c) => [c.id, c]));
        for (const [g, game] of gamesOf(scope).entries()) {
          const where = `${scope} game ${g}`;
          assertEqual(game.map((q) => q.level).join(), GAME_LEVELS[scope].join(), `${where}: the levels in order`);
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
      for (const scope of ['world', 'china'] as const) {
        assertEqual(JSON.stringify(buildFlightGame(scope, pools[scope], 7)), JSON.stringify(buildFlightGame(scope, pools[scope], 7)), `${scope}: repeatable`);
        const games = gamesOf(scope);
        const questions = games.flat();
        // The answer isn't always in the same place among the choices.
        const slots = new Set(questions.map((q) => q.choices.findIndex((c) => c.id === q.answerId)));
        assertEqual(slots.size, 4, `${scope}: the answer can be any of the four`);
        // Plenty of different questions (the same given capital and the same four choices count as one), and most
        // capitals turn up as the given one.
        const distinct = new Set(questions.map((q) => `${q.from.id}>${q.choices.map((c) => c.id).sort().join()}`)).size;
        assert(distinct > questions.length * 0.8, `${scope}: ${distinct} different questions in ${questions.length}`);
        const givens = new Set(questions.map((q) => q.from.id)).size;
        assert(givens >= pools[scope].length * 0.9, `${scope}: ${givens} of ${pools[scope].length} capitals given`);
      }
    },
  },
  {
    name: 'Capital Flight: a question left unanswered is replaced by a new one of the same level, with nothing repeated',
    run: () => {
      for (const scope of ['world', 'china'] as const) {
        for (let seed = 1; seed <= 40; seed += 1) {
          const game = buildFlightGame(scope, pools[scope], seed);
          const index = seed % game.length;
          const next = replaceFlightQuestion(scope, pools[scope], game, index, seed + 999);
          assertEqual(next.length, game.length, `${scope} ${seed}: five questions`);
          next.forEach((q, i) => {
            if (i !== index) assertEqual(JSON.stringify(q), JSON.stringify(game[i]), `${scope} ${seed}: question ${i + 1} kept`);
          });
          const fresh = next[index];
          assertEqual(fresh.level, game[index].level, `${scope} ${seed}: same level`);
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
    },
  },
];
