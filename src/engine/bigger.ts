// Bigger or Smaller (Size Off): a chain of pairs that runs until the first wrong answer. Each right answer is
// worth 1,000 (and 4 practice XP; engine/levels.ts).
//
// Phase 3e/3f (WM #4: "gets boring if one of the comparators is obviously huge"): the place you picked stays on
// (at most MAX_STAY pairs in a row), so a giant no longer sits on screen winning every round.
//
// The ladder (WM, 20 Dec 2026): pairs come from a window of size ratios with two ends, and both close in as the
// chain grows, in five stages (STAGES). Population pairs inside the figures' margin of error are never asked
// (populationFloor); area has no such floor. China has a second level: after a chain of 24, every pair is one
// province against one country (rivalPool), and the window opens again one stage wider (stageAt).
import { mulberry32 } from '../lib/random';
import { shortChineseName, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord } from '../types';
import { inTier } from './pinpoint';

export type Metric = 'population' | 'area';
/** "more": which has more people / is larger; "less": which has fewer / is smaller. */
export type Ask = 'more' | 'less';
export type Pair = { a: GeoUnitRecord; b: GeoUnitRecord; metric: Metric; ask?: Ask };

export const PAIR_POINTS = 1000;
/** Without a stage, pairs closer than this ratio are never asked: the answer would be a coin-flip, not knowledge. */
export const MIN_RATIO = 1.2;
/** The most pairs in a row one place stays on screen. */
export const MAX_STAY = 3;

/** The larger side of a pair is between `min` and `max` times the smaller. */
export type Band = { min: number; max: number };
export type Stage = Record<Metric, Band>;
const both = (min: number, max: number): Stage => ({ population: { min, max }, area: { min, max } });
/**
 * The five stages, widest first. In the last, population closes in as far as its fairness floor (populationFloor
 * raises 1.1 to 1.15 for two countries), and area to 5%, so a pair is never a visual tie.
 */
export const STAGES: Stage[] = [
  both(2, 5),
  both(1.5, 3),
  both(1.3, 2),
  both(1.2, 1.5),
  { population: { min: 1.1, max: 1.3 }, area: { min: 1.05, max: 1.2 } },
];
/** The last link of stages 1 to 4; the fifth has no end. */
export const STAGE_ENDS = [5, 11, 17, 24];
/** China: the chain after which every pair is a province against a country. */
export const LEVEL_UP = 24;
/** Level 2 opens again at stage 2, and closes in as far as stage 4: how many links stages 2 and 3 last there. */
export const LEVEL_2_LINKS = [9, 9];
/** With no stage given (and as the last resort): any pair that isn't a near-tie. */
const NO_STAGE: Stage = both(MIN_RATIO, Infinity);
const OPEN: Stage = { population: { min: 1.1, max: Infinity }, area: { min: 1.05, max: Infinity } };

/**
 * The stage (1 to 5) of the pair after `chain` right answers. `levelUp` is the chain at which China's level 2
 * began, if it has.
 */
export const stageAt = (chain: number, levelUp?: number): number => {
  if (levelUp !== undefined && chain >= levelUp) {
    const into = chain - levelUp;
    return into < LEVEL_2_LINKS[0] ? 2 : into < LEVEL_2_LINKS[0] + LEVEL_2_LINKS[1] ? 3 : 4;
  }
  const at = STAGE_ENDS.findIndex((end) => chain + 1 <= end);
  return at < 0 ? STAGES.length : at + 1;
};
/** True if the pair after `chain` right answers is the first of a new stage (or of level 2). */
export const startsStage = (chain: number, levelUp?: number): boolean =>
  chain > 0 && (chain === levelUp || stageAt(chain, levelUp) !== stageAt(chain - 1, levelUp));

/** A Chinese province, as against a country: what the fairness floor and level 2 go by. */
export const isProvince = (unit: GeoUnitRecord): boolean => unit.id.startsWith('CN-');
/**
 * The least two populations may differ by to be asked about, by how the two figures were measured (WM, 20 Dec
 * 2026, option B): 10% for two provinces (one census, one day), 15% for two countries (estimates for 2024), 20% for
 * a province against a country (the census of 2020 against an estimate for 2024).
 */
export const populationFloor = (a: GeoUnitRecord, b: GeoUnitRecord): number =>
  isProvince(a) !== isProvince(b) ? 1.2 : isProvince(a) ? 1.1 : 1.15;

/** The countries of China's level 2: 10,000 km² or more, and not China itself. */
export const RIVAL_MIN_KM2 = 10_000;
export const rivalPool = (world: GeoUnitRecord[]): GeoUnitRecord[] =>
  world.filter((unit) => !isProvince(unit) && unit.id !== 'CHN' && unit.areaKm2.value >= RIVAL_MIN_KM2);

/**
 * The question for the pair after `chain` right answers. It used to alternate with "fewer / smaller";
 * now it always asks for the bigger one (WM, 7 Dec 2026). The place you picked still leaves after
 * MAX_STAY pairs, so a giant can't win every round.
 */
export const askFor = (_chain: number): Ask => 'more';

