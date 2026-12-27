// The state of one Classic, Daily, Pinpoint or Review round on the App screen, as a pure reducer: which
// phase the screen is in, the questions, where the player is, the answers so far, and the question on
// screen (what's set, picked or pinned, the hint, the scored answer). Storage and other tabs stay in App.
import type { RoundQuestion } from '../engine/picker';
import type { GeoScope, Point, QuestionResult } from '../types';

export type QuizPhase = 'intro' | 'quiz' | 'summary';

export type RoundSummary = {
  scope: GeoScope;
  questions: RoundQuestion[];
  results: QuestionResult[];
  averageScore: number;
  isRetry: boolean;
  isNewBest: boolean;
  /**
   * A finished Daily naming a place that isn't in the data loaded now (U2, 14 Dec 2026): `questions` is empty
   * and only the score shows, with a note.
   */
  placesChanged?: boolean;
};

export type RoundState = {
  phase: QuizPhase;
  /** A practice pass over the misses: not scored. */
  isRetry: boolean;
  confirmQuit: boolean;
  questions: RoundQuestion[];
  index: number;
  /** Places left unanswered and replaced on return: they don't come back in this round (engine/redeal.ts). */
  dropped: string[];
  /** Results of the questions before `index`. */
  results: QuestionResult[];
  summary: RoundSummary | null;
  // The question on screen.
  textGuess: string;
  choiceGuessId: string | null;
  locationGuess: Point | null;
  hintUsed: boolean;
  submitted: QuestionResult | null;
  inputError: string;
};

export type RoundAction =
  /** A new round (or a practice pass when `retry`). */
  | { type: 'begin'; questions: RoundQuestion[]; retry: boolean }
  /** A saved round, exactly as it was left: an answered question stays answered, a used hint stays used. */
  | { type: 'resume'; questions: RoundQuestion[]; retry: boolean; index: number; results: QuestionResult[]; hintUsed: boolean; submitted: QuestionResult | null; dropped?: string[] }
  | { type: 'text'; value: string }
  | { type: 'choose'; id: string }
  | { type: 'pin'; point: Point }
  | { type: 'hint' }
  | { type: 'error'; message: string }
  /** The answer to the question on screen, scored. */
  | { type: 'answer'; result: QuestionResult }
  /** The question on screen skipped: scored 0. */
  | { type: 'skip'; result: QuestionResult }
  /** On to the next question; `results` now includes the one just answered. */
  | { type: 'next'; results: QuestionResult[] }
  /** The round is over: show its summary. */
  | { type: 'finish'; results: QuestionResult[]; summary: RoundSummary }
  /** A finished round shown from the store (a Daily played earlier). */
  | { type: 'showSummary'; questions: RoundQuestion[]; results: QuestionResult[]; summary: RoundSummary }
  /** Another tab is further along this round: jump to its question, with its answer shown if it has one. */
  | { type: 'adopt'; index: number; results: QuestionResult[]; hintUsed: boolean; submitted: QuestionResult | null }
  /** Another tab scored this question with a hint: take its penalised result. */
  | { type: 'adoptAnswer'; result: QuestionResult }
  /** The round ended elsewhere (another tab finished it, or it left storage): back to the intro. */
  | { type: 'ended' }
  | { type: 'confirmQuit'; value: boolean }
  /** Quit, or the window before a round put away: the round is dropped. */
  | { type: 'reset' };

const freshQuestion = {
  textGuess: '',
  choiceGuessId: null,
  locationGuess: null,
  hintUsed: false,
  submitted: null,
  inputError: '',
} satisfies Partial<RoundState>;

export const initialRoundState: RoundState = {
  phase: 'intro',
  isRetry: false,
  confirmQuit: false,
  questions: [],
  index: 0,
  dropped: [],
  results: [],
  summary: null,
  ...freshQuestion,
};

export const roundReducer = (state: RoundState, action: RoundAction): RoundState => {
  switch (action.type) {
    case 'begin':
      return {
        ...state,
        phase: 'quiz',
        isRetry: action.retry,
        confirmQuit: false,
        questions: action.questions,
        index: 0,
        dropped: [],
        results: [],
        summary: null,
        ...freshQuestion,
      };
    case 'resume':
      return {
        ...state,
        phase: 'quiz',
        isRetry: action.retry,
        confirmQuit: false,
        questions: action.questions,
        index: Math.min(action.index, action.questions.length - 1),
        dropped: action.dropped ?? [],
        results: action.results.slice(0, action.index),
        summary: null,
        ...freshQuestion,
        hintUsed: action.hintUsed,
        submitted: action.submitted,
      };
    case 'text':
      return { ...state, textGuess: action.value, inputError: '' };
    case 'choose':
      return { ...state, choiceGuessId: action.id, inputError: '' };
    case 'pin':
      return { ...state, locationGuess: action.point, inputError: '' };
    case 'hint':
      return { ...state, hintUsed: true };
    case 'error':
      return { ...state, inputError: action.message };
    case 'answer':
      return { ...state, inputError: '', submitted: action.result };
    case 'skip':
      // What was set, picked or pinned is not an answer, so none of it is shown as one.
      return { ...state, ...freshQuestion, hintUsed: state.hintUsed, submitted: action.result };
    case 'next':
      return { ...state, results: action.results, index: state.index + 1, ...freshQuestion };
    case 'finish':
      return { ...state, results: action.results, summary: action.summary, submitted: null, phase: 'summary' };
    case 'showSummary':
      return { ...state, questions: action.questions, results: action.results, summary: action.summary, phase: 'summary' };
    case 'adopt':
      return {
        ...state,
        index: action.index,
        results: action.results,
        textGuess: '',
        choiceGuessId: null,
        locationGuess: null,
        inputError: '',
        hintUsed: action.hintUsed,
        submitted: action.submitted,
      };
    case 'adoptAnswer':
      return { ...state, hintUsed: true, submitted: action.result };
    case 'ended':
      return { ...state, submitted: null, phase: 'intro' };
    case 'confirmQuit':
      return { ...state, confirmQuit: action.value };
    case 'reset':
      return { ...initialRoundState, results: [], questions: [] };
  }
};
