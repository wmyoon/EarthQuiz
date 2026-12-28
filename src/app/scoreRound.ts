// Records a finished, scored Classic, Daily, Pinpoint or Review round everywhere it counts, and returns
// what the summary shows. Not for practice passes or a Daily already finished in another tab.
import { regionLabel, RegionId, Tier } from '../engine/pinpoint';
import type { RoundQuestion } from '../engine/picker';
import { utcDay } from '../engine/daily';
import { answersXp, answersXpNote, dailyXpNote, reviewXp, reviewXpNote } from '../engine/levels';
import { freezeNote } from '../engine/results';
import { MARK_MAX, marksOf, ROUND_MAX } from '../engine/scoring';
import {
  applyRoundToProgress,
  awardDailyXp,
  awardPracticeXp,
  DailyRecord,
  inOneWrite,
  loadDailyProgress,
  loadProgress,
  loadResultsData,
  recordBest,
  recordCards,
  recordDaily,
  recordReviewSession,
  saveDailyProgress,
  saveProgress,
} from '../store/progress';
import type { SavedRound } from '../store/round';
import { publishRun, readSharedRun } from '../store/sharedRun';
import { dailyRoundId, medalsWon, recordRound } from '../beta/records';
import { loadedDataVersion } from '../lib/registry';
import type { GeoScope, ProgressState, QuestionResult } from '../types';
import { AppMode, unitProgressKey } from './roundHelpers';
import type { XpResult } from './RoundSummaryView';

export type RoundSetup = {
  scope: GeoScope;
  mode: AppMode;
  /** The Daily's UTC day and number. */
  dailyDay: string;
  dailyNo: number;
  /** Pinpoint's difficulty and region, and the key this round's best is kept under (in marks). */
  pinTier: Tier;
  pinRegion: string;
  bestKey: string;
};

export type ScoredRound = {
  /** This scope's progress, as saved. */
  progress: ProgressState;
  xp: XpResult;
  /** Places newly stamped in the Passport. */
  stamps: string[];
  /** Review and the Daily: the day streak now. */
  streak: number | null;
  /** Classic, Pinpoint and the Daily: the best in marks (Pinpoint's with this setup), and whether this round set it. */
  pinBest: { best: number | null; isNew: boolean } | null;
  /** The Daily: its record, as saved. */
  dailyRecord: DailyRecord | null;
};

/** Pinpoint's level, and its region where there is one, as the beta's records have it. */
export const pinpointSetup = (tier: Tier, region: string): string => (region === 'all' ? tier : `${tier}:${region}`);

/**
 * `runId`: the shared run of a Classic, Pinpoint or Review round, marked scored so no other tab with it
 * can score it again (R12-3). `startedDay`: the UTC day the round began.
 */
export const scoreRound = (
  setup: RoundSetup,
  questions: RoundQuestion[],
  results: QuestionResult[],
  runId: string | null,
  startedDay: string | null,
): ScoredRound => {
  const { scope } = setup;
  if (runId) {
    const merged = { ...(readSharedRun<SavedRound>(runId) ?? { scope, questions: [], index: 0, results: [], isRetry: false }), finished: true };
    publishRun({ ...merged, runId, v: Number.MAX_SAFE_INTEGER });
  }
  // Every change below goes into one write of the store (PERF-2): a tab closed part-way keeps all or none.
  return inOneWrite(() => scoreInStore(setup, questions, results, runId, startedDay));
};