export const metricValue = (unit: GeoUnitRecord, metric: Metric): number =>
  metric === 'population' ? unit.population.value : unit.areaKm2.value;

/** Places used in this mode: everything except micro-states (World), everything (China). */
export const biggerPool = (scope: GeoScope, units: GeoUnitRecord[]): GeoUnitRecord[] =>
  units.filter((unit) => inTier(unit, scope, 'medium') || scope === 'china');

/**
 * What a player sees of a place before answering: its English name's length and, in China, its Chinese
 * name's length. Pairs are balanced on these, so nothing shown before the answer hints at it.
 */
const shownKey = (unit: GeoUnitRecord): string =>
  `${shortEnglishName(unit.name).length}|${[...shortChineseName(unit.nameLocal ?? '')].length}`;

/**
 * The next pair, built so that nothing a player can see before answering predicts it (Gate 2, R5-1 →
 * R10-1). Earlier versions balanced one cue at a time (the carried place, the metric, the shorter name)
 * and each time another correlation showed through. Now:
 *
 * 1. The metric is drawn first, on its own.
 * 2. Every fair candidate pair (no near-tie) is put in a cell by what the player sees: the carried
 *    place's opponent's name lengths (with a carry), or the two places' name lengths (fresh).
 * 3. A cell is picked with weight min(pairs where the first side wins, pairs where it loses), then a coin
 *    picks the outcome, then a pair with that outcome is drawn from the cell.
 *
 * So within every cell, for every metric, the carried place (or the shorter name) wins exactly half the
 * time, and the cell itself is chosen without regard to the outcome. Places not used yet in the chain are
 * preferred; a carried place that can't go either way (the most populous place on population) starts a
 * fresh pair instead.
 */
export type DrawOptions = {
  ask?: Ask;
  /** The stage (1 to 5) whose window the pair comes from; without one, anything that isn't a near-tie. */
  stage?: number;
  /** Level 2: the countries. `pool` is then the provinces, and every pair is one of each. */
  rivals?: GeoUnitRecord[];
  /** Places that may not come back in this chain: those of a pair left unanswered. */
  barred?: ReadonlySet<string>;
};
const NONE: ReadonlySet<string> = new Set();
type Cell = [Array<[GeoUnitRecord, GeoUnitRecord]>, Array<[GeoUnitRecord, GeoUnitRecord]>];

export const nextPair = (
  pool: GeoUnitRecord[],
  seed: number,
  carry?: GeoUnitRecord,
  used: Set<string> = new Set(),
  /** A place left out entirely: the carried place, when its pair started afresh (R12-5). */
  avoid?: string,
  options: DrawOptions = {},
): Pair => {
  const rng = mulberry32(seed);
  const metric: Metric = rng() < 0.5 ? 'population' : 'area';
  const ask: Ask = options.ask ?? 'more';
  const { rivals } = options;
  const barred = options.barred ?? NONE;
  const fair = (a: GeoUnitRecord, b: GeoUnitRecord, stage: Stage): boolean => {
    const va = metricValue(a, metric);
    const vb = metricValue(b, metric);
    const ratio = Math.max(va, vb) / Math.max(1, Math.min(va, vb));
    const min = metric === 'population' ? Math.max(stage.population.min, populationFloor(a, b)) : stage.area.min;
    return a.id !== b.id && ratio >= min && ratio <= stage[metric].max;
  };
  /** A pair from this stage's window: with the carried place, or afresh (never with it); null if there is none. */
  const pick = (stage: Stage, carried: boolean, unusedOnly: boolean): Pair | null => {
    // In level 2 a province may always come back: there are 34 of them, against 163 countries.
    const open = (u: GeoUnitRecord): boolean =>
      u.id !== avoid && u.id !== carry?.id && !barred.has(u.id) && (!unusedOnly || !used.has(u.id) || (rivals !== undefined && isProvince(u)));
    // cell key → [pairs where the first side wins, pairs where it loses]
    const cells = new Map<string, Cell>();
    const add = (key: string, first: GeoUnitRecord, second: GeoUnitRecord): void => {
      const cell = cells.get(key) ?? [[], []];
      cell[metricValue(first, metric) > metricValue(second, metric) ? 0 : 1].push([first, second]);
      cells.set(key, cell);
    };
    if (carried && carry) {
      const opponents = rivals && isProvince(carry) ? rivals : pool;
      for (const b of opponents) if (open(b) && fair(carry, b, stage)) add(shownKey(b), carry, b);
    } else if (rivals) {
      // The first side is the province: it wins half the time, on each question, whatever the two names look like.
      const countries = rivals.filter(open);
      for (const province of pool.filter(open)) {
        const key = shownKey(province);
        for (const country of countries) if (fair(province, country, stage)) add(`${key}/${shownKey(country)}`, province, country);
      }
    } else {
      const candidates = pool.filter(open);
      for (let i = 0; i < candidates.length; i += 1) {
        for (let k = i + 1; k < candidates.length; k += 1) {
          const [x, y] = [candidates[i], candidates[k]];
          if (!fair(x, y, stage)) continue;
          const [kx, ky] = [shownKey(x), shownKey(y)];
          // First side: the one with the smaller key (or either, when they look alike).
          if (kx <= ky) add(`${kx}/${ky}`, x, y);
          else add(`${ky}/${kx}`, y, x);
        }
      }
    }
    const weighted = [...cells.values()].map((cell) => ({ cell, w: Math.min(cell[0].length, cell[1].length) })).filter((c) => c.w > 0);
    const total = weighted.reduce((sum, c) => sum + c.w, 0);
    if (!total) return null;
    let r = rng() * total;
    const chosen = weighted.find((c) => (r -= c.w) < 0) ?? weighted[weighted.length - 1];
    const side = chosen.cell[rng() < 0.5 ? 0 : 1];
    const [a, b] = side[Math.floor(rng() * side.length)];
    // Random side on screen, so position gives nothing away. (The balancing above is on "the first side
    // is larger"; whether the question asks for the larger or the smaller doesn't change that it's 50:50.)
    return rng() < 0.5 ? { a, b, metric, ask } : { a: b, b: a, metric, ask };
  };
  // This stage's window first; when it has nothing, one stage back at a time (a wider window), not wide open: China
  // is thin from stage 4 on (WM, 20 Dec 2026).
  const ladder = options.stage ? STAGES.slice(0, options.stage).reverse() : [NO_STAGE];
  // A carried place with no fair unused opponent starts a fresh pair: bringing a used place back made
  // "the returning place wins" a rule (it usually did, late in long chains; Gate 2, R11-2).
  // Once every place is used, any place may come back except the one that just won:
  // it won ~61% when it did (Gate 2, R12-5).
  for (const unusedOnly of [true, false]) {
    for (const stage of ladder) {
      const pair = (carry && unusedOnly ? pick(stage, true, true) : null) ?? pick(stage, false, unusedOnly);
      if (pair) return pair;
    }
  }
  // Nothing in any window (a small pool, late in a chain): any pair outside the margin of error, rather than stop.
  const last = pick(OPEN, false, false);
  if (last) return last;
  if (barred.size) return nextPair(pool, seed, carry, used, avoid, { ...options, barred: undefined });
  throw new Error('No playable pair');
};

