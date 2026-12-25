// Daily answer keys: what the server needs to re-score a Daily, built at deploy time from the exact
// registry files the app downloads (scripts/answer-keys.ts) and bundled into the Function, never into
// dist/, so the answers can't be downloaded.
//
// Why: parsing the 1.37 MB World registry and decoding its shapes takes ~37 ms of CPU in Node, far over
// Workers Free's 10 ms per request. A key holds, per scope and data version, every unit's names and
// figures (no shapes, ~34 kB for World), the shape of each place that a Location question in the window
// asks about (as its own JSON string, parsed only when needed), and per day the
// five questions as [dimension, unit id, choice option ids]. Questions come from buildDailyQuestions and
// answers are scored by the app's own evaluate* functions in src/engine/questions.ts: nothing is copied.
import type { DailyAnswer, Scope } from '../src/api/contract';
import { ROUND_MAX } from '../src/engine/scoring';
import {
  evaluateChineseNameChoiceQuestion,
  evaluateLocationQuestion,
  evaluateOutlineTextQuestion,
  evaluateTextQuestion,
  skippedResult,
} from '../src/engine/questions';
import type { GeoUnitRecord, QuestionResult, QuizDimension, RegionGeometry } from '../src/types';
import { fail } from './http';

/** A unit without its shape: [id, code, name, nameLocal, aliases, capital, capitalAliases, [lng, lat], population, area]. */
export type KeyUnit = [string, string, string, string | null, string[], string, string[], [number, number], number, number];

/** One Daily question: [dimension, unit id] or, for multiple choice, [dimension, unit id, option ids]. */
export type KeyQuestion = [QuizDimension, string] | [QuizDimension, string, string[]];

export type ScopeKeys = {
  scope: Scope;
  /** First 16 hex characters of SHA-256 over the registry file's bytes (contract: DailyPostRequest). */
  dataVersion: string;
  /** JSON of KeyUnit[]: every unit, sorted by id. */
  units: string;
  /** Unit id → JSON of its RegionGeometry, for the places Location questions ask about in the window. */
  geometries: Record<string, string>;
  /** Day (YYYY-MM-DD) → the Daily's five questions, in order. */
  days: Record<string, KeyQuestion[]>;
};

export type AnswerKeys = {
  /** First and last day covered (UTC). */
  from: string;
  to: string;
  builtAt: string;
  scopes: Record<Scope, ScopeKeys>;
};

const NO_GEOMETRY: RegionGeometry = { type: 'Polygon', coordinates: [] };

/** Rebuilds a GeoUnitRecord from a key unit, with the fields scoring reads (labels and hints get blanks). */
export const unitFromKey = ([id, code, name, nameLocal, aliases, capital, capitalAliases, [lng, lat], population, area]: KeyUnit,
  geometry: RegionGeometry = NO_GEOMETRY): GeoUnitRecord => ({
  id,
  code,
  name,
  ...(nameLocal ? { nameLocal } : {}),
  aliases,
  kind: '',
  regionHint: '',
  capitalPrimary: capital,
  capitalAliases,
  centroid: { lat, lng },
  labelPoint: { lat, lng },
  population: { value: population, refDate: '' },
  areaKm2: { value: area, refDate: '' },
  geometry,
});

// Parsed once per isolate and kept: later requests on the same isolate pay nothing.
const unitCache = new WeakMap<ScopeKeys, { list: GeoUnitRecord[]; byId: Map<string, KeyUnit> }>();
const geometryCache = new WeakMap<ScopeKeys, Map<string, RegionGeometry>>();

const unitsOf = (keys: ScopeKeys): { list: GeoUnitRecord[]; byId: Map<string, KeyUnit> } => {
  let cached = unitCache.get(keys);
  if (!cached) {
    const raw = JSON.parse(keys.units) as KeyUnit[];
    cached = { list: raw.map((unit) => unitFromKey(unit)), byId: new Map(raw.map((unit) => [unit[0], unit])) };
    unitCache.set(keys, cached);
  }
  return cached;
};

/** True if `id` is one of the quiz's places, on either map (Size Off on the map of China asks about countries too). */
export const isPlace = (keys: AnswerKeys, id: string): boolean => unitsOf(keys.scopes.world).byId.has(id) || unitsOf(keys.scopes.china).byId.has(id);

/** True if `id` is one of the places of that map. */
export const isPlaceOn = (keys: AnswerKeys, scope: Scope, id: string): boolean => unitsOf(keys.scopes[scope]).byId.has(id);

const geometryOf = (keys: ScopeKeys, id: string): RegionGeometry => {
  let cache = geometryCache.get(keys);
  if (!cache) geometryCache.set(keys, (cache = new Map()));
  let geometry = cache.get(id);
  if (!geometry) {
    const raw = keys.geometries[id];
    if (!raw) return fail('server_error', "The Daily can't be checked right now.");
    geometry = JSON.parse(raw) as RegionGeometry;
    cache.set(id, geometry);
  }
  return geometry;
};

