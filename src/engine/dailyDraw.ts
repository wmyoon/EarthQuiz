// The Daily's draw from the set day (WM, 22 Dec 2026): its questions always come in the same order, and the draw
// remembers what it has asked, so that a place or a question doesn't come back too soon. Until the set day the
// first draw runs, which had no memory (daily.ts: North Korea four times in three weeks, the audit found).
//
// One day is drawn here, from the days before it. Which days those were is daily.ts's business: the ones already
// asked are read from a list kept with the code (dailyRecord.json), never worked out again.
import { DAILY_ORDER_FROM } from '../api/contract';
import { DAY_MS } from '../lib/days';
import { mulberry32 } from '../lib/random';
import type { GeoScope, GeoUnitRecord, QuizDimension } from '../types';
import { capitalIsInName, unitWeight } from './picker';

/** The set day: the first Daily drawn by these rules (api/contract.ts, which the server shares). */
export { DAILY_ORDER_FROM };

/** A question as the memory keeps it: its kind and its place. */
export type Asked = readonly [dimension: QuizDimension, unitId: string];

export type DrawRules = {
  /** No place twice in any this many days in a row. */
  placeDays: number;
  /** No question, which is a place and a kind, twice in any this many days in a row. */
  questionDays: number;
  /** At most one rationed place in any this many days in a row. 0: none is rationed. */
  rationDays: number;
};

/**
 * The World: 14 days, three months (the longest three have 92 days), and a week. 212 places can't keep more: six
 * months for a question would take 63 questions about the 40 smallest places, and one a week allows 26.
 * 中国: 34 places can't keep the World's rule. No place two days running, and the same question four weeks apart,
 * which is as far as 28 capitals asked four days in five can go.
 */
export const DRAW_RULES: Record<GeoScope, DrawRules> = {
  world: { placeDays: 14, questionDays: 92, rationDays: 7 },
  china: { placeDays: 2, questionDays: 28, rationDays: 0 },
};

const SMALL_KM2 = 2500;
/** Larger than that, and rationed too: Greenland, French Polynesia, New Caledonia, Puerto Rico. Every other territory is small. */
const RATIONED_TERRITORIES: ReadonlySet<string> = new Set(['GRL', 'PYF', 'NCL', 'PRI']);

/** The places a week may ask about only once: the very small (San Marino's outline) and the territories (Puerto Rico's capital). */
export const isRationed = (unit: GeoUnitRecord, scope: GeoScope): boolean =>
  scope === 'world' && (unit.areaKm2.value < SMALL_KM2 || RATIONED_TERRITORIES.has(unit.id));

const hasChineseName = (unit: GeoUnitRecord): boolean => Boolean(unit.nameLocal && unit.nameLocal.trim());

/** Whether a kind of question can be asked about a place: not a capital that is in the place's own name, nor a Chinese name it hasn't. */
export const canAsk = (dimension: QuizDimension, unit: GeoUnitRecord): boolean =>
  dimension === 'capital' ? !capitalIsInName(unit) : dimension === 'chineseName' ? hasChineseName(unit) : true;

const WORLD_ORDER: readonly QuizDimension[] = ['outline', 'capital', 'population', 'area', 'location'];
/** 中国 has six kinds for five questions: the pin is always last, and these take turns to rest, a day in five each. */
const CHINA_TURNS: readonly QuizDimension[] = ['outline', 'chineseName', 'capital', 'population', 'area'];

const dayCount = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** The day's five kinds of question, in the order they are asked. `chineseNames`: the map has places with one. */
export const dailyOrder = (chineseNames: boolean, day: string): QuizDimension[] => {
  if (!chineseNames) return [...WORLD_ORDER];
  const resting = CHINA_TURNS[dayCount(day) % CHINA_TURNS.length];
  return [...CHINA_TURNS.filter((dimension) => dimension !== resting), 'location'];
};

/**
 * The order in which the day's places are chosen, which is not the order they are asked in: the kinds with the fewest
 * places to ask about go first, the capital (six of 中国's 34 name their own) and then the pin, the one kind asked
 * every day. Chosen so, 中国's rules can always be kept, by counting: 22 capitals asked in the 27 days before and five
 * places from yesterday leave one of the 28 at least.
 */
const CHOSEN_FIRST: readonly QuizDimension[] = ['capital', 'location'];

/** What the draw reads of a map's places, worked out once. */
export type DrawPool = {
  scope: GeoScope;
  /** Sorted by id: the registry's own order goes by name, which can differ between devices. */
  units: GeoUnitRecord[];
  byId: Map<string, GeoUnitRecord>;
  weight: Map<string, number>;
  rationed: Set<string>;
  chineseNames: boolean;
  askable: Map<QuizDimension, GeoUnitRecord[]>;
};

const DIMENSIONS: readonly QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];

export const drawPool = (scope: GeoScope, units: readonly GeoUnitRecord[]): DrawPool => {
  const sorted = [...units].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    scope,
    units: sorted,
    byId: new Map(sorted.map((unit) => [unit.id, unit])),
    weight: new Map(sorted.map((unit) => [unit.id, unitWeight(unit, scope)])),
    rationed: new Set(sorted.filter((unit) => isRationed(unit, scope)).map((unit) => unit.id)),
    chineseNames: scope === 'china' && sorted.some(hasChineseName),
    askable: new Map(DIMENSIONS.map((dimension) => [dimension, sorted.filter((unit) => canAsk(dimension, unit))])),
  };
};

/** FNV-1a, 32-bit: the same in every JS engine. */
const hash = (text: string): string => {
  let value = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    value ^= text.charCodeAt(i);
    value = Math.imul(value, 0x01000193);
  }
  return (value >>> 0).toString(16).padStart(8, '0');
};

