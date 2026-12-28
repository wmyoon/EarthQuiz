// Passport and medals (Phase 2g).
//
// Stamp: a place is stamped once it has been answered strongly (the question's "knew it": exact answer,
// pin inside the border or within knewItKm of it, no hint) in two different question types on two different
// UTC days. A stamp is kept for good, even after later misses: it records what was shown, not a grade.
//
// Medal: per region, from the average of the last 10 scored answers on places in that region (any
// scored mode that schedules spaced repetition: Classic, Daily, Pinpoint, Review, Silhouette).
// Gold ≥ 4,500, silver ≥ 3,750, bronze ≥ 3,000. Fewer than 10 answers: no medal yet.
import { isDayText as isDay } from '../lib/days';
import { GeoScope, GeoUnitRecord, QuestionResult, QuizDimension } from '../types';
import { pinpointPool, regionOptions } from './pinpoint';

export const MEDAL_WINDOW = 10;
export const MEDALS = [
  { medal: 'gold', min: 4500 },
  { medal: 'silver', min: 3750 },
  { medal: 'bronze', min: 3000 },
] as const;
export type Medal = (typeof MEDALS)[number]['medal'];

/** UTC days kept per question type (two would do; three gives slack for clock oddities). */
const DAYS_KEPT = 3;

export type PlaceRecord = {
  /** UTC days with a strong answer, per question type. */
  strong: Partial<Record<QuizDimension, string[]>>;
  /** Recent scored answers on this place: [epoch ms, final score], newest last. */
  recent: Array<[number, number]>;
  /** UTC day the stamp was earned. */
  stamped?: string;
};
export type Passport = Record<string, PlaceRecord>;

export const placeKey = (scope: GeoScope, unitId: string): string => `${scope}:${unitId}`;

const utcDayOf = (now: Date): string => now.toISOString().slice(0, 10);

/** Two types, two days: some pair of strong answers in different types on different days. */
export const earnsStamp = (strong: PlaceRecord['strong']): boolean => {
  const entries = Object.entries(strong).filter(([, days]) => days && days.length > 0) as Array<[QuizDimension, string[]]>;
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      if (entries[i][1].some((a) => entries[j][1].some((b) => a !== b))) return true;
    }
  }
  return false;
};

/** Folds a finished round into the passport. Returns the new passport and the places newly stamped. */
export const applyRoundToPassport = (
  passport: Passport,
  scope: GeoScope,
  questions: Array<{ dimension: QuizDimension; unit: { id: string } }>,
  results: QuestionResult[],
  now = new Date(),
): { passport: Passport; newStamps: string[] } => {
  const next: Passport = { ...passport };
  const day = utcDayOf(now);
  const newStamps: string[] = [];
  questions.forEach((q, i) => {
    const result = results[i];
    // Recognition (a pick from four) is weaker evidence than recall: it earns no stamp and no medal, so
    // a lucky guess can't stamp a place.
    if (!result || result.recognition) return;
    const key = placeKey(scope, q.unit.id);
    const old = next[key] ?? { strong: {}, recent: [] };
    const record: PlaceRecord = {
      strong: { ...old.strong },
      recent: [...old.recent, [now.getTime() + i, result.finalScore] as [number, number]].slice(-MEDAL_WINDOW),
      stamped: old.stamped,
    };
    if (result.isCorrect && !result.hintUsed) {
      const days = record.strong[q.dimension] ?? [];
      if (!days.includes(day)) record.strong[q.dimension] = [...days, day].sort().slice(-DAYS_KEPT);
    }
    if (!record.stamped && earnsStamp(record.strong)) {
      record.stamped = day;
      newStamps.push(q.unit.id);
    }
    next[key] = record;
  });
  return { passport: next, newStamps };
};

export const stampedIds = (passport: Passport, scope: GeoScope): Set<string> =>
  new Set(
    Object.entries(passport)
      .filter(([key, rec]) => key.startsWith(`${scope}:`) && rec.stamped)
      .map(([key]) => key.slice(scope.length + 1)),
  );

/** A map's stamps, the newest first and by name within a day, each with the UTC day it was earned. */
export const stampsNewestFirst = (passport: Passport, scope: GeoScope, nameOf: (id: string) => string): Array<{ id: string; name: string; day: string }> =>
  [...stampedIds(passport, scope)]
    .map((id) => ({ id, name: nameOf(id), day: passport[`${scope}:${id}`].stamped ?? '' }))
    .sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));

