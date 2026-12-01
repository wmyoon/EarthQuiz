// Bigger or Smaller: a chain of pairs ("which has more people?" / "which is bigger?") that runs until the
// first wrong answer. Each right answer is worth 1,000 (so XP = chain length × 10).
import { mulberry32 } from '../lib/random';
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
  const fair = (a: GeoUnitRecord, b: GeoUnitRecord, metric: Metric, strict: boolean): boolean => {
    if (a.id === b.id) return false;
    const va = metricValue(a, metric);
    const vb = metricValue(b, metric);
    if (Math.max(va, vb) / Math.max(1, Math.min(va, vb)) < MIN_RATIO) return false;
    return !carry || !strict || va > vb === carryWins;
  };
  // Random side for the carried place, so its position gives nothing away.
  const place = (a: GeoUnitRecord, b: GeoUnitRecord, metric: Metric): Pair => (rng() < 0.5 ? { a, b, metric } : { a: b, b: a, metric });
  for (let attempt = 0; attempt < 500; attempt += 1) {
    const metric: Metric = rng() < 0.5 ? 'population' : 'area';
    const a = carry ?? pool[Math.floor(rng() * pool.length)];
    const b = pool[Math.floor(rng() * pool.length)];
    if (used.has(b.id) || !fair(a, b, metric, true)) continue;
    return place(a, b, metric);
  }
  // Every place used (a long chain, Gate 2 R2-3) or unlucky draws: places come round again. A full
  // search, so a long chain never dead-ends while any fair pair exists (the coin is kept if it can be).
  const fresh = pool.filter((u) => !used.has(u.id));
  for (const strict of [true, false]) {
    for (const candidates of [fresh, pool]) {
      const anchors = carry ? [carry] : shuffled(pool, rng);
      for (const a of anchors) {
        for (const b of shuffled(candidates, rng)) {
          for (const metric of shuffled(['population', 'area'] as Metric[], rng)) {
            if (fair(a, b, metric, strict)) return place(a, b, metric);
          }
        }
      }
    }
  }
  throw new Error('No playable pair');
};

/** The place with the larger value. */
export const winner = (pair: Pair): GeoUnitRecord =>
  metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric) ? pair.a : pair.b;

export const isRight = (pair: Pair, choiceId: string): boolean => winner(pair).id === choiceId;