/** The right answer: the place with the larger value, or the smaller when the question asks for less. */
export const winner = (pair: Pair): GeoUnitRecord => {
  const aLarger = metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric);
  return aLarger === ((pair.ask ?? 'more') === 'more') ? pair.a : pair.b;
};

/** Which place is on for the next pair, and for how many pairs in a row (null: a fresh pair). */
export type Carry = { id: string; stay: number } | null;

/** What a chain carries besides its length: China's countries, the chain at which level 2 began, the places barred. */
export type ChainState = { rivals?: GeoUnitRecord[]; levelUp?: number; barred?: ReadonlySet<string> };
const drawOptions = (chain: number, state: ChainState): DrawOptions => ({
  ask: askFor(chain),
  stage: stageAt(chain, state.levelUp),
  rivals: state.levelUp !== undefined && chain >= state.levelUp ? state.rivals : undefined,
  barred: state.barred,
});

/**
 * The chain at which China's level 2 begins, for the pair after `chain` right answers: already begun, or now (a
 * chain of LEVEL_UP, and the countries are here), or not yet.
 */
export const levelUpFor = (scope: GeoScope, chain: number, rivals: GeoUnitRecord[] | undefined, levelUp?: number): number | undefined =>
  levelUp ?? (scope === 'china' && chain >= LEVEL_UP && rivals?.length ? chain : undefined);

/**
 * The pair after a right answer, by the E3 rules: the place picked stays on unless it has been on for MAX_STAY
 * pairs already (then a fresh pair without it), and the pair comes from its stage's window.
 * `chain` is the number of right answers so far (the new pair's index).
 */
export const nextInChain = (
  pool: GeoUnitRecord[],
  seed: number,
  answered: Pair,
  carry: Carry,
  chain: number,
  used: Set<string>,
  state: ChainState = {},
): { pair: Pair; carry: Carry } => {
  const picked = winner(answered);
  const stay = carry?.id === picked.id ? carry.stay + 1 : 2;
  const keep = stay <= MAX_STAY;
  const options = drawOptions(chain, state);
  const pair = keep ? nextPair(pool, seed, picked, used, undefined, options) : nextPair(pool, seed, undefined, used, picked.id, options);
  const stayed = keep && (pair.a.id === picked.id || pair.b.id === picked.id);
  return { pair, carry: stayed ? { id: picked.id, stay } : null };
};

/** A pair with nothing carried over, for the pair after `chain` right answers: the first, or one in place of a pair left unanswered. */
export const freshPair = (pool: GeoUnitRecord[], seed: number, chain: number, used: Set<string> = new Set(), state: ChainState = {}): Pair =>
  nextPair(pool, seed, undefined, used, undefined, drawOptions(chain, state));

/** The first pair of a chain. */
export const firstPair = (pool: GeoUnitRecord[], seed: number): Pair => freshPair(pool, seed, 0);

export const isRight = (pair: Pair, choiceId: string): boolean => winner(pair).id === choiceId;
