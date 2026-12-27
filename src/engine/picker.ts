// Which places a round asks about. Moved out of App.tsx unchanged in behaviour, except that the
// "missed last time" threshold follows the 5,000-point scale.
import { haversineDistanceKm } from '../lib/geo';
import { mulberry32 } from '../lib/random';
import { shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord, QuizDimension, UnitProgress } from '../types';
import { STRONG_SCORE } from './scoring';

export type RoundQuestion = {
  dimension: QuizDimension;
  unit: GeoUnitRecord;
  choiceOptionIds?: string[];
  /** Pinpoint, China, Chinese and Short names: the Chinese the place is asked by (吉林省 or 吉), in place of its English name. */
  askedAs?: string;
};

export const shuffled = <T,>(values: readonly T[], rng: () => number): T[] => {
  const copy = [...values];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/** Distractors are the geographically nearest units, so the choice can't be made by elimination. */
export const buildChoiceOptionIds = (units: GeoUnitRecord[], answer: GeoUnitRecord, rng: () => number): string[] => {
  const nearest = units
    .filter((unit) => unit.id !== answer.id)
    .map((unit) => ({ unit, d: haversineDistanceKm(unit.centroid, answer.centroid) }))
    .sort((a, b) => a.d - b.d || (a.unit.id < b.unit.id ? -1 : 1))
    .slice(0, 5);
  const distractors = shuffled(nearest, rng)
    .slice(0, 3)
    .map((item) => item.unit);

  return shuffled([answer, ...distractors], rng).map((unit) => unit.id);
};

/**
 * Familiarity weight: micro-states still appear, but far less often than major countries,
 * so a first round isn't Tuvalu, Nauru and Palau.
 */
export const unitWeight = (unit: GeoUnitRecord, scope: GeoScope): number => {
  if (scope !== 'world') {
    return 1;
  }

  const logPop = Math.log10(Math.max(1, unit.population.value));
  return Math.min(4, Math.max(0.35, logPop - 4.6));
};

/**
 * Spaced-repetition nudge from the player's history: misses come back more often, unseen units
 * are slightly favoured, and mastered units rest for a few days before they return at normal odds.
 * (Only for a place with no FSRS cards yet: srs.ts weighs the others.)
 */
export const historyWeight = (history: UnitProgress | undefined, now = Date.now()): number => {
  if (!history) {
    return 1.2;
  }
  if (history.lastScore < STRONG_SCORE) {
    return 1.8;
  }
  const daysSince = (now - Date.parse(history.lastPlayedAt)) / 86_400_000;
  return daysSince > 4 ? 1 : 0.4;
};

/** Optional per-place repetition weight (FSRS, see srs.ts); null = no cards yet, use the history weight. */
export type RepetitionWeight = (unitId: string) => number | null;

const weightedPick = (
  pool: GeoUnitRecord[],
  scope: GeoScope,
  rng: () => number,
  history: Record<string, UnitProgress>,
  repetition?: RepetitionWeight,
): GeoUnitRecord => {
  const weights = pool.map(
    (unit) => unitWeight(unit, scope) * (repetition?.(unit.id) ?? historyWeight(history[`${scope}:${unit.id}`])),
  );
  const total = weights.reduce((sum, w) => sum + w, 0);
  let r = rng() * total;
  for (let i = 0; i < pool.length; i += 1) {
    r -= weights[i];
    if (r <= 0) {
      return pool[i];
    }
  }
  return pool[pool.length - 1];
};

/** "What is the capital of Tianjin?" answers itself (city-states, municipalities, SARs). */
export const capitalIsInName = (unit: GeoUnitRecord): boolean =>
  shortEnglishName(unit.name).toLowerCase().includes(unit.capitalPrimary.toLowerCase()) ||
  unit.capitalPrimary.toLowerCase().includes(shortEnglishName(unit.name).toLowerCase());

export const buildRoundQuestions = (
  scope: GeoScope,
  units: GeoUnitRecord[],
  dimensions: QuizDimension[],
  seedValue: number,
  avoidUnitIds: Set<string>,
  history: Record<string, UnitProgress>,
  repetition?: RepetitionWeight,
): RoundQuestion[] => {
  const rng = mulberry32(seedValue);
  const shuffledDimensions = shuffled([...dimensions], mulberry32(seedValue + 71));
  const used = new Set<string>();

  return shuffledDimensions.map((dimension) => {
    const base =
      dimension === 'chineseName'
        ? units.filter((candidate) => Boolean(candidate.nameLocal && candidate.nameLocal.trim()))
        : dimension === 'capital'
          ? units.filter((candidate) => !capitalIsInName(candidate))
          : units;
    const pool = base.length > 0 ? base : units;
    // Every question in a round uses a different unit, and avoids the previous round's units where possible.
    const fresh = pool.filter((unit) => !used.has(unit.id) && !avoidUnitIds.has(unit.id));
    const candidates = fresh.length > 0 ? fresh : pool.filter((unit) => !used.has(unit.id));
    const unit = weightedPick(candidates.length > 0 ? candidates : pool, scope, rng, history, repetition);
    used.add(unit.id);

    const question: RoundQuestion = { dimension, unit };
    if (dimension === 'chineseName') {
      question.choiceOptionIds = buildChoiceOptionIds(pool, unit, rng);
    }
    return question;
  });
};
