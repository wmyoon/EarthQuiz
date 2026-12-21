// The round in progress survives a refresh (per tab), so an accidental reload doesn't lose it.
import { GeoScope, QuestionResult, QuizDimension } from '../types';
import { HINT_COST as HINT_PENALTY } from '../engine/scoring';
import type { DailyAnswer } from '../api/contract';

export type SavedRound = {
  scope: GeoScope;
  /** Absent in rounds saved before the Daily existed: those are Classic. */
  mode?: 'classic' | 'daily' | 'pinpoint' | 'review';
  /** Pinpoint setup ("easy:africa"), so a round resumes only under the same setup. */
  setup?: string;
  /** UTC day the attempt began (Daily): a Daily started on its own day still counts after midnight. */
  startedDay?: string;
  /** UTC day of a Daily round. */
  day?: string;
  questions: Array<{ dimension: QuizDimension; unitId: string; choiceOptionIds?: string[]; askedAs?: string }>;
  index: number;
  results: QuestionResult[];
  isRetry: boolean;
  /** Classic, Pinpoint and Review: places left unanswered and replaced on return, which don't come back (engine/redeal.ts). */
  dropped?: string[];
  /** The question at `index` has been on screen, so it is replaced on return. Rounds saved before this rule lack it. */
  shown?: boolean;
  /** The current question's submitted result, so reloading after seeing the answer can't re-answer it. */
  submitted?: QuestionResult | null;
  hintUsed?: boolean;
  /** Classic, Pinpoint and Review: the run's id, shared with other tabs (Gate 2, R12-3). */
  runId?: string;
  /** Set in the shared copy when the round has been scored, so no other tab scores it again. */
  finished?: boolean;
  /** Daily, beta testers only: each answer as given (for Post my score), by question. */
  answers?: Array<DailyAnswer | null>;
  /** Daily, beta testers only: the server's start id. */
  startId?: string;
  /** Daily, beta testers only: when the current question appeared (ms since 1970), so a reload keeps its clock. */
  shownAt?: number;
  /** Daily, beta testers only: when question 1 appeared (ms since 1970), for the clock on screen (app/DailyClock). */
  clockFrom?: number;
};

export const ROUND_SESSION_KEY = 'geo-fusion-round-in-progress';

/** The round in progress survives a refresh (per tab) so an accidental reload doesn't lose it. */
export const readSavedRound = (): SavedRound | null => {
  try {
    const raw = sessionStorage.getItem(ROUND_SESSION_KEY);
    const parsed = raw ? (JSON.parse(raw) as SavedRound) : null;
    return parsed && Array.isArray(parsed.questions) && Array.isArray(parsed.results) ? parsed : null;
  } catch {
    return null;
  }
};

export const writeSavedRound = (round: SavedRound | null): void => {
  try {
    if (round) {
      sessionStorage.setItem(ROUND_SESSION_KEY, JSON.stringify(round));
    } else {
      sessionStorage.removeItem(ROUND_SESSION_KEY);
    }
  } catch {
    // storage unavailable: resume just isn't offered
  }
};


/**
 * Merges two snapshots of the same Daily attempt so it only ever moves forward: the further question
 * wins, answers already given are never dropped or replaced, and a submitted answer is never cleared.
 * Two tabs can't rewind each other or answer a question the other has already revealed (Gate 1, F2).
 * The other rounds replace a question left unanswered (`dropped`): at the same place in the round, the
 * copy that has replaced more is the newer one, unless the question it replaced has an answer.
 */
export const mergeForward = (stored: SavedRound | null, incoming: SavedRound): SavedRound => {
  if (!stored) return incoming;
  const drops = (round: SavedRound): number => round.dropped?.length ?? 0;
  const dealtAgain = incoming.index === stored.index && drops(incoming) > drops(stored) && !stored.submitted;
  const ahead = incoming.index > stored.index || dealtAgain ? incoming : stored;
  const behind = ahead === incoming ? stored : incoming;
  const results = [...ahead.results];
  behind.results.forEach((result, i) => {
    if (!results[i]) results[i] = result;
  });
  // First answer given for a question stands.
  stored.results.forEach((result, i) => {
    results[i] = result;
  });
  const sameQuestion = stored.index === incoming.index && drops(stored) === drops(incoming);
  const hintUsed = sameQuestion ? Boolean(stored.hintUsed || incoming.hintUsed) : ahead.hintUsed;
  let submitted = sameQuestion ? stored.submitted ?? incoming.submitted : ahead.submitted;
  // A hint seen in any tab costs, even if a tab scored the answer without knowing (Gate 1, N6).
  if (submitted && hintUsed && !submitted.hintUsed) {
    submitted = { ...submitted, hintUsed: true, finalScore: Math.max(0, submitted.rawScore - HINT_PENALTY) };
  }
  const merged: SavedRound = {
    ...ahead,
    results: results.slice(0, Math.max(ahead.index, results.length)),
    submitted,
    hintUsed,
    startedDay: stored.startedDay ?? incoming.startedDay,
  };
  // Beta: answers as given follow the same rule (the first one given for a question stands), the start
  // id is never lost, and the question's clock keeps the time it first appeared.
  if (stored.answers || incoming.answers) {
    const answers = [...(ahead.answers ?? [])];
    (behind.answers ?? []).forEach((answer, i) => {
      if (!answers[i]) answers[i] = answer;
    });
    (stored.answers ?? []).forEach((answer, i) => {
      if (answer) answers[i] = answer;
    });
    // The hint cost the answer in another tab: the answer as posted says so too, or the server would score it
    // without the penalty (audit C-13, 13 Dec 2026).
    const current = answers[merged.index];
    if (submitted?.hintUsed && current && !current.hintUsed) answers[merged.index] = { ...current, hintUsed: true };
    merged.answers = answers;
  }
  const startId = stored.startId ?? incoming.startId;
  if (startId) merged.startId = startId;
  const shownAt = sameQuestion ? stored.shownAt ?? incoming.shownAt : ahead.shownAt;
  if (shownAt !== undefined) merged.shownAt = shownAt;
  else delete merged.shownAt;
  const clockFrom = stored.clockFrom ?? incoming.clockFrom;
  if (clockFrom !== undefined) merged.clockFrom = clockFrom;
  return merged;
};
