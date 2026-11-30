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

const DIMENSIONS: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const isDimension = (value: string): value is QuizDimension => (DIMENSIONS as string[]).includes(value);
const SCOPES: GeoScope[] = ['world', 'china'];

// --- geofusion-v3: one versioned record for both scopes ------------------------------------------
//
// v1 (one record, both scopes mixed) and v2 (one record per scope) stored scores on a 0–100 scale.
// v3 stores them on the 5,000-point scale, so migrated numbers are multiplied by 50. The old keys are
// left in place as a backup; v3 wins whenever it exists.

export const STORE_KEY = 'geofusion-v3';
export const STORE_VERSION = 3;
const LEGACY_SCALE = 50;

/** Device preferences. Optional fields, so adding one never needs a migration. */
export type Settings = {
  /** 'flat' always uses the 2D map; 'auto' uses the globe where the device can run it. */
  surface?: 'auto' | 'flat';
};

export type ProgressStore = {
  version: typeof STORE_VERSION;
  savedAt: string;
  scopes: Record<GeoScope, ProgressState>;
  settings?: Settings;
};

const sanitizeSettings = (input: unknown): Settings => {
  const raw = (input && typeof input === 'object' ? input : {}) as Settings;
  return raw.surface === 'flat' || raw.surface === 'auto' ? { surface: raw.surface } : {};
};

const num = (value: unknown, scale = 1): number => (Number(value) || 0) * scale;

/** Rebuilds a progress record from untrusted JSON, keeping only known fields and finite numbers. */
export const sanitizeProgress = (input: unknown, scale = 1, options: { worldUnitsOnly?: boolean; dropChineseName?: boolean } = {}): ProgressState => {
  const parsed = (input && typeof input === 'object' ? input : {}) as Partial<ProgressState>;
  const progress = createEmptyProgress();
  progress.roundsPlayed = num(parsed.roundsPlayed);
  progress.totalQuestions = num(parsed.totalQuestions);
  progress.bestRoundScore = num(parsed.bestRoundScore, scale);
  progress.streakDays = num(parsed.streakDays);
  progress.lastPlayedDay = typeof parsed.lastPlayedDay === 'string' ? parsed.lastPlayedDay : null;

  for (const [key, value] of Object.entries(parsed.dimensions ?? {})) {
    if (!isDimension(key) || (options.dropChineseName && key === 'chineseName') || !value || typeof value !== 'object') {
      continue;
    }
    progress.dimensions[key] = {
      attempts: num(value.attempts),
      totalScore: num(value.totalScore, scale),
      bestScore: num(value.bestScore, scale),
    };
  }

  const units = parsed.units && typeof parsed.units === 'object' && !Array.isArray(parsed.units) ? parsed.units : {};
  for (const [key, value] of Object.entries(units)) {
    if (!value || typeof value !== 'object' || (options.worldUnitsOnly && !key.startsWith('world:'))) {
      continue;
    }
    progress.units[key] = {
      rounds: num(value.rounds),
      totalScore: num(value.totalScore, scale),
      bestScore: num(value.bestScore, scale),
      lastScore: num(value.lastScore, scale),
      lastPlayedAt: typeof value.lastPlayedAt === 'string' ? value.lastPlayedAt : new Date(0).toISOString(),
    };
  }
  return progress;
};

const readJson = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/** Builds a v3 store from whatever v1/v2 records exist (pure apart from the reader). */
export const migrateLegacy = (read: (key: string) => unknown): ProgressStore => {
  const scopes = {} as Record<GeoScope, ProgressState>;
  for (const scope of SCOPES) {
    const own = read(storageKey(scope));
    if (own) {
      scopes[scope] = sanitizeProgress(own, LEGACY_SCALE);
      continue;
    }
    // v1 mixed both scopes into one record; it is carried over once as World progress.
    const legacy = scope === 'world' ? read(LEGACY_STORAGE_KEY) : null;
    scopes[scope] = legacy
      ? sanitizeProgress(legacy, LEGACY_SCALE, { worldUnitsOnly: true, dropChineseName: true })
      : createEmptyProgress();
  }
  return { version: STORE_VERSION, savedAt: new Date().toISOString(), scopes };
};

const parseStore = (input: unknown): ProgressStore | null => {
  const raw = input as Partial<ProgressStore> | null;
  if (!raw || typeof raw !== 'object' || raw.version !== STORE_VERSION || !raw.scopes || typeof raw.scopes !== 'object') {
    return null;
  }
  return {
    version: STORE_VERSION,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
    scopes: { world: sanitizeProgress(raw.scopes.world), china: sanitizeProgress(raw.scopes.china) },
    settings: sanitizeSettings(raw.settings),
  };
};

const writeStore = (store: ProgressStore): void => {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...store, savedAt: new Date().toISOString() }));
  } catch {
    // Private browsing / storage full: progress just won't persist.
  }
};

export const loadStore = (): ProgressStore => {
  const existing = parseStore(readJson(STORE_KEY));
  if (existing) {
    return existing;
  }
  const migrated = migrateLegacy(readJson);
  writeStore(migrated);
  return migrated;
};

export const loadProgress = (scope: GeoScope): ProgressState => loadStore().scopes[scope];

export const saveProgress = (scope: GeoScope, progress: ProgressState): void => {
  const store = loadStore();
  store.scopes[scope] = progress;
  writeStore(store);
};

export const loadSettings = (): Settings => loadStore().settings ?? {};

export const saveSettings = (settings: Settings): void => {
  const store = loadStore();
  store.settings = { ...store.settings, ...sanitizeSettings(settings) };
  writeStore(store);
};

export const clearProgress = (scope: GeoScope): void => {
  saveProgress(scope, createEmptyProgress());
  try {
    localStorage.removeItem(storageKey(scope));
    if (scope === 'world') {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
};

// --- Export / import as a file --------------------------------------------------------------------

export const EXPORT_APP_ID = 'geofusion';

export const exportProgress = (store: ProgressStore = loadStore()): string =>
  JSON.stringify({ app: EXPORT_APP_ID, ...store, exportedAt: new Date().toISOString() }, null, 2);

export const exportFileName = (date = new Date()): string => `geofusion-progress-${date.toISOString().slice(0, 10)}.json`;

/** Reads an exported file. Nothing is written unless the whole file is valid. */
export const parseProgressFile = (text: string): { ok: true; store: ProgressStore } | { ok: false; error: string } => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file isn’t valid JSON.' };
  }
  const record = parsed as { app?: unknown; version?: unknown } | null;
  if (!record || record.app !== EXPORT_APP_ID) {
    return { ok: false, error: 'That isn’t a Geofusion progress file.' };
  }
  if (record.version !== STORE_VERSION) {
    return { ok: false, error: `This file is from a different version (${String(record.version)}).` };
  }
  const store = parseStore(parsed);
  return store ? { ok: true, store } : { ok: false, error: 'The file is missing its progress data.' };
};

export const importProgress = (text: string): { ok: true; store: ProgressStore } | { ok: false; error: string } => {
  const result = parseProgressFile(text);
  if (result.ok) {
    writeStore(result.store);
  }
  return result;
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
