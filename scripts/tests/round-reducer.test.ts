// The App screen's round reducer (D1): start, answer, next, finish, resume and the other-tab moves.
// Run by scripts/run-tests.ts.
import { sampleWorldRegistry } from '../../src/data/sample-world-registry.ts';
import type { RoundQuestion } from '../../src/engine/picker.ts';
import { initialRoundState, roundReducer, RoundState, RoundSummary } from '../../src/app/roundReducer.ts';
import { parseGuess } from '../../src/app/roundHelpers.ts';
import type { QuestionResult } from '../../src/types.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

const units = sampleWorldRegistry.units.slice(0, 3);
const questions: RoundQuestion[] = [
  { dimension: 'outline', unit: units[0] },
  { dimension: 'capital', unit: units[1] },
  { dimension: 'location', unit: units[2] },
];
const result = (finalScore: number, hintUsed = false): QuestionResult => ({
  dimension: 'capital',
  rawScore: finalScore,
  finalScore,
  hintUsed,
  isCorrect: finalScore > 0,
  guessLabel: 'guess',
  answerLabel: 'answer',
  feedback: 'ok',
});
const question = (state: RoundState) => ({
  textGuess: state.textGuess,
  choiceGuessId: state.choiceGuessId,
  locationGuess: state.locationGuess,
  hintUsed: state.hintUsed,
  submitted: state.submitted,
  inputError: state.inputError,
});
const fresh = { textGuess: '', choiceGuessId: null, locationGuess: null, hintUsed: false, submitted: null, inputError: '' };

