type ScoreTier = {
  max: number;
  score: number;
};

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

const scoreFromTiers = (value: number, tiers: ScoreTier[]): number => {
  for (const tier of tiers) {
    if (value <= tier.max) {
      return tier.score;
    }
  }

  return 0;
};

export const scoreLocation = (
  distanceKm: number,
  options?: {
    smallRegion?: boolean;
    /** Distance at which the score reaches zero. World maps need far more slack than a single-country map. */
    zeroCreditKm?: number;
  },
): number => {
  const fullCreditKm = options?.smallRegion ? 60 : 40;
  const zeroCreditKm = Math.max(fullCreditKm + 1, options?.zeroCreditKm ?? 250);

  if (distanceKm <= fullCreditKm) {
    return 100;
  }

  if (distanceKm >= zeroCreditKm) {
    return 0;
  }

  const score = 1 - (distanceKm - fullCreditKm) / (zeroCreditKm - fullCreditKm);
  return Math.round(clamp(score, 0, 1) * 100);
};

/**
 * Estimate tiers are applied to the symmetric ratio error  e = max(guess/actual, actual/guess) - 1,
 * so guessing half and guessing double are treated alike (|g-a|/a capped underestimates at 100%
 * error while overestimates were unbounded: half scored 30, double scored 0).
 */
const sharedEstimateTiers: ScoreTier[] = [
  { max: 0.1, score: 100 }, // within ×1.1
  { max: 0.25, score: 75 }, // within ×1.25
  { max: 0.5, score: 50 }, // within ×1.5
  { max: 1, score: 30 }, // within ×2
  { max: 2, score: 10 }, // within ×3
];

export const ratioError = (guess: number, actual: number): number => Math.max(guess / actual, actual / guess) - 1;

export const scorePopulation = (relativeError: number): number =>
  scoreFromTiers(relativeError, sharedEstimateTiers);

export const scoreArea = (relativeError: number): number =>
  scoreFromTiers(relativeError, sharedEstimateTiers);

/** Zero-credit radius per scope: ~1,200 km on a world map, ~400 km on the China map. */
export const locationZeroCreditKm = (scope: 'world' | 'china'): number => (scope === 'world' ? 1200 : 400);

/** Three-band colour class shared by feedback chips, summary rows and progress dots. */
export const scoreBand = (score: number): 'strong' | 'medium' | 'weak' => {
  if (score >= 75) {
    return 'strong';
  }

  if (score >= 30) {
    return 'medium';
  }

  return 'weak';
};
