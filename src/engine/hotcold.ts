// Hot & Cold: find the mystery place with unlimited guesses. Each guess is painted from cold to hot by the
// shortest border-to-border distance to the target (neighbours are 0 km, the hottest). Scoring: 5,000 for
// a first-guess solve, −150 per extra guess, never below 500 (scoreByGuesses in scoring.ts).
import { distanceToGeometryKm, isPointInsideGeometry } from '../lib/geo';
import { GeoScope, RegionGeometry } from '../types';
import { scoreByGuesses } from './scoring';

/** Distance at which a guess is fully cold. */
export const COLD_KM: Record<GeoScope, number> = { world: 12_000, china: 3_000 };

const vertices = (geometry: RegionGeometry): number[][] =>
  (geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][])).flat(2);

/**
 * Shortest distance between two shapes' borders in km (0 if they touch or overlap). Computed on the
 * globe set's coarse shapes: these are clues, not scores, so a few km of simplification don't matter.
 */
export const borderDistanceKm = (a: RegionGeometry, b: RegionGeometry): number => {
  const va = vertices(a);
  const vb = vertices(b);
  if (va.some(([lng, lat]) => isPointInsideGeometry({ lng, lat }, b)) || vb.some(([lng, lat]) => isPointInsideGeometry({ lng, lat }, a))) {
    return 0;
  }
  let best = Infinity;
  for (const [lng, lat] of va) best = Math.min(best, distanceToGeometryKm({ lng, lat }, b));
  for (const [lng, lat] of vb) best = Math.min(best, distanceToGeometryKm({ lng, lat }, a));
  // Shared borders in the globe set are identical vertices, so neighbours measure 0; allow a hair of slack.
  return best < 1 ? 0 : best;
};

/** 0 (cold) – 1 (hot). Square-root easing, so the last few hundred km show clearly. */
export const warmth = (scope: GeoScope, distanceKm: number): number =>
  Math.max(0, Math.min(1, 1 - Math.sqrt(Math.min(distanceKm, COLD_KM[scope]) / COLD_KM[scope])));

export const WORDS: Array<[number, string]> = [
  [0.999, 'touching'],
  [0.85, 'very hot'],
  [0.65, 'hot'],
  [0.45, 'warm'],
  [0.25, 'cool'],
  [0, 'cold'],
];

/** A word for the warmth, so colour is never the only signal. */
export const warmthWord = (w: number): string => WORDS.find(([min]) => w >= min)?.[1] ?? 'cold';

/** Cold #2c6e9e → hot #c23b22, as an sRGB mix. */
export const warmthColour = (w: number): string => {
  const cold = [0x2c, 0x6e, 0x9e];
  const hot = [0xc2, 0x3b, 0x22];
  const mix = cold.map((c, i) => Math.round(c + (hot[i] - c) * w));
  return `#${mix.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
};

export const hotColdScore = (guessesUsed: number, solved: boolean): number => scoreByGuesses(guessesUsed, solved, 'hotCold');
