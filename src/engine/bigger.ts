// Bigger or Smaller: a chain of pairs ("which has more people?" / "which is bigger?") that runs until the
// first wrong answer. Each right answer is worth 1,000 (so XP = chain length × 10).
import { mulberry32 } from '../lib/random';
import { shortEnglishName } from '../lib/strings';
import { shuffled } from './picker';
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
 * The next pair. The previous right answer carries over as one side (as in higher-or-lower games), the
 * metric is random, and near-ties are skipped. A coin decides whether the carried place is the larger
 * one, and the opponent is drawn to make it so: otherwise the last winner (biased large) would win most
 * pairs, and "always pick the one you've seen" would beat chance with no knowledge (Gate 2, R5-1).
 */
export const nextPair = (pool: GeoUnitRecord[], seed: number, carry?: GeoUnitRecord, used: Set<string> = new Set()): Pair => {
  const rng = mulberry32(seed);
  const carryWins = rng() < 0.5;
  // The metric is drawn once, apart from the coin: re-drawing it per attempt made a switch of metric
  // more likely when the carried place had to lose, so the metric leaked the answer (Gate 2, R6-1).
  const metric: Metric = rng() < 0.5 ? 'population' : 'area';
  // A second coin: whether the place with the shorter name wins. Long names are mostly small places
  // ("Central African Republic" vs "Chad"), so "pick the shorter name" beat chance (Gate 2, R9-1).
  const shorterWins = rng() < 0.5;
  const nameFits = (a: GeoUnitRecord, b: GeoUnitRecord, aWins: boolean): boolean => {
    const la = nameLength(a);
    const lb = nameLength(b);
    // Names within NAME_GAP characters only, so no length bucket gives an edge either.
    return Math.abs(la - lb) <= NAME_GAP && (la === lb || (la < lb) === (aWins === shorterWins));
  };
  const fair = (a: GeoUnitRecord, b: GeoUnitRecord, metric: Metric, strict: boolean): boolean => {
    if (a.id === b.id) return false;
    const va = metricValue(a, metric);
    const vb = metricValue(b, metric);
    if (Math.max(va, vb) / Math.max(1, Math.min(va, vb)) < MIN_RATIO) return false;
    if (strict && !nameFits(a, b, va > vb)) return false;
    return !carry || !strict || va > vb === carryWins;
  };
  // A carried place that can't go either way on this metric (the most populous place can't lose on
  // population) starts a fresh pair instead, decided before the coin is looked at; otherwise the restarts
  // would skew which outcome carried pairs show (Gate 2, R7-4).
  if (carry) {
    // Every combination of the two coins must be possible, so restarts don't skew either one.
    const fits = (b: GeoUnitRecord, wins: boolean, shortWins: boolean): boolean => {
      const va = metricValue(carry, metric);
      const vb = metricValue(b, metric);
      if (b.id === carry.id || Math.max(va, vb) / Math.max(1, Math.min(va, vb)) < MIN_RATIO || va > vb !== wins) return false;
      const lc = nameLength(carry);
      const lb = nameLength(b);
      return Math.abs(lc - lb) <= NAME_GAP && (lc === lb || (lc < lb) === (wins === shortWins));
    };
    const combos: Array<[boolean, boolean]> = [[true, true], [true, false], [false, true], [false, false]];
    if (!combos.every(([w, sw]) => pool.some((b) => fits(b, w, sw)))) return nextPair(pool, seed + 1, undefined, used);
  }
  // Random side for the carried place, so its position gives nothing away.
  const place = (a: GeoUnitRecord, b: GeoUnitRecord, metric: Metric): Pair => (rng() < 0.5 ? { a, b, metric } : { a: b, b: a, metric });
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const a = carry ?? pool[Math.floor(rng() * pool.length)];
    const b = pool[Math.floor(rng() * pool.length)];
    if (used.has(b.id) || !fair(a, b, metric, true)) continue;
    return place(a, b, metric);
  }
  // Every place used (a long chain, Gate 2 R2-3) or unlucky draws: places come round again. A full
  // search with the same metric and coin, so a long chain never dead-ends.
  const fresh = pool.filter((u) => !used.has(u.id));
  for (const candidates of [fresh, pool]) {
    const anchors = carry ? [carry] : shuffled(pool, rng);
    for (const a of anchors) {
      for (const b of shuffled(candidates, rng)) {
        if (fair(a, b, metric, true)) return place(a, b, metric);
      }
    }
  }
  throw new Error('No playable pair');
};

/** Largest difference in name length within a pair (Gate 2, R9-1). */
export const NAME_GAP = 4;

/** The name as shown on the card (English short name). */
const nameLength = (unit: GeoUnitRecord): number => shortEnglishName(unit.name).length;

/** The place with the larger value. */
export const winner = (pair: Pair): GeoUnitRecord =>
  metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric) ? pair.a : pair.b;

export const isRight = (pair: Pair, choiceId: string): boolean => winner(pair).id === choiceId;
