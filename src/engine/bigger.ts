// Bigger or Smaller: a chain of pairs that runs until the first wrong answer. Each right answer is worth
// 1,000 (a chain of 1 or more earns practice XP; engine/levels.ts).
//
// Phase 3e/3f (WM #4: "gets boring if one of the comparators is obviously huge"): the question alternates
// between "more / larger" and "fewer / smaller", the place you picked stays on (at most MAX_STAY pairs in
// a row), and pairs come from a size-ratio band that narrows as the chain grows (5× → 2.5×), never closer
// than 1.2×. So a giant no longer sits on screen winning every round, and the obvious pairs are gone.
import { mulberry32 } from '../lib/random';
import { shortChineseName, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord } from '../types';
import { inTier } from './pinpoint';

export type Metric = 'population' | 'area';
/** "more": which has more people / is larger; "less": which has fewer / is smaller. */
export type Ask = 'more' | 'less';
export type Pair = { a: GeoUnitRecord; b: GeoUnitRecord; metric: Metric; ask?: Ask };

export const PAIR_POINTS = 1000;
/** Pairs closer than this ratio are never asked: the answer would be a coin-flip, not knowledge. */
export const MIN_RATIO = 1.2;
/** The most pairs in a row one place stays on screen. */
export const MAX_STAY = 3;

/** The widest ratio allowed in a pair at this point of the chain: 5× at the start, down to 2.5×. */
export const ratioBand = (chain: number): number => Math.max(2.5, 5 - 0.25 * chain);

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
export const nextPair = (
  pool: GeoUnitRecord[],
  seed: number,
  carry?: GeoUnitRecord,
  used: Set<string> = new Set(),
  /** A place left out entirely: the carried place, when its pair started afresh (R12-5). */
  avoid?: string,
  options: { ask?: Ask; maxRatio?: number } = {},
): Pair => {
  const rng = mulberry32(seed);
  const metric: Metric = rng() < 0.5 ? 'population' : 'area';
  const ask: Ask = options.ask ?? 'more';
  let maxRatio = options.maxRatio ?? Infinity;
  const fair = (a: GeoUnitRecord, b: GeoUnitRecord): boolean => {
    const va = metricValue(a, metric);
    const vb = metricValue(b, metric);
    const ratio = Math.max(va, vb) / Math.max(1, Math.min(va, vb));
    return a.id !== b.id && ratio >= MIN_RATIO && ratio <= maxRatio;
  };
  const pick = (candidates: GeoUnitRecord[]): Pair | null => {
    // cell key → [pairs where the first side wins, pairs where it loses]
    const cells = new Map<string, [Array<[GeoUnitRecord, GeoUnitRecord]>, Array<[GeoUnitRecord, GeoUnitRecord]>]>();
    const add = (key: string, first: GeoUnitRecord, second: GeoUnitRecord): void => {
      const cell = cells.get(key) ?? [[], []];
      cell[metricValue(first, metric) > metricValue(second, metric) ? 0 : 1].push([first, second]);
      cells.set(key, cell);
    };
    if (carry) {
      for (const b of candidates) if (fair(carry, b)) add(shownKey(b), carry, b);
    } else {
      for (let i = 0; i < candidates.length; i += 1) {
        for (let k = i + 1; k < candidates.length; k += 1) {
          const [x, y] = [candidates[i], candidates[k]];
          if (!fair(x, y)) continue;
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
  const fresh = pool.filter((u) => !used.has(u.id) && u.id !== carry?.id);
  // A carried place with no fair unused opponent starts a fresh pair: bringing a used place back made
  // "the returning place wins" a rule (it usually did, late in long chains; Gate 2, R11-2).
  // Without a carry, once every place is used, any place may come back except the one that just won:
  // it won ~61% when it did (Gate 2, R12-5).
  const pair = pick(fresh.filter((u) => u.id !== avoid)) ?? (carry ? null : pick(pool.filter((u) => u.id !== avoid)));
  if (pair) return pair;
  if (carry) return nextPair(pool, seed + 1, undefined, used, carry.id, options);
  // Nothing in the band at all (a small pool, late in a chain): widen it rather than stop.
  if (Number.isFinite(maxRatio)) {
    maxRatio = Infinity;
    return nextPair(pool, seed, undefined, used, avoid, { ask });
  }
  throw new Error('No playable pair');
};

/** The right answer: the place with the larger value, or the smaller when the question asks for less. */
export const winner = (pair: Pair): GeoUnitRecord => {
  const aLarger = metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric);
  return aLarger === ((pair.ask ?? 'more') === 'more') ? pair.a : pair.b;
};

/** Which place is on for the next pair, and for how many pairs in a row (null: a fresh pair). */
export type Carry = { id: string; stay: number } | null;

/**
 * The pair after a right answer, by the E3 rules: the question flips, the place picked stays on unless it
 * has been on for MAX_STAY pairs already (then a fresh pair without it), and the ratio band narrows.
 * `chain` is the number of right answers so far (the new pair's index).
 */
export const nextInChain = (
  pool: GeoUnitRecord[],
  seed: number,
  answered: Pair,
  carry: Carry,
  chain: number,
  used: Set<string>,
): { pair: Pair; carry: Carry } => {
  const picked = winner(answered);
  const stay = carry?.id === picked.id ? carry.stay + 1 : 2;
  const keep = stay <= MAX_STAY;
  const options = { ask: askFor(chain), maxRatio: ratioBand(chain) };
  const pair = keep ? nextPair(pool, seed, picked, used, undefined, options) : nextPair(pool, seed, undefined, used, picked.id, options);
  const stayed = keep && (pair.a.id === picked.id || pair.b.id === picked.id);
  return { pair, carry: stayed ? { id: picked.id, stay } : null };
};

/** The first pair of a chain. */
export const firstPair = (pool: GeoUnitRecord[], seed: number): Pair =>
  nextPair(pool, seed, undefined, new Set(), undefined, { ask: askFor(0), maxRatio: ratioBand(0) });

export const isRight = (pair: Pair, choiceId: string): boolean => winner(pair).id === choiceId;
