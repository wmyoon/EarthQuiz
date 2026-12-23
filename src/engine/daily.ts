// The Daily Challenge: one puzzle per scope per UTC day (decision D2), the same on every device.
//
// Two draws. Until the set day (DAILY_ORDER_FROM) the first one: each day by itself, from its date. From the set day
// the one in dailyDraw.ts, which keeps an order and remembers the days before. What it remembers is recorded, not
// worked out again: dailyRecord.json lists the days already asked, and only the days after its last are drawn
// here, from that list and the places' data of the day. So a new player, an old one and a phone that is offline
// all draw the same five, and a change to the data can't change what was asked before it.
import { DAY_MS } from '../lib/days';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, QuizDimension } from '../types';
import { Asked, DAILY_ORDER_FROM, DrawMemory, DrawPool, KEPT_ALL, drawDay, drawPool, newMemory, remember } from './dailyDraw';
import record from './dailyRecord.json';
import { buildChoiceOptionIds, buildRoundQuestions, RoundQuestion, shuffled } from './picker';
import { questionOrderForScope } from './questions';

export const DAILY_ROUNDS = 5;
/** Daily #1. Change only before launch: every later number is counted from here. */
export const DAILY_EPOCH = '2026-12-01';


/** The UTC calendar day, YYYY-MM-DD. The daily rolls over at 00:00 UTC everywhere. */
export const utcDay = (date = new Date()): string => date.toISOString().slice(0, 10);

const dayMs = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** "World #12": days since the epoch, counting the epoch as #1. */
export const dailyNumber = (day: string): number => Math.round((dayMs(day) - dayMs(DAILY_EPOCH)) / DAY_MS) + 1;

export const msUntilNextDaily = (now = new Date()): number => dayMs(utcDay(now)) + DAY_MS - now.getTime();

/** Time left as H:MM:SS ("4:05:09"), rounded down to the second; never negative. */
export const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

/** FNV-1a, 32-bit: a stable string hash that gives the same seed in every JS engine. */
export const hashString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

export const dailySeed = (scope: GeoScope, day: string): number => hashString(`geofusion:daily:${scope}:${day}`);

/**
 * The first draw, for every day before the set day. Deterministic: no player history, no "avoid last round", and
 * units sorted by id first (the registry's name order uses localeCompare, which can differ between devices).
 * China has six question types; the seed picks which five appear.
 */
export const firstDrawQuestions = (scope: GeoScope, units: readonly GeoUnitRecord[], day: string): RoundQuestion[] => {
  const seed = dailySeed(scope, day);
  const stable = [...units].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const allTypes = questionOrderForScope(scope, stable);
  const types: QuizDimension[] =
    allTypes.length > DAILY_ROUNDS
      ? allTypes.filter((type) => shuffled(allTypes, mulberry32(seed ^ 0x5bd1e995)).slice(0, DAILY_ROUNDS).includes(type))
      : allTypes;
  return buildRoundQuestions(scope, stable, types, seed, new Set(), {});
};

// ---- The days already asked ------------------------------------------------------------------------

/** A list of days as dailyRecord.json keeps it for one map. */
export type DailyRecord = {
  /** The first day listed (UTC); the others follow it, a day each. */
  from: string;
  /** What the draw read of the places when the list was last added to (drawInputs). */
  inputs: string;
  /** A day's questions in the order asked: a letter for the kind, then the place ("oFRA cPER pIND aCHL lKEN"). */
  days: string[];
};

const LETTERS: Record<QuizDimension, string> = { outline: 'o', capital: 'c', population: 'p', area: 'a', location: 'l', chineseName: 'n' };
const KINDS = new Map(Object.entries(LETTERS).map(([dimension, letter]) => [letter, dimension as QuizDimension]));

export const writeAsked = (asked: readonly Asked[]): string => asked.map(([dimension, id]) => `${LETTERS[dimension]}${id}`).join(' ');

/** A listed day's questions, or null if the line isn't one (a kind that doesn't exist). */
export const readAsked = (line: string): Asked[] | null => {
  const asked: Asked[] = [];
  for (const word of line.split(' ')) {
    const dimension = KINDS.get(word[0]);
    if (!dimension || word.length < 2) return null;
    asked.push([dimension, word.slice(1)]);
  }
  return asked;
};

