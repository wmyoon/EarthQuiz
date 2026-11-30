// All scoring rules, as pure functions on the 5,000-point round scale (25,000 for a five-round match).
// Nothing here touches the DOM, so every curve is covered by `npm test`.
import { haversineDistanceKm } from '../lib/geo';
import { GeoUnitRecord } from '../types';

export const ROUND_MAX = 5000;
/** A hint costs 15% of the round maximum; the button shows this before use. */
export const HINT_COST = Math.round(ROUND_MAX * 0.15); // 750

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

// --- Distance -------------------------------------------------------------------------------------

/**
 * Diagonal of the scope's bounding box in km, from the data itself (corner-to-corner great circle).
 * World ≈ 15,518 km, China ≈ 6,508 km with the shipped registries, so China is automatically tighter.
 */
const diagonalCache = new WeakMap<readonly GeoUnitRecord[], number>();
export const scopeDiagonalKm = (units: readonly GeoUnitRecord[]): number => {
  const cached = diagonalCache.get(units);
  if (cached) return cached;
  let minLng = 180, minLat = 90, maxLng = -180, maxLat = -90;
  const visit = (coords: unknown): void => {
    if (Array.isArray(coords) && typeof coords[0] === 'number') {
      const [lng, lat] = coords as number[];
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    } else if (Array.isArray(coords)) {
      coords.forEach(visit);
    }
  };
  units.forEach((unit) => visit(unit.geometry.coordinates));
  const diagonal = haversineDistanceKm({ lng: minLng, lat: minLat }, { lng: maxLng, lat: maxLat });
  const value = Number.isFinite(diagonal) && diagonal > 0 ? diagonal : WORLD_DIAGONAL_KM;
  diagonalCache.set(units, value);
  return value;
};

/** Fallbacks matching the shipped data, for callers without a registry (tests, the samples). */
export const WORLD_DIAGONAL_KM = 15_518;
export const CHINA_DIAGONAL_KM = 6_508;

/** GeoGuessr-style decay: 5,000 inside the border, else round(5000 · e^(−10·d/D)), d = km to the border. */
export const scoreDistance = (distanceKm: number, inside: boolean, diagonalKm: number): number => {
  if (inside) return ROUND_MAX;
  const d = Math.max(0, distanceKm);
  return Math.round(ROUND_MAX * Math.exp((-10 * d) / diagonalKm));
};

/**
 * Decision D5: the score keeps the gentle decay, but "knew it" (spaced repetition Good, speed bonus)
 * needs the pin inside the border or within 1% of D (≈155 km World, ≈65 km China). Otherwise a pin
 * in the neighbouring country would count as knowing where Laos is.
 */
export const KNEW_IT_FRACTION = 0.01;
export const knewItLocation = (distanceKm: number, inside: boolean, diagonalKm: number): boolean =>
  inside || distanceKm <= KNEW_IT_FRACTION * diagonalKm;

// --- Estimates ------------------------------------------------------------------------------------

/** Symmetric ratio: guessing half and guessing double are the same distance from the truth. */
export const estimateRatio = (guess: number, actual: number): number => Math.max(guess / actual, actual / guess);

/** Kept for callers that still think in "error" (ratio − 1). */
export const ratioError = (guess: number, actual: number): number => estimateRatio(guess, actual) - 1;

// Control points on the old tiers (×50), plus a taper to 0 at ×4 so ×3 is not a cliff (decision D4).
const ESTIMATE_POINTS: Array<[ratio: number, score: number]> = [
  [1.1, 5000],
  [1.25, 3750],
  [1.5, 2500],
  [2, 1500],
  [3, 500],
  [4, 0],
];

/**
 * Monotone cubic (Fritsch–Carlson / PCHIP) through the control points in log-ratio space, with flat
 * ends so the curve meets 5,000 and 0 smoothly. Monotone: a better guess can never score less.
 */
const estimateCurve = (() => {
  const xs = ESTIMATE_POINTS.map(([r]) => Math.log(r));
  const ys = ESTIMATE_POINTS.map(([, s]) => s);
  const n = xs.length;
  const h = xs.slice(1).map((x, i) => x - xs[i]);
  const delta = h.map((hi, i) => (ys[i + 1] - ys[i]) / hi);
  const m = new Array<number>(n).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    if (delta[i - 1] * delta[i] > 0) {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    }
  }
  return (logRatio: number): number => {
    if (logRatio <= xs[0]) return ys[0];
    if (logRatio >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (logRatio > xs[i + 1]) i += 1;
    const t = (logRatio - xs[i]) / h[i];
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] +
      (t3 - 2 * t2 + t) * h[i] * m[i] +
      (-2 * t3 + 3 * t2) * ys[i + 1] +
      (t3 - t2) * h[i] * m[i + 1]
    );
  };
})();