export const roundReducerTests = [
  {
    name: 'D1: round reducer: start a round, then a practice pass, from any state',
    run: () => {
      check(initialRoundState.phase === 'intro' && initialRoundState.questions.length === 0, 'starts on the intro');
      const begun = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      same([begun.phase, begun.isRetry, begun.index, begun.results, begun.summary], ['quiz', false, 0, [], null], 'begin');
      check(begun.questions === questions, 'keeps the questions given');
      same(question(begun), fresh, 'a fresh question');
      check(initialRoundState.phase === 'intro', 'pure: the old state is unchanged');
      // A practice pass from a summary, mid-quit-confirm and with a typed answer: all cleared.
      const busy: RoundState = { ...begun, phase: 'summary', confirmQuit: true, textGuess: 'x', inputError: 'e', index: 2, results: [result(1)] };
      const retry = roundReducer(busy, { type: 'begin', questions: questions.slice(0, 1), retry: true });
      same([retry.phase, retry.isRetry, retry.confirmQuit, retry.index, retry.results.length], ['quiz', true, false, 0, 0], 'retry');
      same(question(retry), fresh, 'retry question');
    },
  },
  {
    name: 'An estimate: the dial’s figure is the round’s text, and it clears an error',
    run: () => {
      const start = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      const dialled = (value: number, state = start): RoundState => roundReducer(state, { type: 'text', value: String(value) });
      const number = (state: RoundState): number | null => parseGuess('population', state.textGuess, 'metric').parsedRaw;
      same(number(start), null, 'no answer until the dial is moved');
      same(number(dialled(2_800_000)), 2_800_000, 'a figure from the dial');
      same(number(dialled(14_300_000, dialled(2_800_000))), 14_300_000, 'the last figure stands');
      // In miles the dial reads square miles; the game scores km².
      same(parseGuess('area', dialled(100).textGuess, 'imperial').parsedRaw, 258.998811034, 'an area dialled in sq mi');
      const failed = roundReducer(start, { type: 'error', message: 'e' });
      same(dialled(1500, failed).inputError, '', 'the error goes');
    },
  },
  {
    name: 'D1: round reducer: typing, picking, pinning, hint, error and answer',
    run: () => {
      let state = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      state = roundReducer(state, { type: 'error', message: 'Slide the dial first.' });
      check(state.inputError === 'Slide the dial first.', 'error shown');
      state = roundReducer(state, { type: 'text', value: 'Par' });
      same([state.textGuess, state.inputError], ['Par', ''], 'typing clears the error');
      state = roundReducer({ ...state, inputError: 'e' }, { type: 'choose', id: 'FRA' });
      same([state.choiceGuessId, state.inputError], ['FRA', ''], 'picking clears the error');
      state = roundReducer({ ...state, inputError: 'e' }, { type: 'pin', point: { lat: 48, lng: 2 } });
      same([state.locationGuess, state.inputError], [{ lat: 48, lng: 2 }, ''], 'pinning clears the error');
      state = roundReducer({ ...state, inputError: 'e' }, { type: 'hint' });
      same([state.hintUsed, state.inputError], [true, 'e'], 'a hint leaves the error');
      const answered = roundReducer(state, { type: 'answer', result: result(4000, true) });
      same([answered.submitted?.finalScore, answered.inputError, answered.index, answered.results.length], [4000, '', 0, 0], 'answer');
    },
  },
  {
    name: 'Round reducer: a skipped question keeps its hint, and nothing that was typed, picked or pinned',
    run: () => {
      let state = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      for (const action of [
        { type: 'text', value: '45' },
        { type: 'choose', id: 'FRA' },
        { type: 'pin', point: { lat: 48, lng: 2 } },
        { type: 'hint' },
        { type: 'error', message: 'e' },
      ] as const) state = roundReducer(state, action);
      const skipped = roundReducer(state, { type: 'skip', result: result(0, true) });
      same(question(skipped), { ...fresh, hintUsed: true, submitted: result(0, true) }, 'the result and the hint only');
      same([skipped.phase, skipped.index, skipped.results.length], ['quiz', 0, 0], 'the same question, with its answer showing');
      same(roundReducer({ ...state, hintUsed: false }, { type: 'skip', result: result(0) }).hintUsed, false, 'no hint used');
      same(question(roundReducer(skipped, { type: 'next', results: [result(0, true)] })), fresh, 'next question');
    },
  },
  {
    name: 'D1: round reducer: next question, then finish on the summary',
    run: () => {
      let state = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      state = roundReducer(state, { type: 'text', value: 'Paris' });
      state = roundReducer(state, { type: 'hint' });
      state = roundReducer(state, { type: 'answer', result: result(5000) });
      const first = [result(5000)];
      state = roundReducer(state, { type: 'next', results: first });
      same([state.phase, state.index], ['quiz', 1], 'next');
      check(state.results === first, 'results as given');
      same(question(state), fresh, 'the next question starts fresh');
      state = roundReducer(state, { type: 'answer', result: result(100) });
      state = roundReducer(state, { type: 'next', results: [...first, result(100)] });
      state = roundReducer(state, { type: 'answer', result: result(3000) });
      const all = [...first, result(100), result(3000)];
      const summary: RoundSummary = { scope: 'world', questions, results: all, averageScore: 8100 / 3, isRetry: false, isNewBest: false };
      const done = roundReducer(state, { type: 'finish', results: all, summary });
      same([done.phase, done.submitted, done.index], ['summary', null, 2], 'finish');
      check(done.summary === summary && done.results === all && done.questions === questions, 'summary, results and questions kept');
      // Back to the intro (Pinpoint's "Change difficulty", or Quit): everything dropped.
      const reset = roundReducer({ ...done, confirmQuit: true }, { type: 'reset' });
      same(reset, initialRoundState, 'reset');
    },
  },
  {
    name: 'D1: round reducer: resume a saved round as it was left',
    run: () => {
      const saved = [result(5000), result(2000), result(9)];
      const answered = roundReducer(initialRoundState, {
        type: 'resume',
        questions,
        retry: false,
        index: 1,
        results: saved,
        hintUsed: true,
        submitted: result(1500, true),
      });
      same([answered.phase, answered.index, answered.results.length, answered.hintUsed, answered.submitted?.finalScore], ['quiz', 1, 1, true, 1500], 'answered question stays answered');
      same([answered.textGuess, answered.inputError, answered.summary], ['', '', null], 'nothing typed');
      // An index past the end lands on the last question; results only up to the saved index.
      const late = roundReducer(initialRoundState, { type: 'resume', questions, retry: true, index: 7, results: saved, hintUsed: false, submitted: null });
      same([late.index, late.results.length, late.isRetry, late.submitted], [2, 3, true, null], 'clamped');
    },
  },
  {
    name: 'D1: round reducer: another tab is ahead, scored with a hint, or ended the round',
    run: () => {
      let state = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
      state = roundReducer(state, { type: 'text', value: 'Lon' });
      state = roundReducer({ ...state, confirmQuit: true }, { type: 'adopt', index: 1, results: [result(10)], hintUsed: true, submitted: result(20) });
      same([state.index, state.results.length, state.hintUsed, state.submitted?.finalScore, state.textGuess, state.confirmQuit], [1, 1, true, 20, '', true], 'adopt');
      state = roundReducer({ ...state, hintUsed: false }, { type: 'adoptAnswer', result: result(30, true) });
      same([state.hintUsed, state.submitted?.finalScore], [true, 30], 'adoptAnswer');
      const ended = roundReducer(state, { type: 'ended' });
      same([ended.phase, ended.submitted, ended.index, ended.results.length], ['intro', null, 1, 1], 'ended keeps the rest');
      // A finished Daily rebuilt from the store opens on its summary.
      const summary: RoundSummary = { scope: 'world', questions, results: [result(1)], averageScore: 1, isRetry: false, isNewBest: false };
      const shown = roundReducer(initialRoundState, { type: 'showSummary', questions, results: summary.results, summary });
      same([shown.phase, shown.questions.length, shown.results.length], ['summary', 3, 1], 'showSummary');
      same(roundReducer(state, { type: 'confirmQuit', value: false }).confirmQuit, false, 'confirmQuit');
    },
  },
];