/** Answered strongly once, not stamped yet: one right answer of another kind, on another day, stamps it. */
const isStarted = (rec: PlaceRecord): boolean => !rec.stamped && Object.values(rec.strong).some((days) => days && days.length > 0);

const lastAnswered = (rec: PlaceRecord): number => rec.recent[rec.recent.length - 1]?.[0] ?? 0;

/** Places started but not stamped, the one answered last first. */
export const startedIds = (passport: Passport, scope: GeoScope): string[] =>
  Object.entries(passport)
    .filter(([key, rec]) => key.startsWith(`${scope}:`) && isStarted(rec))
    .sort(([, a], [, b]) => lastAnswered(b) - lastAnswered(a))
    .map(([key]) => key.slice(scope.length + 1));

/** An average score as a share of full marks (5,000), rounded down so 89.98% never reads as gold's 90%. */
export const percentOfFull = (average: number): number => Math.floor(average / 50);
/** Each medal's threshold as a share of full marks: gold 90, silver 75, bronze 60. */
export const MEDAL_PERCENT = Object.fromEntries(MEDALS.map((m) => [m.medal, m.min / 50])) as Record<Medal, number>;
/** The next medal up from `medal` (null: none yet, so bronze), or null if it is gold. */
export const nextMedal = (medal: Medal | null): Medal | null => {
  if (medal === null) return 'bronze';
  const i = MEDALS.findIndex((m) => m.medal === medal);
  return i > 0 ? MEDALS[i - 1].medal : null;
};

export const medalFor = (average: number, answers: number): Medal | null =>
  answers < MEDAL_WINDOW ? null : (MEDALS.find((m) => average >= m.min)?.medal ?? null);

export type RegionStanding = {
  id: string;
  label: string;
  /** The region's places. */
  ids: string[];
  places: number;
  stamps: number;
  /** Places one answer away from a stamp. */
  started: number;
  answers: number;
  average: number | null;
  medal: Medal | null;
};

/** Every region of the scope (not "all"), with stamps and its medal from the last 10 answers there. */
export const regionStandings = (passport: Passport, scope: GeoScope, units: GeoUnitRecord[]): RegionStanding[] =>
  regionOptions(scope, units, 'hard')
    .filter((r) => r.id !== 'all')
    .map((r) => {
      const ids = pinpointPool(scope, units, 'hard', r.id).map((u) => u.id);
      const recs = ids.map((id) => passport[placeKey(scope, id)]).filter(Boolean) as PlaceRecord[];
      const last = recs
        .flatMap((rec) => rec.recent)
        .sort((a, b) => a[0] - b[0])
        .slice(-MEDAL_WINDOW);
      const average = last.length ? last.reduce((sum, [, s]) => sum + s, 0) / last.length : null;
      return {
        id: r.id,
        label: r.label,
        ids,
        places: ids.length,
        stamps: recs.filter((rec) => rec.stamped).length,
        started: recs.filter(isStarted).length,
        answers: last.length,
        average,
        medal: average === null ? null : medalFor(average, last.length),
      };
    });

/** Keeps only well-formed records (import, old versions). */
export const sanitizePassport = (raw: unknown): Passport => {
  if (!raw || typeof raw !== 'object') return {};
  const out: Passport = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^(world|china):[^:]+$/.test(key) || !value || typeof value !== 'object') continue;
    const v = value as Partial<PlaceRecord>;
    const strong: PlaceRecord['strong'] = {};
    for (const [dim, days] of Object.entries(v.strong ?? {})) {
      if (/^[a-zA-Z]+$/.test(dim) && Array.isArray(days)) strong[dim as QuizDimension] = days.filter(isDay).slice(-DAYS_KEPT);
    }
    const recent = (Array.isArray(v.recent) ? v.recent : [])
      .filter((e): e is [number, number] => Array.isArray(e) && Number.isFinite(e[0]) && Number.isFinite(e[1]) && e[1] >= 0 && e[1] <= 5000)
      .slice(-MEDAL_WINDOW);
    out[key] = { strong, recent, ...(isDay(v.stamped) ? { stamped: v.stamped } : {}) };
  }
  return out;
};