export const scoreEstimate = (guess: number, actual: number): number => {
  if (!(guess > 0) || !(actual > 0)) return 0;
  return Math.round(clamp(estimateCurve(Math.log(estimateRatio(guess, actual))), 0, ROUND_MAX));
};

/** The control points, for on-screen "how scoring works" text. */
export const ESTIMATE_SCORING_TEXT = 'Full marks within ×1.1; ×1.25 → 3,750 · ×1.5 → 2,500 · ×2 → 1,500 · ×3 → 500 · ×4 → 0.';

// --- Names ----------------------------------------------------------------------------------------

export type NameKind = 'outline' | 'capital';
/** The existing partial-credit tiers, ×50. Another unit's exact name always scores 0 ("That's Hebei"). */
export const scoreName = (kind: NameKind, match: { exact: boolean; confused: boolean; similarity: number }): number => {
  if (match.exact) return ROUND_MAX;
  if (match.confused) return 0;
  const [close, near] = kind === 'outline' ? [3500, 2000] : [4000, 2500];
  return match.similarity >= 0.9 ? close : match.similarity >= 0.78 ? near : 0;
};

// --- Guess-count modes (phase 2) ------------------------------------------------------------------

/** Silhouette: −800 per extra guess over six tries. Hot & Cold: −150 per extra guess, floor 500. */
export const scoreByGuesses = (guessesUsed: number, solved: boolean, mode: 'silhouette' | 'hotCold'): number => {
  if (!solved || guessesUsed < 1) return 0;
  if (mode === 'silhouette') return Math.max(0, ROUND_MAX - (guessesUsed - 1) * 800);
  return Math.max(500, ROUND_MAX - (guessesUsed - 1) * 150);
};

// --- Hints and speed ------------------------------------------------------------------------------

export const applyHint = (score: number, hintUsed: boolean): number => (hintUsed ? Math.max(0, score - HINT_COST) : score);

export const SPEED_POT = 500;
/**
 * Timed modes only (decision D3: paid on top, shown as its own line). Kahoot's curve: never below half
 * the pot for a qualifying answer, the full pot under 0.5 s, and nothing unless the base is ≥ 4,000.
 */
export const speedBonus = (baseScore: number, seconds: number, timerSeconds: number): number => {
  if (baseScore < 4000 || timerSeconds <= 0) return 0;
  if (seconds <= 0.5) return SPEED_POT;
  const t = clamp(seconds, 0, timerSeconds);
  return Math.round(SPEED_POT * (1 - t / timerSeconds / 2));
};

// --- Bands, glyphs and spaced-repetition ratings -------------------------------------------------

export type ScoreBand = 'great' | 'good' | 'close' | 'miss';
export const scoreBand = (score: number): ScoreBand =>
  score >= 4000 ? 'great' : score >= 2000 ? 'good' : score >= 500 ? 'close' : 'miss';

/** Colour is never the only signal: each band has a glyph, a word and a share square. */
export const BAND_GLYPH: Record<ScoreBand, string> = { great: '●', good: '◐', close: '○', miss: '✕' };
export const BAND_LABEL: Record<ScoreBand, string> = { great: 'Great', good: 'Good', close: 'Close', miss: 'Miss' };
export const BAND_SQUARE: Record<ScoreBand, string> = { great: '🟩', good: '🟨', close: '🟧', miss: '⬛' };

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';
/**
 * Score → FSRS rating: ≥ 4,000 Good (a clean 5,000 without a hint is Easy), 2,000–3,999 Hard,
 * under 2,000 Again. `knewIt` caps the rating at Hard when the score was high but the answer was not
 * really known (a pin in the neighbouring country, a misspelt name).
 */
export const srsRating = (score: number, hintUsed: boolean, knewIt: boolean): SrsRating => {
  const byScore: SrsRating = score >= ROUND_MAX && !hintUsed ? 'easy' : score >= 4000 ? 'good' : score >= 2000 ? 'hard' : 'again';
  if (!knewIt && (byScore === 'good' || byScore === 'easy')) return 'hard';
  return byScore;
};

/** A strong answer: used for "misses to practise" and the per-place "last answer was strong" count. */
export const STRONG_SCORE = 4000;
