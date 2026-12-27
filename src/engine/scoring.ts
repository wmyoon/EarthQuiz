// All scoring rules, as pure functions. Nothing here touches the DOM, so every line is covered by `npm test`.
//
// An answer has an exact score out of 5,000 and a mark out of 10 (WM, 22 Dec 2026). The mark is what a player
// sees; the exact score sets XP and says which of two equal marks was the closer answer. Both come from one table
// (PIN_EDGES_KM, ESTIMATE_EDGES): the furthest out an answer can be for each mark. The exact score runs in straight
// lines between the table's points, 5,000 at the edge of a 10, 4,500 at the edge of a 9 and so on down to 500 at
// the edge of a 1, then to nothing. A mark is the exact score over 500, rounded down, so the two can't disagree.
import { GeoScope } from '../types';

export const ROUND_MAX = 5000;
/** The exact score that makes one mark, and the most marks an answer earns. */
export const MARK_POINTS = 500;
export const MARK_MAX = ROUND_MAX / MARK_POINTS; // 10

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** An answer's mark out of 10, from its exact score. */
export const markOf = (score: number): number => clamp(Math.floor(score / MARK_POINTS), 0, MARK_MAX);
/** A round's marks: each answer's, added. Never the round's exact score over 500, which could be a mark more. */
export const marksOf = (scores: readonly number[]): number => scores.reduce((sum, score) => sum + markOf(score), 0);

/**
 * Where a best in marks is kept: under a new name beside the old one in points, which stays as it was and is never
 * converted (a converted best could be a mark or two out, and then couldn't be beaten fairly).
 */
export const marksBestKey = (key: string): string => `marks:${key}`;

/** A hint costs 2 marks; the button shows this before use. No hints in the Daily. */
export const HINT_MARKS = 2;
export const HINT_COST = HINT_MARKS * MARK_POINTS; // 1,000

/**
 * The exact score for an answer `out` from the truth, where `edges` are the furthest out for a 10, a 9 … a 1 and
 * `zero` is where the score reaches nothing. Rounded down: an answer just past an edge is under that edge's score.
 */
const fromTable = (out: number, edges: readonly number[], zero: number): number => {
  if (!(out > edges[0])) return ROUND_MAX;
  if (out >= zero) return 0;
  let i = 1;
  while (i < edges.length && out > edges[i]) i += 1;
  const from = edges[i - 1];
  const to = i < edges.length ? edges[i] : zero;
  return Math.floor(ROUND_MAX - (i - 1) * MARK_POINTS - MARK_POINTS * ((out - from) / (to - from)));
};

// --- A pin ----------------------------------------------------------------------------------------

/**
 * Kilometres outside the border, on the World map: the furthest for a 10 (inside), a 9, an 8 … a 1, and where the
 * exact score reaches nothing.
 */
export const PIN_EDGES_KM: readonly number[] = [0, 150, 300, 500, 750, 1000, 1500, 2000, 2500, 3500];
export const PIN_ZERO_KM = 5000;
/** On the map of China every distance is two fifths of the World's: a stated rule, not the map's measured size. */
const pinScale = (scope: GeoScope, km: number): number => (scope === 'china' ? (km * 2) / 5 : km);
export const pinEdgesKm = (scope: GeoScope): number[] => PIN_EDGES_KM.map((km) => pinScale(scope, km));
export const pinZeroKm = (scope: GeoScope): number => pinScale(scope, PIN_ZERO_KM);

/** 5,000 inside the border; outside it, by the table, from the kilometres to the border. */
export const scorePin = (distanceKm: number, inside: boolean, scope: GeoScope): number =>
  inside ? ROUND_MAX : fromTable(Math.max(0, distanceKm), pinEdgesKm(scope), pinZeroKm(scope));

/**
 * "Knew it" (spaced repetition Good, the speed bonus) needs the pin inside the border or within a 9's distance of
 * it (150 km on the World map, 60 km on China's): a pin in the neighbouring country isn't knowing where Laos is.
 */
export const knewItKm = (scope: GeoScope): number => pinEdgesKm(scope)[1];
export const knewItLocation = (distanceKm: number, inside: boolean, scope: GeoScope): boolean =>
  inside || distanceKm <= knewItKm(scope);

// --- Estimates ------------------------------------------------------------------------------------

/** Symmetric ratio: guessing half and guessing double are the same distance from the truth. */
export const estimateRatio = (guess: number, actual: number): number => Math.max(guess / actual, actual / guess);

/** Kept for callers that still think in "error" (ratio − 1). */
export const ratioError = (guess: number, actual: number): number => estimateRatio(guess, actual) - 1;

