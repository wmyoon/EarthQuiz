import { GeoScope, ProgressState, QuestionResult, QuizDimension } from '../types';

const LEGACY_STORAGE_KEY = 'geo-fusion-progress-v1';
const storageKey = (scope: GeoScope): string => `geo-fusion-progress-v2-${scope}`;

const emptyDimension = (): { attempts: number; totalScore: number; bestScore: number } => ({
  attempts: 0,
  totalScore: 0,
  bestScore: 0,
});

export const createEmptyProgress = (): ProgressState => ({
  roundsPlayed: 0,
  totalQuestions: 0,
  bestRoundScore: 0,
  dimensions: {
    outline: emptyDimension(),
    location: emptyDimension(),
    capital: emptyDimension(),
    population: emptyDimension(),
    area: emptyDimension(),
    chineseName: emptyDimension(),
  },
  units: {},
  streakDays: 0,
  lastPlayedDay: null,
});

export const localDay = (date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const dayBefore = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d - 1));
};

/** Streak still counts if the last round was today or yesterday. */
export const currentStreak = (progress: ProgressState, today = localDay()): number =>
  progress.lastPlayedDay === today || progress.lastPlayedDay === dayBefore(today) ? progress.streakDays : 0;

const isDimension = (value: string): value is QuizDimension =>
  ['outline', 'location', 'capital', 'population', 'area', 'chineseName'].includes(value);

export const loadProgress = (scope: GeoScope): ProgressState => {
  try {
    // v1 mixed both scopes into one record; it is carried over once as World progress.
    const own = localStorage.getItem(storageKey(scope));
    const legacy = !own && scope === 'world' ? localStorage.getItem(LEGACY_STORAGE_KEY) : null;
    const raw = own ?? legacy;
    if (!raw) {
      return createEmptyProgress();
    }

    const parsed = JSON.parse(raw) as ProgressState;
    const progress = createEmptyProgress();

    progress.roundsPlayed = Number(parsed.roundsPlayed) || 0;
    progress.totalQuestions = Number(parsed.totalQuestions) || 0;
    progress.bestRoundScore = Number(parsed.bestRoundScore) || 0;
    progress.streakDays = Number(parsed.streakDays) || 0;
    progress.lastPlayedDay = typeof parsed.lastPlayedDay === 'string' ? parsed.lastPlayedDay : null;

    for (const [key, value] of Object.entries(parsed.dimensions ?? {})) {
      if (!isDimension(key) || (legacy && key === 'chineseName')) {
        continue;
      }

      progress.dimensions[key] = {
        attempts: Number(value.attempts) || 0,
        totalScore: Number(value.totalScore) || 0,
        bestScore: Number(value.bestScore) || 0,
      };
    }

    const units = parsed.units && typeof parsed.units === 'object' && !Array.isArray(parsed.units) ? parsed.units : {};
    progress.units = legacy
      ? Object.fromEntries(Object.entries(units).filter(([key]) => key.startsWith('world:')))
      : units;
    return progress;
  } catch {
    return createEmptyProgress();
  }
};

export const saveProgress = (scope: GeoScope, progress: ProgressState): void => {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(progress));
  } catch {
    // Private browsing / storage full: progress just won't persist.
  }
};

export const clearProgress = (scope: GeoScope): void => {
  try {
    localStorage.removeItem(storageKey(scope));
    if (scope === 'world') {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
};

export const applyRoundToProgress = (
  progress: ProgressState,
  questionUnitKeys: string[],
  results: QuestionResult[],
): ProgressState => {
  const next: ProgressState = {
    roundsPlayed: progress.roundsPlayed,
    totalQuestions: progress.totalQuestions,
    bestRoundScore: progress.bestRoundScore,
    dimensions: {
      outline: { ...progress.dimensions.outline },
      location: { ...progress.dimensions.location },
      capital: { ...progress.dimensions.capital },
      population: { ...progress.dimensions.population },
      area: { ...progress.dimensions.area },
      chineseName: { ...progress.dimensions.chineseName },
    },
    units: { ...progress.units },
    streakDays: progress.streakDays,
    lastPlayedDay: progress.lastPlayedDay,
  };

  const today = localDay();
  if (next.lastPlayedDay !== today) {
    next.streakDays = next.lastPlayedDay === dayBefore(today) ? next.streakDays + 1 : 1;
    next.lastPlayedDay = today;
  }

  const roundScore =
    results.reduce((sum, result) => sum + result.finalScore, 0) / Math.max(1, results.length);

  next.roundsPlayed += 1;
  next.totalQuestions += results.length;
  next.bestRoundScore = Math.max(next.bestRoundScore, roundScore);

  results.forEach((result) => {
    const bucket = next.dimensions[result.dimension];
    bucket.attempts += 1;
    bucket.totalScore += result.finalScore;
    bucket.bestScore = Math.max(bucket.bestScore, result.finalScore);
  });

  const perUnitScores: Record<string, number[]> = {};
  results.forEach((result, index) => {
    const unitKey = questionUnitKeys[index];
    if (!unitKey) {
      return;
    }

    if (!perUnitScores[unitKey]) {
      perUnitScores[unitKey] = [];
    }

    perUnitScores[unitKey].push(result.finalScore);
  });

  Object.entries(perUnitScores).forEach(([unitKey, scores]) => {
    const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
    const unit = next.units[unitKey] ?? {
      rounds: 0,
      totalScore: 0,
      bestScore: 0,
      lastScore: 0,
      lastPlayedAt: new Date().toISOString(),
    };

    unit.rounds += 1;
    unit.totalScore += average;
    unit.bestScore = Math.max(unit.bestScore, average);
    unit.lastScore = average;
    unit.lastPlayedAt = new Date().toISOString();
    next.units[unitKey] = unit;
  });

  return next;
};