const scoreInStore = (
  setup: RoundSetup,
  questions: RoundQuestion[],
  results: QuestionResult[],
  runId: string | null,
  startedDay: string | null,
): ScoredRound => {
  const { scope, mode, dailyDay, dailyNo, pinTier, pinRegion, bestKey } = setup;
  const isDaily = mode === 'daily';
  const isPinpoint = mode === 'pinpoint';
  // Re-read before saving: another tab may have saved progress since this screen loaded (Gate 1, F8).
  const progress = applyRoundToProgress(
    loadProgress(scope),
    questions.map((question) => unitProgressKey(scope, question.unit.id)),
    results,
  );
  saveProgress(scope, progress);
  const roundTotal = results.reduce((sum, result) => sum + result.finalScore, 0);
  const note = isDaily
    ? `Daily #${dailyNo}`
    : isPinpoint
      ? pinRegion === 'all'
        ? ''
        : regionLabel(pinRegion as RegionId, scope)
      : undefined;
  const scores = results.map((result) => result.finalScore);
  // The row in the list of rounds: its points as before, and the marks the result showed.
  // Pinpoint's difficulty goes by its code, and the list names it as it is called on the day it is read (WM, 28 Dec
  // 2026: the names changed, and may again); until then the name of the day was written into the note.
  const log = { scope, mode, score: roundTotal, max: questions.length * ROUND_MAX, marks: marksOf(scores), outOf: questions.length * MARK_MAX, ...(note ? { note } : {}), ...(isPinpoint ? { level: pinTier } : {}) };
  // Practice XP now; the Daily's waits for its streak, below (scoring review 5.6).
  let xp = isDaily ? null : awardPracticeXp(mode === 'review' ? reviewXp(roundTotal) : answersXp(scores), log);
  let xpNote = xp ? (mode === 'review' ? reviewXpNote(roundTotal, xp.gained) : answersXpNote(scores, xp.gained)) : '';
  // Beta: one record of play per finished round (nothing unless the tester has joined).
  recordRound({
    roundId: isDaily ? dailyRoundId(scope, dailyDay) : runId ?? undefined,
    mode,
    scope,
    score: roundTotal,
    max: questions.length * ROUND_MAX,
    questions: questions.length,
    ...(isPinpoint ? { setup: pinpointSetup(pinTier, pinRegion) } : {}),
    medals: medalsWon(scores),
    hints: results.filter((result) => result.hintUsed).length,
    skips: results.filter((result) => !result.guessLabel).length, // engine/questions.ts skippedResult: nothing given
    onMap: questions.some((question) => question.dimension === 'location'),
  });
  // Every scored round reschedules its cards (spaced repetition).
  const stamps = recordCards(scope, questions, results);
  const { streakBase, streakDays: daysBefore } = loadResultsData();
  let streak: number | null = null;
  if (mode === 'review') streak = recordReviewSession(utcDay(), startedDay ?? undefined);
  let pinBest: ScoredRound['pinBest'] = null;
  if (isPinpoint || isDaily || mode === 'classic') {
    // In marks, the scale the result is shown in. A first round sets the best quietly.
    const marks = marksOf(scores);
    const { previous, isNew } = recordBest(bestKey, marks);
    pinBest = { best: isNew ? marks : previous, isNew: isNew && previous !== null };
  }
  let dailyRecord: DailyRecord | null = null;
  if (isDaily) {
    // Beta: the answers as given and the start id travel with the attempt; kept with the record for their leagues.
    const attempt = loadDailyProgress(scope, dailyDay);
    const answers = (attempt?.answers ?? []).filter((answer): answer is NonNullable<typeof answer> => Boolean(answer));
    const saved = recordDaily({
      scope,
      day: dailyDay,
      number: dailyNo,
      dimensions: questions.map((question) => question.dimension),
      unitIds: questions.map((question) => question.unit.id),
      scores: results.map((result) => result.finalScore),
      max: questions.length * ROUND_MAX,
      completedAt: new Date().toISOString(),
      results,
      ...(answers.length === questions.length ? { answers } : {}),
      ...(attempt?.startId ? { startId: attempt.startId } : {}),
      // Beta: the data this Daily was played with (COR-5); a resume after a data deploy is caught by its unit ids.
      ...(loadedDataVersion(scope) ? { dataVersion: loadedDataVersion(scope)! } : {}),
    }, undefined, attempt?.startedDay);
    dailyRecord = saved.record;
    streak = saved.streak;
    // A past Daily, played after its day, is practice: it pays what Free Practice does, with nothing for a streak it
    // doesn't count for (WM, 22 Dec 2026).
    xp = saved.counted ? awardDailyXp(roundTotal, saved.streak, log) : awardPracticeXp(answersXp(scores), log);
    xpNote = saved.counted ? dailyXpNote(roundTotal, saved.streak) : answersXpNote(scores, xp.gained);
    saveDailyProgress(scope, dailyDay, null);
  }
  const freeze = freezeNote(streakBase, daysBefore, loadResultsData().streakDays);
  return { progress, xp: { ...xp!, note: xpNote, ...(freeze ? { freeze } : {}) }, stamps, streak, pinBest, dailyRecord };
};