/** How many times too big or too small: the furthest for a 10, a 9 … a 1, and where the score reaches nothing. */
export const ESTIMATE_EDGES: readonly number[] = [1.1, 1.15, 1.2, 1.3, 1.4, 1.5, 1.75, 2, 2.5, 3];
export const ESTIMATE_ZERO = 4;

export const scoreEstimate = (guess: number, actual: number): number => {
  if (!(guess > 0) || !(actual > 0)) return 0;
  return fromTable(estimateRatio(guess, actual), ESTIMATE_EDGES, ESTIMATE_ZERO);
};

/** The rule under an estimate, in the table's terms. */
export const ESTIMATE_SCORING_TEXT = 'Full marks within 1.1 times. A medal up to double or half.';
// --- Names ----------------------------------------------------------------------------------------

export type NameKind = 'outline' | 'capital';
/**
 * A typed name that is nearly right: a 7 or a 4 for an outline, an 8 or a 5 for a capital. Another unit's exact name
 * always scores 0 ("That's Hebei"). A name picked from the list, as in the Daily, is right or wrong.
 */
export const scoreName = (kind: NameKind, match: { exact: boolean; confused: boolean; similarity: number }): number => {
  if (match.exact) return ROUND_MAX;
  if (match.confused) return 0;
  const [close, near] = kind === 'outline' ? [3500, 2000] : [4000, 2500];
  return match.similarity >= 0.9 ? close : match.similarity >= 0.78 ? near : 0;
};

// --- Guess-count modes (phase 2) ------------------------------------------------------------------

/** Silhouette: 10, 9, 7, 6, 4 and 3 marks by the guess that solved it (WM, 22 Dec 2026), so every solve wins a medal. */
export const GUESS_SCORES: readonly number[] = [5000, 4500, 3500, 3000, 2000, 1500];
export const scoreByGuesses = (guessesUsed: number, solved: boolean): number =>
  !solved || guessesUsed < 1 ? 0 : (GUESS_SCORES[guessesUsed - 1] ?? 0);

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

// --- Medals, and spaced-repetition ratings -------------------------------------------------------

/**
 * An answer's medal, by its mark: gold from 8, silver from 5, bronze from 3 (WM, 22 Dec 2026). The keys are the
 * words these bands had before (great is gold, good silver, close bronze, miss no medal) and are kept as they are
 * the class names and the sounds' names all over the app; no player sees them.
 */
export type ScoreBand = 'great' | 'good' | 'close' | 'miss';
export const GOLD_MARK = 8;
export const SILVER_MARK = 5;
export const BRONZE_MARK = 3;
export const scoreBand = (score: number): ScoreBand => {
  const mark = markOf(score);
  return mark >= GOLD_MARK ? 'great' : mark >= SILVER_MARK ? 'good' : mark >= BRONZE_MARK ? 'close' : 'miss';
};

/** The medal's word. A 1 or a 2 still scores, with no medal; "miss" means 0 only (WM, 22 Dec 2026). */
export const MEDAL_WORD: Record<ScoreBand, string> = { great: 'gold', good: 'silver', close: 'bronze', miss: 'no medal' };
export const medalWord = (score: number): string => (markOf(score) === 0 ? 'miss' : MEDAL_WORD[scoreBand(score)]);
/** "4 out of 10 · bronze": an answer's mark and its medal, in words. */
export const markText = (score: number): string => `${markOf(score)} out of ${MARK_MAX} · ${medalWord(score)}`;
/** The share text's discs: the medals' colours, and black for none (emoji has no grey disc, so silver is white). */
export const MEDAL_DISC: Record<ScoreBand, string> = { great: '🟡', good: '⚪', close: '🟤', miss: '⚫' };

export type SrsRating = 'again' | 'hard' | 'good' | 'easy';
/**
 * How soon practice brings a place back keeps its own lines, left where they were when the medals' lines moved.
 * Score → FSRS rating: ≥ 4,000 Good (a clean 5,000 without a hint is Easy), 2,000–3,999 Hard,
 * under 2,000 Again. `knewIt` caps the rating at Hard when the score was high but the answer was not
 * really known (a pin in the neighbouring country, a misspelt name).
 */
export const srsRating = (score: number, hintUsed: boolean, knewIt: boolean): SrsRating => {
  const byScore: SrsRating = score >= ROUND_MAX && !hintUsed ? 'easy' : score >= 4000 ? 'good' : score >= 2000 ? 'hard' : 'again';
  if (!knewIt && (byScore === 'good' || byScore === 'easy')) return 'hard';
  return byScore;
};

/** A strong answer, which is a gold one: the answers under it are offered for practice, and a place counts its last. */
export const STRONG_SCORE = 4000;
