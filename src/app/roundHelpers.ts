// Small helpers shared by the App screen (Classic, Daily, Pinpoint, Review) and its parts.
import { ScoreBand, scoreBand, STRONG_SCORE } from '../engine/scoring';
import { typedInKm2, type Measure } from '../lib/measure';
import { formatNumber, parseHumanNumber } from '../lib/strings';
import { loadDaily, loadDailyProgress, loadProgress } from '../store/progress';
import { SavedRound } from '../store/round';
import { readSharedRun, runGone } from '../store/sharedRun';
import { GeoScope, ProgressState, QuestionResult, QuizDimension } from '../types';
import type { SharedView } from './roundSync';

export type AppMode = 'classic' | 'daily' | 'pinpoint' | 'review';

/** A saved Classic/Pinpoint/Review round that can still be resumed here (not scored or dropped elsewhere). */
export const resumable = (round: SavedRound | null): SavedRound | null => {
  if (!round?.runId || round.mode === 'daily' || round.isRetry) return round;
  return runGone(round.runId) || readSharedRun<SavedRound>(round.runId)?.finished ? null : round;
};

/**
 * What storage says about the round on screen, for planAdoption (roundSync.ts): the Daily's finished record and
 * attempt, or a Classic, Pinpoint or Review run's shared copy. A practice pass has no shared copy.
 */
export const readSharedView = (isDaily: boolean, scope: GeoScope, day: string, runId: string | null, isRetry: boolean): SharedView => {
  if (isRetry) return { finishedDaily: null, shared: null, runGone: false };
  if (isDaily) return { finishedDaily: loadDaily(scope, day), shared: loadDailyProgress(scope, day), runGone: false };
  return { finishedDaily: null, shared: runId ? readSharedRun<SavedRound>(runId) : null, runGone: runId ? runGone(runId) : false };
};

export const runEndedMessage = (runId: string): string =>
  runGone(runId)
    ? 'That round can’t be continued here: too many games have been played since, in this or another tab. Start a new one.'
    : 'That round was finished in another tab, and its score counted there.';

export const ROUND_LENGTH_LABEL: Record<GeoScope, string> = { world: 'country', china: 'province' };
export const MIN_ATTEMPTS_FOR_STRONGEST = 3;

// CSS classes are the band names (great / good / close / miss); see the band tokens in tokens.css.
export const bandClass = (score: number): ScoreBand => scoreBand(score);
export const scoreChipClass = (score: number): string => `score-chip ${bandClass(score)}`;

export const averageScore = (results: QuestionResult[]): number =>
  results.reduce((sum, item) => sum + item.finalScore, 0) / Math.max(1, results.length);

export const missCount = (results: QuestionResult[]): number => results.filter((item) => item.finalScore < STRONG_SCORE).length;
export const formatScore = (value: number): string => formatNumber(Math.round(value));
export const sumScores = (results: QuestionResult[]): number => results.reduce((sum, item) => sum + item.finalScore, 0);

export const scopeLabel = (scope: GeoScope): string => (scope === 'world' ? 'World Countries' : 'China Provinces');

export const otherScope = (scope: GeoScope): GeoScope => (scope === 'world' ? 'china' : 'world');

export const scopeDescription = (scope: GeoScope): string =>
  scope === 'world'
    ? 'Five quick questions per round: spot the outline, place it on the map, name the capital, and estimate population and area.'
    : 'Six questions per round on China’s province-level divisions: outline, map, capital, population, area and Chinese name.';

export const unitProgressKey = (scope: GeoScope, unitId: string): string => `${scope}:${unitId}`;

export const answerFieldLabel = (dimension: QuizDimension, scope: GeoScope): string => {
  if (dimension === 'outline') {
    return scope === 'world' ? 'Country name' : 'Province name';
  }
  if (dimension === 'capital') {
    return 'Capital city';
  }
  if (dimension === 'population') {
    return 'Population';
  }
  return 'Area in km²';
};

export const answerPlaceholder = (dimension: QuizDimension): string => {
  // A number goes beside the thousand / million / billion buttons, in a narrow box.
  if (dimension === 'population' || dimension === 'area') {
    return 'Your estimate';
  }
  return 'Start typing…';
};

/**
 * What's typed, as it's scored and sent (`typed`: an area is in km², whichever it's typed in), and a population or
 * area estimate read as a number (null when it isn't one yet).
 */
export const parseGuess = (
  dimension: QuizDimension | null,
  textGuess: string,
  measure: Measure,
): { isNumeric: boolean; typed: string; parsedRaw: number | null; parsedPreview: number | null } => {
  const isNumeric = dimension === 'population' || dimension === 'area';
  const typed = dimension === 'area' ? typedInKm2(textGuess, measure) : textGuess;
  const parsedRaw = isNumeric && typed.trim() ? parseHumanNumber(typed) : null;
  const parsedPreview = parsedRaw !== null && parsedRaw > 0 ? parsedRaw : null;
  return { isNumeric, typed, parsedRaw, parsedPreview };
};

export const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';

export const loadAllProgress = (): Record<GeoScope, ProgressState> => ({
  world: loadProgress('world'),
  china: loadProgress('china'),
});

export const hoursMinutes = (ms: number): string => {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  return `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
};
