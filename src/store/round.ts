// The round in progress survives a refresh (per tab), so an accidental reload doesn't lose it.
import { GeoScope, QuestionResult, QuizDimension } from '../types';
import { HINT_COST as HINT_PENALTY } from '../engine/scoring';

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
  questions: Array<{ dimension: QuizDimension; unitId: string; choiceOptionIds?: string[] }>;
  index: number;
  results: QuestionResult[];
  isRetry: boolean;
  /** The current question's submitted result, so reloading after seeing the answer can't re-answer it. */
  submitted?: QuestionResult | null;
  hintUsed?: boolean;
  /** Classic, Pinpoint and Review: the run's id, shared with other tabs (Gate 2, R12-3). */
  runId?: string;
  /** Set in the shared copy when the round has been scored, so no other tab scores it again. */
  finished?: boolean;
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
 */
export const mergeForward = (stored: SavedRound | null, incoming: SavedRound): SavedRound => {
  if (!stored) return incoming;
  const ahead = incoming.index > stored.index ? incoming : stored;
  const behind = ahead === incoming ? stored : incoming;
  const results = [...ahead.results];
  behind.results.forEach((result, i) => {
    if (!results[i]) results[i] = result;
  });
  // First answer given for a question stands.
  stored.results.forEach((result, i) => {
    results[i] = result;
  });
  const sameQuestion = stored.index === incoming.index;
  const hintUsed = sameQuestion ? Boolean(stored.hintUsed || incoming.hintUsed) : ahead.hintUsed;
  let submitted = sameQuestion ? stored.submitted ?? incoming.submitted : ahead.submitted;
  // A hint seen in any tab costs, even if a tab scored the answer without knowing (Gate 1, N6).
  if (submitted && hintUsed && !submitted.hintUsed) {
    submitted = { ...submitted, hintUsed: true, finalScore: Math.max(0, submitted.rawScore - HINT_PENALTY) };
  }
  return {
    ...ahead,
    results: results.slice(0, Math.max(ahead.index, results.length)),
    submitted,
    hintUsed,
    startedDay: stored.startedDay ?? incoming.startedDay,
  };
};
