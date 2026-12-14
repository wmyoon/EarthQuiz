// The end of a Classic, Daily, Pinpoint or Review round on the App screen, as pure decisions (MNT-1,
// 14 Dec 2026): whether it is scored here, what the summary shows, and what the screen keeps afterwards.
// Recording a scored round in the store is scoreRound's (scoreRound.ts); App wires the two together.
import type { RoundQuestion } from '../engine/picker';
import { shuffled } from '../engine/picker';
import { STRONG_SCORE } from '../engine/scoring';
import type { DailyRecord } from '../store/progress';
import type { GeoScope, GeoUnitRecord, ProgressState, QuestionResult } from '../types';
import { averageScore } from './roundHelpers';
import type { RoundAction, RoundSummary } from './roundReducer';
import type { ScoredRound } from './scoreRound';

export type FinishInput = {
  scope: GeoScope;
  isDaily: boolean;
  isRetry: boolean;
  questions: RoundQuestion[];
  /** This tab's results, merged with the shared copy (mergeWithShared). */
  results: QuestionResult[];
  /** The Daily: its record if another tab finished it first. */
  finishedElsewhere: DailyRecord | null;
  /** This scope's progress as the screen holds it (for "new best"). */
  progress: Pick<ProgressState, 'roundsPlayed' | 'bestRoundScore'>;
  runId: string | null;
  startDay: string | null;
};

export type FinishOutcome =
  /** The Daily was finished first in another tab: that stands; this attempt neither scores nor earns XP. */
  | { kind: 'elsewhere'; record: DailyRecord }
  /** A practice pass over the misses: not recorded. */
  | { kind: 'practice' }
  /** Score it here (scoreRound): the run id is the Classic, Pinpoint or Review run's, never the Daily's. */
  | { kind: 'score'; runId: string | null; startDay: string | null };

export const planFinish = (input: FinishInput): { outcome: FinishOutcome; finish: Extract<RoundAction, { type: 'finish' }> } => {
  const { scope, isDaily, isRetry, questions, results, finishedElsewhere, progress } = input;
  const roundAverage = averageScore(results);
  const elsewhere = isDaily && !isRetry ? finishedElsewhere : null;
  // The results shown: this tab's, or (finished elsewhere) the ones that counted.
  const shown = elsewhere ? (elsewhere.results ?? results) : results;
  const outcome: FinishOutcome = elsewhere
    ? { kind: 'elsewhere', record: elsewhere }
    : isRetry
      ? { kind: 'practice' }
      : { kind: 'score', runId: isDaily ? null : input.runId, startDay: input.startDay };
  const summary: RoundSummary = {
    scope,
    questions,
    results: shown,
    averageScore: roundAverage,
    isRetry,
    isNewBest: !isRetry && progress.roundsPlayed > 0 && roundAverage > progress.bestRoundScore,
  };
  return { outcome, finish: { type: 'finish', results: shown, summary } };
};

/** What the screen keeps from a round scored here. */
export type AfterScoring = ScoredRound & {
  /** Places in this round, so the next one avoids them. */
  lastUnitIds: string[];
  /** A Passport stamp was earned: play its sound. */
  playStamp: boolean;
};

export const afterScoring = (scored: ScoredRound, questions: RoundQuestion[]): AfterScoring => ({
  ...scored,
  lastUnitIds: questions.map((question) => question.unit.id),
  playStamp: scored.stamps.length > 0,
});

/** A finished Daily (this visit or an earlier one) opens on its summary, rebuilt from its record; null if it can't be. */
export const summaryFromDailyRecord = (
  record: DailyRecord,
  units: GeoUnitRecord[],
  scope: GeoScope,
): Extract<RoundAction, { type: 'showSummary' }> | null => {
  if (!record.results) return null;
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const questions = record.unitIds
    .map((id, index) => {
      const unit = byId.get(id);
      return unit ? { dimension: record.dimensions[index], unit } : null;
    })
    .filter((q): q is RoundQuestion => q !== null);
  // A place renamed or removed by a data update since (U2): the score, without the questions.
  const placesChanged = questions.length !== record.results.length;
  const shown = placesChanged ? [] : questions;
  return {
    type: 'showSummary',
    questions: shown,
    results: record.results,
    summary: {
      scope,
      questions: shown,
      results: record.results,
      averageScore: averageScore(record.results),
      isRetry: false,
      isNewBest: false,
      ...(placesChanged ? { placesChanged: true } : {}),
    },
  };
};

/** Practice my misses: the questions under a strong score, reshuffled with their options (empty when none). */
export const practiceMisses = (summary: RoundSummary, rng: () => number): RoundQuestion[] => {
  const misses = summary.questions
    .filter((_, index) => (summary.results[index]?.finalScore ?? 0) < STRONG_SCORE)
    .map((question) => (question.choiceOptionIds ? { ...question, choiceOptionIds: shuffled(question.choiceOptionIds, rng) } : question));
  return misses.length > 0 ? shuffled(misses, rng) : [];
};
