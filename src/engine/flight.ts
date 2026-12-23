// Capital Flight: given a capital, pick the one of four capitals that is furthest away. A game is five questions:
// two easy, two medium, then one hard in World (WM, 21 Dec 2026; at first one easy and three medium), and three medium,
// then two hard in China, where an easy question's answer was nearly always Urumqi, Lhasa or Harbin (WM, 23 Dec 2026).
//
// Rules WM approved with the sample questions (21 Dec 2026):
// - Choices are capitals by name alone; only a place's main capital is used (Pretoria, not Cape Town).
// - World leaves out territories (TERRITORIES) and micro-states, as Size Off does (under 1,000 km²: inTier,
//   engine/pinpoint.ts; WM, 21 Dec 2026), except Singapore, Monaco and Bahrain, which WM kept. China has every province, Taipei included. Hong Kong and Macau are two
//   cities that never meet in one question.
// - A clear winner: the answer is at least CLEAR_RATIO times as far as the runner-up, or CLEAR_GAP_KM further.
// - Odd one out (World, medium and hard): the answer shares its part of the world with another choice, so it can't
//   be picked as the only one from somewhere else. Easy questions are exempt: that is what makes them easy.
//   A part of the world is a UN subregion (REGIONS), not a continent: Natural Earth puts Mexico City in North America,
//   so from Lima, Washington among Mexico City, Buenos Aires and Caracas would pass a continent rule, though WM found
//   it easy for that very reason (21 Dec 2026).
// - Hard is harder than medium in three ways (WM, 21 Dec 2026, after an audit found most hard questions were a choice
//   between two): a close margin (under HARD_MAX_MARGIN), no throwaway choice (every one at least HARD_NEAREST_SHARE of
//   the answer's distance), and the answer and runner-up in different directions (HARD_MIN_TURN degrees apart).
// - Hard also never has two choices in about the same direction (every pair HARD_MIN_SPREAD degrees apart), where the
//   nearer of the two could be ruled out at a glance (WM, 21 Dec 2026). Such questions are too rare to find by random
//   tries, so a hard question is picked from the full list of a given capital's (hardQuestions), which takes
//   milliseconds; a stored list wasn't worth its size (WM, 21 Dec 2026).
// - Scoring: a game is out of 100 marks. A right answer earns its level's marks (LEVEL_MARKS); a wrong one up to half
//   of them, by how far it was.
// - In one game no capital is the given city twice, and no capital is the answer twice.
import { haversineDistanceKm } from '../lib/geo';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, Point } from '../types';
import { inTier } from './pinpoint';
import { ROUND_MAX } from './scoring';

export type FlightLevel = 'easy' | 'medium' | 'hard';

/** The game's five questions, in order. */
export const GAME_LEVELS: Record<GeoScope, readonly FlightLevel[]> = {
  world: ['easy', 'easy', 'medium', 'medium', 'hard'],
  china: ['medium', 'medium', 'medium', 'hard', 'hard'],
};

/** The most marks in a game, in World and in China alike (WM, 22 and 23 Dec 2026). */
export const FLIGHT_MARKS = 100;

/**
 * A right answer's marks. World: 10, 20 and 40, doubling with each level, so its two easy, two medium and one hard
 * question add up to 100. China asks three medium and two hard, which at those marks would be 140: WM's word of
 * 23 Dec 2026 is that its game is scaled to 100 as well. A 20 and a 40 scaled by 100/140 and rounded are 14 and 29, and
 * three 14s and two 29s are exactly 100. (China asks no easy question; its 7, half a medium, is for a game saved
 * before its levels changed.)
 */
export const LEVEL_MARKS: Record<GeoScope, Record<FlightLevel, number>> = {
  world: { easy: 10, medium: 20, hard: 40 },
  china: { easy: 7, medium: 14, hard: 29 },
};

/** The points that make one mark in this game. Its exact score, as recorded, stays in points: 5,000 for a perfect game. */
export const FLIGHT_MARK_POINTS = 50;

/** A right answer's points at a level. */
export const levelPoints = (scope: GeoScope, level: FlightLevel): number => LEVEL_MARKS[scope][level] * FLIGHT_MARK_POINTS;

/** A perfect score for these questions: by the game itself, so one saved before its levels changed keeps its own. */
export const flightMax = (scope: GeoScope, questions: ReadonlyArray<Pick<FlightQuestion, 'level'>>): number =>
  questions.reduce((sum, q) => sum + levelPoints(scope, q.level), 0);