/**
 * Everything about a map's places that the draw reads, as one short text: which places there are, how much each
 * weighs (from its population), and what can be asked about it. While this stays the same the draw gives the same
 * days. The list of days already asked carries the one it was made with (dailyRecord.json; scripts/build-daily-record.ts).
 */
export const drawInputs = (pool: DrawPool): string => {
  const lines = pool.units.map((unit) =>
    [unit.id, pool.weight.get(unit.id), canAsk('capital', unit) ? 'c' : '', canAsk('chineseName', unit) ? 'n' : '', pool.rationed.has(unit.id) ? 'r' : ''].join(':'),
  );
  const text = lines.join('|');
  return `${pool.units.length}-${hash(text)}${hash(`${text}#`)}`;
};

/** Which rule a day could not keep. The rules give way in this order, so that a draw can never fail. */
export const KEPT_ALL = 0;
export const GAVE_WAY = ['nothing', 'the question rule', 'the place rule', 'the ration', 'a place for each question'] as const;

export type DrawnDay = { asked: Asked[]; gaveWay: number };

/**
 * What the draw remembers: the day each place was last asked about, the day each question was last asked, and the
 * day of the last rationed place. Days are counted from 1 January 1970.
 */
export type DrawMemory = { place: Map<string, number>; question: Map<QuizDimension, Map<string, number>>; ration: number | null };

export const newMemory = (): DrawMemory => ({ place: new Map(), question: new Map(), ration: null });

/** Adds a day as it was asked, whichever draw it came from. Days are added in order. */
export const remember = (memory: DrawMemory, pool: DrawPool, day: string, asked: readonly Asked[]): void => {
  const on = dayCount(day);
  for (const [dimension, id] of asked) {
    memory.place.set(id, on);
    let questions = memory.question.get(dimension);
    if (!questions) {
      questions = new Map();
      memory.question.set(dimension, questions);
    }
    questions.set(id, on);
    if (pool.rationed.has(id)) memory.ration = on;
  }
};

const pickByWeight = (candidates: readonly GeoUnitRecord[], weight: Map<string, number>, rng: () => number): GeoUnitRecord => {
  const total = candidates.reduce((sum, unit) => sum + (weight.get(unit.id) ?? 1), 0);
  let r = rng() * total;
  for (const unit of candidates) {
    r -= weight.get(unit.id) ?? 1;
    if (r <= 0) return unit;
  }
  return candidates[candidates.length - 1];
};

/**
 * One day's five questions, from what the draw remembers of the days before it. `seed`: the day's own (dailySeed).
 *
 * A place is left out for a question if it is already in today's five, was asked about in the last `placeDays`,
 * was asked this same question in the last `questionDays`, or is rationed in a week that has had its one. The
 * weights that favour well-known countries stay (picker.ts).
 */
export const drawDay = (pool: DrawPool, day: string, seed: number, memory: DrawMemory): DrawnDay => {
  const rules = DRAW_RULES[pool.scope];
  const on = dayCount(day);
  // Two days in a row are a day apart: `within` 14 days means fewer than 14 days after.
  const within = (last: number | null | undefined, days: number): boolean => last !== null && last !== undefined && on - last < days;
  let rationSpent = within(memory.ration, rules.rationDays);

  if (pool.units.length === 0) return { asked: [], gaveWay: GAVE_WAY.length - 1 };
  const order = dailyOrder(pool.chineseNames, day);
  const first = (dimension: QuizDimension): number => {
    const at = CHOSEN_FIRST.indexOf(dimension);
    return at < 0 ? CHOSEN_FIRST.length : at;
  };
  const chosenIn = [...order].sort((a, b) => first(a) - first(b) || order.indexOf(a) - order.indexOf(b));

  const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);
  const chosen = new Map<QuizDimension, GeoUnitRecord>();
  const today = new Set<string>();
  let gaveWay = KEPT_ALL;
  for (const dimension of chosenIn) {
    const askable = pool.askable.get(dimension) ?? [];
    const any = askable.length > 0 ? askable : pool.units;
    const free = any.filter((unit) => !today.has(unit.id));
    const inRation = (unit: GeoUnitRecord): boolean => !(rationSpent && pool.rationed.has(unit.id));
    const asked = memory.question.get(dimension);
    const notLately = (unit: GeoUnitRecord): boolean => !within(memory.place.get(unit.id), rules.placeDays);
    const notAsked = (unit: GeoUnitRecord): boolean => !within(asked?.get(unit.id), rules.questionDays);
    // Each rule in turn is dropped only when the ones kept leave nobody to ask about.
    const kept: ((unit: GeoUnitRecord) => boolean)[] = [
      (unit) => inRation(unit) && notLately(unit) && notAsked(unit),
      (unit) => inRation(unit) && notLately(unit),
      inRation,
      () => true,
    ];
    let step = KEPT_ALL;
    let candidates = free.filter(kept[step]);
    while (candidates.length === 0 && step < kept.length - 1) {
      step += 1;
      candidates = free.filter(kept[step]);
    }
    if (candidates.length === 0) {
      // Fewer places than questions, which no real map has.
      step = kept.length;
      candidates = any;
    }
    const unit = pickByWeight(candidates, pool.weight, rng);
    gaveWay = Math.max(gaveWay, step);
    chosen.set(dimension, unit);
    today.add(unit.id);
    if (pool.rationed.has(unit.id)) rationSpent = true;
  }
  return { asked: order.map((dimension): Asked => [dimension, chosen.get(dimension)!.id]), gaveWay };
};
