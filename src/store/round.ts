// The round in progress survives a refresh (per tab), so an accidental reload doesn't lose it.
import { GeoScope, QuestionResult, QuizDimension } from '../types';

export type SavedRound = {
  scope: GeoScope;
  /** Absent in rounds saved before the Daily existed: those are Classic. */
  mode?: 'classic' | 'daily' | 'pinpoint';
  /** Pinpoint setup ("easy:africa"), so a round resumes only under the same setup. */
  setup?: string;
  /** UTC day of a Daily round. */
  day?: string;
  questions: Array<{ dimension: QuizDimension; unitId: string; choiceOptionIds?: string[] }>;
  index: number;
  results: QuestionResult[];
  isRetry: boolean;
  /** The current question's submitted result, so reloading after seeing the answer can't re-answer it. */
  submitted?: QuestionResult | null;
  hintUsed?: boolean;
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