/** The answer is at least this many times as far as the runner-up... */
export const CLEAR_RATIO = 1.2;
/** ...or at least this much further (long routes, where no capital can be twice as far). */
export const CLEAR_GAP_KM = 1000;

/**
 * Each level by its margin, the answer's distance over the runner-up's. Margins between the bands are never asked,
 * so the levels stay apart.
 */
export const EASY_MIN_MARGIN = 4;
export const MEDIUM_MARGIN: { min: number; max: number } = { min: 1.5, max: 3 };
/** Hard: the answer under this many times as far as the runner-up (or CLEAR_GAP_KM further)... */
export const HARD_MAX_MARGIN = 1.3;
/** ...every choice at least this share of the answer's distance, so none can be ruled out at a glance... */
export const HARD_NEAREST_SHARE = 0.5;
/** ...and the answer and the runner-up at least this many degrees apart, seen from the given capital. */
export const HARD_MIN_TURN = 60;
/** ...and every two choices at least this many degrees apart, so none is ruled out by lying beyond another. */
export const HARD_MIN_SPREAD = 30;

/** World places that aren't countries: never in Capital Flight (WM, 21 Dec 2026). */
export const TERRITORIES: ReadonlySet<string> = new Set([
  'ABW', 'ASM', 'BMU', 'CUW', 'CYM', 'FRO', 'GRL', 'GUM', 'IMN',
  'MAF', 'MNP', 'NCL', 'PRI', 'PYF', 'SXM', 'TCA', 'VGB', 'VIR',
]);

/** The UN subregion of each country, as Natural Earth 10m admin 0 (SUBREGION) gives it. */
const REGIONS: Record<string, string> = {
  'Australia and New Zealand': 'AUS NZL',
  'Caribbean': 'ATG BHS BRB CUB DMA DOM GRD HTI JAM KNA LCA TTO VCT',
  'Central America': 'BLZ CRI GTM HND MEX NIC PAN SLV',
  'Central Asia': 'KAZ KGZ TJK TKM UZB',
  'Eastern Africa': 'BDI COM DJI ERI ETH KEN MDG MOZ MUS MWI RWA SOM SSD SYC TZA UGA ZMB ZWE',
  'Eastern Asia': 'CHN JPN KOR MNG PRK',
  'Eastern Europe': 'BGR BLR CZE HUN MDA POL ROU RUS SVK UKR',
  'Melanesia': 'FJI PNG SLB VUT',
  'Micronesia': 'FSM KIR MHL NRU PLW',
  'Middle Africa': 'AGO CAF CMR COD COG GAB GNQ STP TCD',
  'Northern Africa': 'DZA EGY LBY MAR SDN TUN',
  'Northern America': 'CAN USA',
  'Northern Europe': 'DNK EST FIN GBR IRL ISL LTU LVA NOR SWE',
  'Polynesia': 'TON TUV WSM',
  'South America': 'ARG BOL BRA CHL COL ECU GUY PER PRY SUR URY VEN',
  'South-Eastern Asia': 'BRN IDN KHM LAO MMR MYS PHL SGP THA TLS VNM',
  'Southern Africa': 'BWA LSO NAM SWZ ZAF',
  'Southern Asia': 'AFG BGD BTN IND IRN LKA MDV NPL PAK',
  'Southern Europe': 'ALB AND BIH ESP GRC HRV ITA MKD MLT MNE PRT SMR SRB SVN XKX',
  'Western Africa': 'BEN BFA CIV CPV GHA GIN GMB GNB LBR MLI MRT NER NGA SEN SLE TGO',
  'Western Asia': 'ARE ARM AZE BHR CYP GEO IRQ ISR JOR KWT LBN OMN QAT SAU SYR TUR YEM',
  'Western Europe': 'AUT BEL CHE DEU FRA LIE LUX MCO NLD',
};
const REGION_OF: ReadonlyMap<string, string> = new Map(
  Object.entries(REGIONS).flatMap(([region, ids]) => ids.split(' ').map((id) => [id, region] as const)),
);

/** Two cities a few dozen kilometres apart: never in the same question. */
const NEVER_TOGETHER: ReadonlyArray<readonly [string, string]> = [['CN-HK', 'CN-MO']];

/** How many of the nearest capitals a medium or hard question draws on, so its choices are of one part of the world. */
const NEIGHBOURHOOD: Record<GeoScope, number> = { world: 40, china: 40 };
/** How many of the nearest capitals an easy question's three near choices come from. */
const NEAR_FEW = 8;

