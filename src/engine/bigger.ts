// Bigger or Smaller: a chain of pairs ("which has more people?" / "which is bigger?") that runs until the
// first wrong answer. Each right answer is worth 1,000 (so XP = chain length × 10).
import { mulberry32 } from '../lib/random';
import { shortChineseName, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord } from '../types';
import { inTier } from './pinpoint';

export type Metric = 'population' | 'area';
export type Pair = { a: GeoUnitRecord; b: GeoUnitRecord; metric: Metric };

export const PAIR_POINTS = 1000;
/** Pairs closer than this ratio are never asked: the answer would be a coin-flip, not knowledge. */
export const MIN_RATIO = 1.05;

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
): Pair => {
  const rng = mulberry32(seed);
  const metric: Metric = rng() < 0.5 ? 'population' : 'area';
  const fair = (a: GeoUnitRecord, b: GeoUnitRecord): boolean => {
    const va = metricValue(a, metric);
    const vb = metricValue(b, metric);
    return a.id !== b.id && Math.max(va, vb) / Math.max(1, Math.min(va, vb)) >= MIN_RATIO;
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
    // Random side on screen, so position gives nothing away.
    return rng() < 0.5 ? { a, b, metric } : { a: b, b: a, metric };
  };
  const fresh = pool.filter((u) => !used.has(u.id) && u.id !== carry?.id);
  // A carried place with no fair unused opponent starts a fresh pair: bringing a used place back made
  // "the returning place wins" a rule (it usually did, late in long chains; Gate 2, R11-2).
  // Without a carry, once every place is used, any place may come back except the one that just won:
  // it won ~61% when it did (Gate 2, R12-5).
  const pair = pick(fresh.filter((u) => u.id !== avoid)) ?? (carry ? null : pick(pool.filter((u) => u.id !== avoid)));
  if (pair) return pair;
  if (carry) return nextPair(pool, seed + 1, undefined, used, carry.id);
  throw new Error('No playable pair');
};

/** The place with the larger value. */
export const winner = (pair: Pair): GeoUnitRecord =>
  metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric) ? pair.a : pair.b;

export const isRight = (pair: Pair, choiceId: string): boolean => winner(pair).id === choiceId;