export const DAILY_RECORD: Record<GeoScope, DailyRecord> = record;

// ---- Every day in turn -----------------------------------------------------------------------------

export type DailyDays = {
  /** The first day held: the list's first, or the first Daily's. */
  from: string;
  /** Each day's questions, a day each from `from`: through the day asked for at least, and any day worked out before. */
  days: Asked[][];
  /** For each day, the rule it could not keep (dailyDraw.GAVE_WAY); KEPT_ALL for a day that was listed or kept them all. */
  gaveWay: number[];
};

type Chain = DailyDays & { pool: DrawPool; memory: DrawMemory };

/** By the list of places asked with, then by the list of days read: the app has one of each, the tests several. */
const chains: Record<GeoScope, WeakMap<readonly GeoUnitRecord[], WeakMap<DailyRecord, Chain>>> = { world: new WeakMap(), china: new WeakMap() };

const daysFrom = (from: string, day: string): number => Math.round((dayMs(day) - dayMs(from)) / DAY_MS);
const dayAt = (from: string, index: number): string => new Date(dayMs(from) + index * DAY_MS).toISOString().slice(0, 10);

/**
 * Every Daily from the first one to `day`, each day made from the days before it: a listed day is read (if this
 * map has all its places, which a made-up map in a test hasn't), a day before the set day comes from the first
 * draw, and any later day is drawn with the memory of the days before. Kept for the list of places it was asked
 * with, so a day is worked out once.
 */
export const dailyDays = (scope: GeoScope, units: readonly GeoUnitRecord[], day: string, list: DailyRecord = DAILY_RECORD[scope]): DailyDays => {
  let byList = chains[scope].get(units);
  if (!byList) {
    byList = new WeakMap();
    chains[scope].set(units, byList);
  }
  let chain = byList.get(list);
  if (!chain) {
    const from = list.days.length > 0 && list.from < DAILY_EPOCH ? list.from : DAILY_EPOCH;
    chain = { from, days: [], gaveWay: [], pool: drawPool(scope, units), memory: newMemory() };
    byList.set(list, chain);
  }
  const { pool, days, gaveWay, from, memory } = chain;
  const listedFrom = daysFrom(from, list.from);
  for (let index = days.length; index <= daysFrom(from, day); index += 1) {
    const today = dayAt(from, index);
    const listed = readAsked(list.days[index - listedFrom] ?? '');
    let asked: Asked[];
    let gave = KEPT_ALL;
    if (listed && listed.length > 0 && listed.every(([, id]) => pool.byId.has(id))) {
      asked = listed;
    } else if (today < DAILY_ORDER_FROM) {
      asked = firstDrawQuestions(scope, pool.units, today).map((question): Asked => [question.dimension, question.unit.id]);
    } else {
      ({ asked, gaveWay: gave } = drawDay(pool, today, dailySeed(scope, today), memory));
    }
    remember(memory, pool, today, asked);
    days.push(asked);
    gaveWay.push(gave);
  }
  return chain;
};

/**
 * Five questions for (scope, day), the same on every device. Before the set day, the first draw's. From it, the
 * day's from `dailyDays`, in the order asked: Outline, Capital, Population, Area, then the pin (中国: the pin last,
 * after four of its five other kinds).
 */
export const buildDailyQuestions = (scope: GeoScope, units: readonly GeoUnitRecord[], day: string): RoundQuestion[] => {
  if (day < DAILY_ORDER_FROM) return firstDrawQuestions(scope, units, day);
  const all = dailyDays(scope, units, day);
  const pool = (all as Chain).pool;
  const rng = mulberry32((dailySeed(scope, day) ^ 0x7f4a7c15) >>> 0);
  return all.days[daysFrom(all.from, day)].map(([dimension, id]): RoundQuestion => {
    const unit = pool.byId.get(id)!;
    const question: RoundQuestion = { dimension, unit };
    if (dimension === 'chineseName') question.choiceOptionIds = buildChoiceOptionIds(pool.askable.get(dimension) ?? pool.units, unit, rng);
    return question;
  });
};