/** A capital in the game: its place, its name, where it is, and its part of the world (World only). */
export type FlightCapital = { id: string; capital: string; point: Point; region: string };

/** One choice, with its distance from the given capital. */
export type FlightChoice = { id: string; capital: string; km: number };

/** Plain data, so a game in progress can be saved and resumed. */
export type FlightQuestion = {
  level: FlightLevel;
  from: { id: string; capital: string };
  /** In the order shown. */
  choices: FlightChoice[];
  answerId: string;
};

/** Micro-states WM kept in (21 Dec 2026). */
export const KEPT_MICRO_STATES: ReadonlySet<string> = new Set(['BHR', 'MCO', 'SGP']);

/**
 * The capitals a scope plays with: World without territories or micro-states, all of China. Places without a capital
 * point (a facts file from before them) are left out.
 */
export const flightPool = (scope: GeoScope, units: readonly GeoUnitRecord[]): FlightCapital[] =>
  units
    .filter((unit) => unit.capitalPoint && (scope === 'china' || (!TERRITORIES.has(unit.id) && (inTier(unit, scope, 'medium') || KEPT_MICRO_STATES.has(unit.id)))))
    .map((unit) => ({
      id: unit.id,
      capital: unit.capitalPrimary,
      point: unit.capitalPoint!,
      region: REGION_OF.get(unit.id) ?? unit.regionHint,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** In whole kilometres, as players see it: levels and scores go by the same figures. */
const kmBetween = (a: FlightCapital, b: FlightCapital): number => Math.round(haversineDistanceKm(a.point, b.point));

const together = (ids: readonly string[]): boolean =>
  NEVER_TOGETHER.some(([a, b]) => ids.includes(a) && ids.includes(b));

/** The answer's distance over the runner-up's, and the gap between them. */
const marginOf = (kms: readonly number[]): { ratio: number; gapKm: number } => {
  const [first, second] = [...kms].sort((a, b) => b - a);
  return { ratio: second > 0 ? first / second : Infinity, gapKm: first - second };
};

/** True if one choice is clearly the furthest. */
export const hasClearWinner = (kms: readonly number[]): boolean => {
  const { ratio, gapKm } = marginOf(kms);
  return ratio >= CLEAR_RATIO || gapKm >= CLEAR_GAP_KM;
};

/** The level four distances make, or null for a question that isn't asked (no clear winner, or between levels). */
export const levelOfDistances = (kms: readonly number[]): FlightLevel | null => {
  if (!hasClearWinner(kms)) return null;
  const { ratio } = marginOf(kms);
  if (ratio >= EASY_MIN_MARGIN) return 'easy';
  if (ratio >= MEDIUM_MARGIN.min && ratio < MEDIUM_MARGIN.max) return 'medium';
  if (ratio < HARD_MAX_MARGIN && Math.min(...kms) >= HARD_NEAREST_SHARE * Math.max(...kms)) return 'hard';
  return null;
};

/** True if the answer shares its part of the world with at least one other choice. */
export const answerHasCompany = (answer: FlightCapital, others: readonly FlightCapital[]): boolean =>
  others.some((other) => other.region === answer.region);

/** The direction from `a` to `b`, in degrees clockwise from north. */
const bearing = (a: Point, b: Point): number => {
  const rad = Math.PI / 180;
  const y = Math.sin((b.lng - a.lng) * rad) * Math.cos(b.lat * rad);
  const x = Math.cos(a.lat * rad) * Math.sin(b.lat * rad) - Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos((b.lng - a.lng) * rad);
  return (Math.atan2(y, x) / rad + 360) % 360;
};

/** How many degrees apart two capitals are, seen from `from`: 0 in the same direction, 180 opposite. */
export const turnBetween = (from: Point, a: Point, b: Point): number => {
  const turn = Math.abs(bearing(from, a) - bearing(from, b)) % 360;
  return turn > 180 ? 360 - turn : turn;
};

/**
 * Fairness rules beyond the level: the odd-one-out rule (World, medium and hard), cities never together, and for hard
 * the answer and the runner-up in different directions.
 */
const fair = (scope: GeoScope, level: FlightLevel, from: FlightCapital, answer: FlightCapital, others: FlightCapital[]): boolean => {
  if (together([from.id, answer.id, ...others.map((o) => o.id)])) return false;
  if (scope === 'world' && level !== 'easy' && !answerHasCompany(answer, others)) return false;
  if (level !== 'hard') return true;
  const runnerUp = others.reduce((best, o) => (kmBetween(from, o) > kmBetween(from, best) ? o : best));
  if (turnBetween(from.point, answer.point, runnerUp.point) < HARD_MIN_TURN) return false;
  const all = [answer, ...others];
  return all.every((a, i) => all.slice(i + 1).every((b) => turnBetween(from.point, a.point, b.point) >= HARD_MIN_SPREAD));
};

type Rng = () => number;
const pick = <T>(items: readonly T[], rng: Rng): T => items[Math.floor(rng() * items.length)];
const shuffled = <T>(items: readonly T[], rng: Rng): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};
/** `count` different items, at random. */
const sample = <T>(items: readonly T[], count: number, rng: Rng): T[] => shuffled(items, rng).slice(0, count);

/** Tries one question of `level` from `from`; null if this attempt didn't make one. */
const tryQuestion = (
  scope: GeoScope,
  level: FlightLevel,
  from: FlightCapital,
  pool: readonly FlightCapital[],
  usedAnswers: ReadonlySet<string>,
  rng: Rng,
): { answer: FlightCapital; others: FlightCapital[] } | null => {
  const byDistance = pool
    .filter((c) => c.id !== from.id && !together([from.id, c.id]))
    .map((c) => ({ c, km: kmBetween(from, c) }))
    .sort((a, b) => a.km - b.km);
  let answer: FlightCapital;
  let others: FlightCapital[];
  if (level === 'easy') {
    // Three near capitals, and one at least EASY_MIN_MARGIN times as far as the furthest of them.
    others = sample(byDistance.slice(0, NEAR_FEW), 3, rng).map((x) => x.c);
    const reach = Math.max(...others.map((o) => kmBetween(from, o)));
    const far = byDistance.filter((x) => x.km >= reach * EASY_MIN_MARGIN && !usedAnswers.has(x.c.id));
    if (!far.length) return null;
    answer = pick(far, rng).c;
  } else {
    // An answer from the neighbourhood, and three capitals nearer than it.
    const near = byDistance.slice(0, NEIGHBOURHOOD[scope]);
    const answers = near.slice(3).filter((x) => !usedAnswers.has(x.c.id));
    if (!answers.length) return null;
    const chosen = pick(answers, rng);
    answer = chosen.c;
    others = sample(near.filter((x) => x.km < chosen.km), 3, rng).map((x) => x.c);
    if (others.length < 3) return null;
  }
  const kms = [answer, ...others].map((c) => kmBetween(from, c));
  if (levelOfDistances(kms) !== level || kmBetween(from, answer) !== Math.max(...kms)) return null;
  if (!fair(scope, level, from, answer, others)) return null;
  return { answer, others };
};

/**
 * Every hard question from `from` among its NEIGHBOURHOOD nearest capitals, none of whose answer is in `usedAnswers`,
 * in a fixed order. Choices too close in direction are skipped early, which keeps the search to a few milliseconds.
 */
const hardQuestions = (
  scope: GeoScope,
  from: FlightCapital,
  pool: readonly FlightCapital[],
  usedAnswers: ReadonlySet<string>,
): Array<{ answer: FlightCapital; others: FlightCapital[] }> => {
  const near = pool
    .filter((c) => c.id !== from.id && !together([from.id, c.id]))
    .map((c) => ({ c, km: kmBetween(from, c) }))
    .sort((a, b) => a.km - b.km || (a.c.id < b.c.id ? -1 : 1))
    .slice(0, NEIGHBOURHOOD[scope]);
  const apart = (a: FlightCapital, b: FlightCapital): boolean => turnBetween(from.point, a.point, b.point) >= HARD_MIN_SPREAD;
  const found: Array<{ answer: FlightCapital; others: FlightCapital[] }> = [];
  for (let a = 3; a < near.length; a += 1) {
    const answer = near[a];
    if (usedAnswers.has(answer.c.id)) continue;
    const nearer = near.slice(0, a).filter((x) => x.km >= HARD_NEAREST_SHARE * answer.km && x.km < answer.km && apart(answer.c, x.c));
    for (let i = 0; i < nearer.length; i += 1) {
      for (let j = i + 1; j < nearer.length; j += 1) {
        if (!apart(nearer[i].c, nearer[j].c)) continue;
        for (let k = j + 1; k < nearer.length; k += 1) {
          if (!apart(nearer[i].c, nearer[k].c) || !apart(nearer[j].c, nearer[k].c)) continue;
          const others = [nearer[i].c, nearer[j].c, nearer[k].c];
          if (levelOfDistances([answer.km, nearer[i].km, nearer[j].km, nearer[k].km]) !== 'hard') continue;
          if (fair(scope, 'hard', from, answer.c, others)) found.push({ answer: answer.c, others });
        }
      }
    }
  }
  return found;
};

/** The most attempts for one question before the game gives up on a given city and tries another. */
const ATTEMPTS = 60;

/**
 * A game of five questions (GAME_LEVELS) from a seed: the same seed and pool always give the same game. Throws only if
 * the pool can't make a game at all, which the tests rule out for World and China.
 */
export const buildFlightGame = (scope: GeoScope, pool: readonly FlightCapital[], seed: number): FlightQuestion[] => {
  const rng = mulberry32(seed);
  const usedFrom = new Set<string>();
  const usedAnswers = new Set<string>();
  return GAME_LEVELS[scope].map((level) => {
    const question = makeQuestion(scope, level, pool, usedFrom, usedAnswers, rng);
    usedFrom.add(question.from.id);
    usedAnswers.add(question.answerId);
    return question;
  });
};

/** One question of `level` whose given city isn't in `usedFrom` and whose answer isn't in `usedAnswers`. */
const makeQuestion = (
  scope: GeoScope,
  level: FlightLevel,
  pool: readonly FlightCapital[],
  usedFrom: ReadonlySet<string>,
  usedAnswers: ReadonlySet<string>,
  rng: Rng,
): FlightQuestion => {
  const starts = shuffled(pool.filter((c) => !usedFrom.has(c.id)), rng);
  for (const from of starts) {
    // Hard: one at random from the given capital's full list; a capital with none gives way to the next.
    const hard = level === 'hard' ? hardQuestions(scope, from, pool, usedAnswers) : [];
    if (level === 'hard' && !hard.length) continue;
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const made = level === 'hard' ? pick(hard, rng) : tryQuestion(scope, level, from, pool, usedAnswers, rng);
      if (!made) continue;
      const choices = shuffled([made.answer, ...made.others], rng).map((c) => ({
        id: c.id,
        capital: c.capital,
        km: kmBetween(from, c),
      }));
      return { level, from: { id: from.id, capital: from.capital }, choices, answerId: made.answer.id };
    }
  }
  throw new Error(`Capital Flight: no ${level} question can be made for ${scope}`);
};

/**
 * A new question in place of the one at `index`, left unanswered while the player was away (as in the other games:
 * they could have looked it up). The same level, and none of the game's given cities or answers again, the replaced
 * question's included.
 */
export const replaceFlightQuestion = (
  scope: GeoScope,
  pool: readonly FlightCapital[],
  questions: readonly FlightQuestion[],
  index: number,
  seed: number,
): FlightQuestion[] => {
  const usedFrom = new Set(questions.map((q) => q.from.id));
  const usedAnswers = new Set(questions.map((q) => q.answerId));
  const fresh = makeQuestion(scope, questions[index].level, pool, usedFrom, usedAnswers, mulberry32(seed));
  return questions.map((q, i) => (i === index ? fresh : q));
};

/**
 * Points for picking `choiceId`. Right: the level's points. Wrong: up to half of them, by where the pick's distance lies
 * between the nearest choice (nothing) and the answer, rounded to 50, so every answer is a whole number of marks
 * (the game's points over 50: WM, 22 Dec 2026). Half of China's 29 is 14.5, and a wrong pick is always nearer than
 * the answer, so it scores 14 at most.
 */
export const scoreFlight = (scope: GeoScope, question: FlightQuestion, choiceId: string): number => {
  const full = levelPoints(scope, question.level);
  if (choiceId === question.answerId) return full;
  const picked = question.choices.find((c) => c.id === choiceId);
  if (!picked) return 0;
  const kms = question.choices.map((c) => c.km);
  const nearest = Math.min(...kms);
  const furthest = Math.max(...kms);
  if (furthest <= nearest) return 0;
  return Math.round((full * 0.5 * (picked.km - nearest)) / (furthest - nearest) / FLIGHT_MARK_POINTS) * FLIGHT_MARK_POINTS;
};

/**
 * A question's points on the other games' scale (ROUND_MAX for a right answer), for XP and the medals: a right
 * answer is gold at any level; a wrong pick's part credit is silver only at exactly half, and bronze from three tenths.
 */
export const flightAnswerScore = (scope: GeoScope, question: FlightQuestion, points: number): number =>
  Math.round((points / levelPoints(scope, question.level)) * ROUND_MAX);

/** True if `choiceId` is the furthest capital. */
export const isFlightAnswer = (question: FlightQuestion, choiceId: string): boolean => choiceId === question.answerId;