/** The answer as text, as the app's text box would hold it: typed text, or a parsed number as plain digits. */
const textOf = (answer: DailyAnswer): string | null =>
  typeof answer.input.text === 'string' ? answer.input.text : typeof answer.input.number === 'number' ? String(answer.input.number) : null;

/**
 * Scores one Daily answer with the app's own code, exactly as App.tsx's submitAnswer and skipQuestion do.
 * Nothing given at all is a skip (0 points). Null when the app would not have accepted the answer (blank
 * text, a number that isn't one, a pick that wasn't offered, or the answer to another kind of question).
 */
export const scoreAnswer = (keys: ScopeKeys, question: KeyQuestion, answer: DailyAnswer): QuestionResult | null => {
  const [dimension, unitId, optionIds] = question;
  const { list, byId } = unitsOf(keys);
  const key = byId.get(unitId);
  if (!key) return fail('server_error', "The Daily can't be checked right now.");
  const hint = answer.hintUsed;

  if (Object.keys(answer.input).length === 0) return skippedResult(dimension, unitFromKey(key), hint);
  if (dimension === 'outline') {
    // The name picker fills the text box with the picked place's name (App.tsx pickerOptions: u.name).
    const picked = answer.input.pickedId !== undefined ? byId.get(answer.input.pickedId) : undefined;
    if (answer.input.pickedId !== undefined && !picked) return null;
    const text = picked ? picked[2] : textOf(answer);
    return text === null ? null : evaluateOutlineTextQuestion(unitFromKey(key), text, hint, list);
  }
  if (dimension === 'location') {
    const point = answer.input.point;
    if (!point) return null;
    return evaluateLocationQuestion(unitFromKey(key, geometryOf(keys, unitId)), { lng: point[0], lat: point[1] }, hint, {
      scope: keys.scope,
      units: [],
    });
  }
  if (dimension === 'chineseName') {
    const pickedId = answer.input.pickedId;
    // The app offers only the question's options (App.tsx choiceOptions).
    if (pickedId === undefined || !optionIds?.includes(pickedId)) return null;
    const picked = byId.get(pickedId);
    return picked ? evaluateChineseNameChoiceQuestion(unitFromKey(key), unitFromKey(picked), hint) : null;
  }
  const text = textOf(answer);
  return text === null ? null : evaluateTextQuestion(dimension, unitFromKey(key), text, hint, list);
};

/** The places a Daily asked about, in order (kept with its posted scores, so they can be read later). */
export const dailyQuestions = (keys: ScopeKeys, day: string): Array<{ dimension: QuizDimension; id: string; name: string }> =>
  (keys.days[day] ?? []).map(([dimension, id]) => ({ dimension, id, name: unitsOf(keys).byId.get(id)?.[2] ?? id }));

export type DailyScore = { score: number; max: number; perQuestion: number[] };

/** Re-scores a whole Daily. The answers' count and dimensions must match the day's questions. */
export const scoreDaily = (keys: ScopeKeys, day: string, answers: DailyAnswer[]): DailyScore => {
  const questions = keys.days[day];
  if (!questions) return fail('server_error', "The Daily can't be checked right now. Please try again later.");
  if (answers.length !== questions.length) fail('bad_request', `A Daily has ${questions.length} answers.`);
  const perQuestion = questions.map((question, index) => {
    if (answers[index].dimension !== question[0]) fail('bad_request', `Answer ${index + 1} is for the wrong question.`);
    const result = scoreAnswer(keys, question, answers[index]);
    return result ? result.finalScore : fail('bad_request', `Answer ${index + 1} is missing or can't be read.`);
  });
  return { score: perQuestion.reduce((sum, s) => sum + s, 0), max: questions.length * ROUND_MAX, perQuestion };
};

/**
 * Runs the scoring code once per scope with throwaway answers, at isolate start-up (global scope), so
 * a player's first post doesn't pay for parsing the units, compiling the engine and the first use of
 * Intl (~20 ms in Node, over Workers Free's 10 ms per request), and parses the shapes of the days
 * around today. Start-up has its own, larger limit (1 s).
 */
export const warmUp = (keys: AnswerKeys, nowMs = Date.now()): void => {
  for (const scope of ['world', 'china'] as const) {
    const scopeKeys = keys.scopes[scope];
    // The shapes of yesterday's, today's and tomorrow's Location questions (when the clock is known).
    for (const offset of [-1, 0, 1]) {
      const day = new Date(nowMs + offset * 86_400_000).toISOString().slice(0, 10);
      const location = scopeKeys.days[day]?.find(([dimension]) => dimension === 'location');
      if (location) geometryOf(scopeKeys, location[1]);
    }
    const firstDay = Object.keys(scopeKeys.days)[0];
    for (const question of scopeKeys.days[firstDay] ?? []) {
      const [dimension, unitId] = question;
      try {
        scoreAnswer(scopeKeys, question, {
          dimension,
          input: dimension === 'location' ? { point: [0, 0] } : dimension === 'chineseName' ? { pickedId: unitId } : { text: dimension === 'population' || dimension === 'area' ? '1000' : 'warm up' },
          hintUsed: false,
          seconds: 0,
        });
      } catch {
        // Warming up only: a real request reports any problem.
      }
    }
  }
};
