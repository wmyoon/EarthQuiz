// MNT-1 (14 Dec 2026): the App screen's resume and multi-tab rules (src/app/roundSync.ts), pinned as they
// behaved inside App.tsx before they were moved. D1–D7 are the Daily's rules and U1–U7 the oddities written
// out in AUDIT.md ("MNT-1 refactor"). Run by scripts/run-tests.ts.
import { sampleWorldRegistry } from '../../src/data/sample-world-registry.ts';
import type { RoundQuestion } from '../../src/engine/picker.ts';
import { initialRoundState, roundReducer, RoundState } from '../../src/app/roundReducer.ts';
import {
  adopted, afterUnplayable, emptyMeta, PLACES_CHANGED_DAILY, PLACES_CHANGED_ROUND, hintCounts, initialSavedRound, mergeWithShared, metaForBegin, planAdoption, planDailyStart, planResume,
  publishedRun, roundSnapshot, RoundMeta, savedRoundHere, sharedRunIdOf, SharedView, withDailyAnswer,
} from '../../src/app/roundSync.ts';
import { clockFace, digits, spoken, spokenRoughly } from '../../src/app/clockFace.ts';
import { readSharedView } from '../../src/app/roundHelpers.ts';
import { DailyRecord, loadDaily, loadDailyProgress, recordDaily, saveDailyProgress } from '../../src/store/progress.ts';
import { mergeForward, type SavedRound } from '../../src/store/round.ts';
import type { DailyAnswer } from '../../src/api/contract.ts';
import type { QuestionResult } from '../../src/types.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

/** A fresh in-memory localStorage, so the real store runs under Node; two "tabs" share it as browser tabs do. */
const memoryStorage = (): void => {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
};

const units = sampleWorldRegistry.units.slice(0, 3);
const questions: RoundQuestion[] = [
  { dimension: 'outline', unit: units[0] },
  { dimension: 'capital', unit: units[1] },
  { dimension: 'location', unit: units[2] },
];
const saved = (questions as RoundQuestion[]).map((q) => ({ dimension: q.dimension, unitId: q.unit.id, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs }));
const result = (finalScore: number, hintUsed = false): QuestionResult => ({
  dimension: 'capital',
  rawScore: hintUsed ? finalScore + 750 : finalScore,
  finalScore,
  hintUsed,
  isCorrect: finalScore > 0,
  guessLabel: 'guess',
  answerLabel: 'answer',
  feedback: 'ok',
});
const DAY = '2026-12-14';
const round = (over: Partial<SavedRound> = {}): SavedRound => ({ scope: 'world', mode: 'daily', day: DAY, questions: saved, index: 0, results: [], isRetry: false, ...over });
const view = (over: Partial<SharedView> = {}): SharedView => ({ finishedDaily: null, shared: null, runGone: false, ...over });
const record = (over: Partial<DailyRecord> = {}): DailyRecord => ({
  scope: 'world', day: DAY, number: 1, dimensions: questions.map((q) => q.dimension), unitIds: questions.map((q) => q.unit.id),
  scores: [5000, 4000, 3000], max: 15000, completedAt: `${DAY}T10:00:00.000Z`, results: [result(5000), result(4000), result(3000)], ...over,
});
/** The reducer state of a round in play at `index`. */
const playing = (index: number, over: Partial<RoundState> = {}): RoundState => {
  let state = roundReducer(initialRoundState, { type: 'begin', questions, retry: false });
  for (let i = 0; i < index; i++) {
    state = roundReducer(state, { type: 'answer', result: result(1000) });
    state = roundReducer(state, { type: 'next', results: [...state.results, result(1000)] });
  }
  return { ...state, ...over };
};
const answer = (text: string): DailyAnswer => ({ dimension: 'capital', input: { text }, hintUsed: false, seconds: 3 });
let ids = 0;
const newId = (): string => `run-${(ids += 1)}`;

export const roundSyncTests = [
  {
    name: 'MNT-1 D1: one attempt: a finished Daily offers nothing to resume and only shows; a started one only resumes',
    run: () => {
      const started = round({ index: 1, results: [result(5000)] });
      same(initialSavedRound(true, { dailyFinished: true, dailyProgress: started, tabRound: null }), null, 'finished: nothing to resume');
      same(initialSavedRound(true, { dailyFinished: false, dailyProgress: started, tabRound: null }), started, 'started: the attempt in localStorage');
      const tab = round({ mode: 'classic', day: undefined });
      same(initialSavedRound(false, { dailyFinished: true, dailyProgress: started, tabRound: tab }), tab, 'other games: this tab\'s round');
      same(planDailyStart({ finished: true, started, day: DAY, mountedDay: DAY, today: DAY }), { kind: 'shown' }, 'finished wins over started');
      same(planDailyStart({ finished: false, started, day: DAY, mountedDay: DAY, today: DAY }), { kind: 'resume', round: started }, 'started resumes');
      same(planDailyStart({ finished: false, started: null, day: DAY, mountedDay: DAY, today: DAY }), { kind: 'new' }, 'neither: a new attempt');
    },
  },
  {
    name: 'MNT-1 D7: a Daily opened as today\'s goes to the new day after 00:00 UTC; a past Daily\'s own link still starts',
    run: () => {
      same(planDailyStart({ finished: false, started: null, day: DAY, mountedDay: DAY, today: '2026-12-15' }), { kind: 'rollover', day: '2026-12-15' }, 'rolled over');
      same(planDailyStart({ finished: false, started: null, day: '2026-12-10', mountedDay: DAY, today: '2026-12-15' }), { kind: 'new' }, 'a past Daily');
      const started = round();
      same(planDailyStart({ finished: false, started, day: DAY, mountedDay: DAY, today: '2026-12-15' }).kind, 'resume', 'started before midnight: still resumes (N15)');
    },
  },
  {
    name: 'MNT-1: a saved round belongs to the screen only with the same scope, mode, Daily day and Pinpoint setup',
    run: () => {
      const screen = { scope: 'world' as const, mode: 'daily' as const, dailyDay: DAY, setupKey: 'easy:all' };
      const daily = round();
      same(savedRoundHere(daily, screen), daily, 'same Daily');
      same(savedRoundHere(round({ day: '2026-12-13' }), screen), null, 'another day');
      same(savedRoundHere(round({ scope: 'china' }), screen), null, 'another scope');
      same(savedRoundHere(null, screen), null, 'nothing saved');
      const old = round({ mode: undefined, day: undefined });
      same(savedRoundHere(old, { ...screen, mode: 'classic' }), old, 'a round saved before modes existed is Classic');
      const pin = round({ mode: 'pinpoint', day: undefined, setup: 'easy:africa' });
      same(savedRoundHere(pin, { ...screen, mode: 'pinpoint', setupKey: 'easy:africa' }), pin, 'same Pinpoint setup');
      same(savedRoundHere(pin, { ...screen, mode: 'pinpoint', setupKey: 'hard:africa' }), null, 'another Pinpoint setup');
      same(savedRoundHere(round({ mode: 'review', day: 'x' }), { ...screen, mode: 'review' }), round({ mode: 'review', day: 'x' }), 'the day only matters for the Daily');
    },
  },
  {
    name: 'MNT-1: practice passes and rounds not in play never adopt; a Classic/Pinpoint/Review run scored elsewhere or dropped ends (R12-3)',
    run: () => {
      const shared = round({ mode: 'classic', index: 2, finished: true });
      same(planAdoption({ units, isDaily: false, round: playing(0, { isRetry: true }), runId: 'r', hasDailyRecord: false, view: view({ shared, runGone: true }) }), { kind: 'none', actions: [] }, 'practice');
      same(planAdoption({ units, isDaily: true, round: playing(0, { isRetry: true }), runId: null, hasDailyRecord: false, view: view({ finishedDaily: record() }) }), { kind: 'none', actions: [] }, 'Daily practice');
      same(planAdoption({ units, isDaily: false, round: { ...playing(0), phase: 'summary' }, runId: 'r', hasDailyRecord: false, view: view({ shared }) }), { kind: 'none', actions: [] }, 'not in play');
      same(planAdoption({ units, isDaily: false, round: playing(0), runId: null, hasDailyRecord: false, view: view({ shared }) }), { kind: 'none', actions: [] }, 'no run id');
      const ended = planAdoption({ units, isDaily: false, round: playing(0), runId: 'r', hasDailyRecord: false, view: view({ shared }) });
      same(ended, { kind: 'runEnded' }, 'scored in another tab');
      check(adopted(ended), 'ending counts as adopted (the submit or Next stops)');
      same(planAdoption({ units, isDaily: false, round: playing(0), runId: 'r', hasDailyRecord: false, view: view({ runGone: true }) }), { kind: 'runEnded' }, 'pushed out of storage');
      same(planAdoption({ units, isDaily: false, round: playing(0), runId: 'r', hasDailyRecord: false, view: view({ finishedDaily: record() }) }), { kind: 'none', actions: [] }, 'a Daily record never ends a Classic run');
    },
  },
  {
    name: 'MNT-1 D5: the Daily\'s intro or summary refreshes from storage (N8); finished in another tab mid-round shows that result',
    run: () => {
      const intro = initialRoundState;
      const attempt = round({ index: 1 });
      same(planAdoption({ units, isDaily: true, round: intro, runId: null, hasDailyRecord: false, view: view({ shared: attempt }) }), { kind: 'refresh', dailyRecord: null, savedRound: attempt }, 'started elsewhere: offered to resume');
      const done = record();
      same(planAdoption({ units, isDaily: true, round: intro, runId: null, hasDailyRecord: false, view: view({ finishedDaily: done, shared: attempt }) }), { kind: 'refresh', dailyRecord: done, savedRound: null }, 'finished elsewhere: its record, nothing to resume');
      same(planAdoption({ units, isDaily: true, round: intro, runId: null, hasDailyRecord: true, view: view({ finishedDaily: done }) }), { kind: 'refresh', dailyRecord: null, savedRound: null }, 'record already on screen: not set again');
      check(!adopted(planAdoption({ units, isDaily: true, round: intro, runId: null, hasDailyRecord: false, view: view({ finishedDaily: done }) })), 'a refresh is not adopting');
      const mid = planAdoption({ units, isDaily: true, round: playing(1), runId: null, hasDailyRecord: false, view: view({ finishedDaily: done, shared: attempt }) });
      same(mid, { kind: 'finishedDaily', record: done }, 'mid-round: the record that counted');
      check(adopted(mid), 'adopted');
    },
  },
  {
    name: 'MNT-1 D2/D5: another tab further along: jump to its question with its answer shown, results up to there, never past the end',
    run: () => {
      const here = playing(0);
      const further = round({ index: 2, results: [result(5000), result(4000)], submitted: result(3000) });
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: further }) }), {
        kind: 'adopt', actions: [{ type: 'adopt', index: 2, results: [result(5000), result(4000)], hintUsed: false, submitted: result(3000) }], resetGuards: true,
      }, 'jumped');
      const past = round({ index: 3, results: [result(1), result(2), result(3)] });
      const plan = planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: past }) });
      same(plan.kind === 'adopt' ? plan.actions[0] : null, { type: 'adopt', index: 2, results: [result(1), result(2), result(3)], hintUsed: false, submitted: null }, 'index clamped to the last question');
      const answeredThere = round({ index: 0, submitted: result(2000) });
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: answeredThere }) }), {
        kind: 'adopt', actions: [{ type: 'adopt', index: 0, results: [], hintUsed: false, submitted: result(2000) }], resetGuards: true,
      }, 'same question answered there: its answer, not a second one');
      same(planAdoption({ units, isDaily: true, round: playing(1), runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 0, submitted: result(9) }) }) }), { kind: 'none', actions: [] }, 'this tab is further: nothing');
      same(planAdoption({ units, isDaily: true, round: { ...here, submitted: result(100) }, runId: null, hasDailyRecord: false, view: view({ shared: answeredThere }) }), { kind: 'none', actions: [] }, 'both answered: this tab\'s stays on screen');
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view() }), { kind: 'none', actions: [] }, 'no shared copy');
      const classic = planAdoption({ units, isDaily: false, round: here, runId: 'r', hasDailyRecord: false, view: view({ shared: { ...further, mode: 'classic' } }) });
      same(classic.kind, 'adopt', 'Classic follows its run the same way (R12-3)');
    },
  },
  {
    name: 'MNT-1 D3: a hint seen in another tab costs here (N6); scored here without it while the other took it: the penalised result (N13)',
    run: () => {
      const here = playing(1);
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 1, hintUsed: true }) }) }), { kind: 'none', actions: [{ type: 'hint' }] }, 'hint applied, not adopted');
      same(planAdoption({ units, isDaily: true, round: { ...here, hintUsed: true }, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 1, hintUsed: true }) }) }), { kind: 'none', actions: [] }, 'already used here');
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 0, hintUsed: true }) }) }), { kind: 'none', actions: [] }, 'a hint on another question');
      same(planAdoption({ units, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 1, hintUsed: true, results: [result(1)], submitted: result(2000, true) }) }) }), {
        kind: 'adopt', actions: [{ type: 'hint' }, { type: 'adopt', index: 1, results: [result(1)], hintUsed: true, submitted: result(2000, true) }], resetGuards: true,
      }, 'hint then answer there: both');
      const n13 = planAdoption({ units, isDaily: true, round: { ...here, submitted: result(5000) }, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 1, submitted: result(4250, true) }) }) });
      same(n13, { kind: 'adopt', actions: [{ type: 'adoptAnswer', result: result(4250, true) }], resetGuards: false }, 'N13: the penalised result, timing guards kept');
      same(planAdoption({ units, isDaily: true, round: { ...here, submitted: result(4250, true) }, runId: null, hasDailyRecord: false, view: view({ shared: round({ index: 1, submitted: result(4250, true) }) }) }), { kind: 'none', actions: [] }, 'hint already counted here');
      check(hintCounts(true, 1, null), 'own hint');
      check(hintCounts(false, 1, round({ index: 1, hintUsed: true })), 'hint on this question elsewhere');
      check(!hintCounts(false, 1, round({ index: 0, hintUsed: true })), 'hint on another question');
      check(!hintCounts(false, 1, null), 'none');
    },
  },
  {
    name: 'MNT-1 D2: on Next the shared copy\'s answers stand over this tab\'s; without one, this tab\'s',
    run: () => {
      same(mergeWithShared([result(100)], result(200), null), [result(100), result(200)], 'no shared copy');
      same(mergeWithShared([result(100)], result(200), round({ index: 1, results: [result(5000)], submitted: result(4000) })), [result(5000), result(4000)], 'first answers stand');
      same(mergeWithShared([result(100)], result(200), round({ index: 1, results: [result(5000)] })), [result(5000), result(200)], 'not yet answered there: this tab\'s');
      same(mergeWithShared([result(100), result(150)], result(200), round({ index: 1, results: [result(5000)], submitted: result(4000) })), [result(5000), result(4000), result(200)], 'past the shared copy: this tab\'s');
    },
  },
  {
    name: 'MNT-1 D4: the snapshot saved after every change: day, setup, run id, start day (R2-1), clock and beta answers',
    run: () => {
      const meta: RoundMeta = { runId: 'run-a', startDay: null, dailyAnswers: [answer('Paris'), null], shownAt: null };
      const base = { round: playing(1, { hintUsed: true }), scope: 'world' as const, dailyDay: DAY, setupKey: 'easy:all', meta, ready: true, now: 1000, today: DAY };
      const daily = roundSnapshot({ ...base, mode: 'daily', betaDaily: true });
      same([daily.snapshot.day, daily.snapshot.setup, daily.snapshot.runId, daily.snapshot.startedDay], [DAY, undefined, undefined, DAY], 'Daily: its day, no run id, today as start day');
      same([daily.snapshot.index, daily.snapshot.hintUsed, daily.snapshot.answers, daily.snapshot.shownAt], [1, true, [answer('Paris'), null], 1000], 'beta: answers and when the question appeared');
      same([daily.meta.startDay, daily.meta.shownAt], [null, { index: 1, at: 1000 }], 'Daily leaves the start day alone; the clock starts now');
      same(daily.snapshot.questions, saved, 'questions by id');
      const later = roundSnapshot({ ...base, mode: 'daily', betaDaily: true, meta: daily.meta, now: 9000, today: '2026-12-15' });
      same([later.snapshot.shownAt, later.snapshot.startedDay], [1000, '2026-12-15'], 'same question keeps its time; the Daily\'s start day is "today" again (first write wins in the merge)');
      // A question that can't be answered yet (its outline or the globe is on its way) has no time: it runs from the first save that says it can.
      const waiting = roundSnapshot({ ...base, mode: 'daily', betaDaily: true, ready: false });
      same(['shownAt' in waiting.snapshot, waiting.snapshot.answers, waiting.meta.shownAt], [false, [answer('Paris'), null], null], 'not ready: saved, with its answers, but without a time');
      const arrived = roundSnapshot({ ...base, mode: 'daily', betaDaily: true, meta: waiting.meta, now: 4000 });
      same([arrived.snapshot.shownAt, arrived.meta.shownAt], [4000, { index: 1, at: 4000 }], 'ready: its time starts then');
      same(roundSnapshot({ ...base, mode: 'daily', betaDaily: true, meta: arrived.meta, ready: false, now: 9000 }).snapshot.shownAt, 4000, 'and is kept whatever comes after');
      const first = { ...base, round: playing(0), mode: 'daily' as const, betaDaily: true, meta: { ...meta, dailyAnswers: [] } };
      check(!('clockFrom' in roundSnapshot({ ...first, ready: false }).snapshot), 'question 1 not ready: the Daily\'s clock has not started');
      same(roundSnapshot({ ...first, now: 2500 }).snapshot.clockFrom, 2500, 'question 1 ready: the Daily\'s clock starts with it');
      // Another tab's copy, saved before this one's question was ready, takes its time from the one that was.
      same(mergeForward(waiting.snapshot, arrived.snapshot).shownAt, 4000, 'merged: the first time given stands');
      check(roundSnapshot({ ...base, mode: 'daily', betaDaily: false }).snapshot.answers === undefined, 'not joined: no answers or clock');
      const review = roundSnapshot({ ...base, mode: 'review', betaDaily: false, today: '2026-12-13' });
      same([review.snapshot.runId, review.snapshot.startedDay, review.meta.startDay, review.snapshot.day], ['run-a', '2026-12-13', '2026-12-13', undefined], 'Review: run id, start day set once');
      const afterMidnight = roundSnapshot({ ...base, mode: 'review', betaDaily: false, meta: review.meta, today: DAY });
      same(afterMidnight.snapshot.startedDay, '2026-12-13', 'a Review started before midnight keeps its day (R2-1)');
      same(roundSnapshot({ ...base, mode: 'pinpoint', betaDaily: false }).snapshot.setup, 'easy:all', 'Pinpoint keeps its setup');
      const v = publishedRun(null, { ...review.snapshot, runId: 'run-a' });
      same([v.v, v.runId], [2, 'run-a'], 'version = index × 2 (+1 once answered)');
      same(publishedRun(null, { ...review.snapshot, runId: 'run-a', submitted: result(1) }).v, 3, 'answered');
      same(publishedRun({ ...review.snapshot, index: 2, results: [result(9), result(8)] }, { ...review.snapshot, runId: 'run-a' }).index, 2, 'merged forward: never rewinds');
    },
  },
  {
    name: 'MNT-1 D4/U2: resuming: as it was left; a run scored elsewhere or dropped can\'t resume; with a place missing from the data, the Daily starts again and any other round is dropped, with a note',
    run: () => {
      ids = 0;
      const left = round({ index: 1, results: [result(5000)], submitted: result(4000), startedDay: '2026-12-13', answers: [answer('Paris'), answer('Rome')], shownAt: 777 });
      const plan = planResume({ round: left, sharedRun: null, runGone: false, units, meta: emptyMeta, newId });
      same(plan.kind === 'resume' ? [plan.meta, plan.action, plan.submitted] : null, [
        { runId: null, startDay: '2026-12-13', dailyAnswers: [answer('Paris'), answer('Rome')], shownAt: { index: 1, at: 777 } },
        { type: 'resume', questions, retry: false, index: 1, results: [result(5000)], hintUsed: false, submitted: result(4000) },
        true,
      ], 'Daily: no run id; day, answers and clock kept');
      check(sharedRunIdOf(left) === null, 'a Daily has no shared run to check');
      const classic = round({ mode: 'classic', day: undefined, runId: 'run-x', index: 0, hintUsed: true });
      check(sharedRunIdOf(classic) === 'run-x' && sharedRunIdOf({ ...classic, isRetry: true }) === null, 'Classic checks its run; practice doesn\'t');
      same(planResume({ round: classic, sharedRun: { ...classic, finished: true }, runGone: false, units, meta: emptyMeta, newId }), { kind: 'runEnded', runId: 'run-x' }, 'scored in another tab');
      same(planResume({ round: classic, sharedRun: null, runGone: true, units, meta: emptyMeta, newId }), { kind: 'runEnded', runId: 'run-x' }, 'pushed out of storage');
      const moved = planResume({ round: classic, sharedRun: { ...classic, hintUsed: false, index: 2, results: [result(1), result(2)] }, runGone: false, units, meta: emptyMeta, newId });
      same(moved.kind === 'resume' ? [moved.meta.runId, moved.action.type === 'resume' && moved.action.index, moved.action.type === 'resume' && moved.action.hintUsed] : null, ['run-x', 2, false], 'resumes from the run\'s newest shared state');
      const noId = planResume({ round: { ...classic, runId: undefined }, sharedRun: null, runGone: false, units, meta: emptyMeta, newId });
      same(noId.kind === 'resume' ? [noId.meta.runId, noId.meta.startDay] : null, ['run-1', null], 'an old round without a run id gets a new one');
      const practice = planResume({ round: { ...classic, runId: undefined, isRetry: true }, sharedRun: null, runGone: false, units, meta: emptyMeta, newId });
      same(practice.kind === 'resume' ? practice.meta.runId : 'x', null, 'practice: no run id');
      const hinted = planResume({ round: { ...left, submitted: result(4250, true), hintUsed: false }, sharedRun: null, runGone: false, units, meta: emptyMeta, newId });
      same(hinted.kind === 'resume' && hinted.action.type === 'resume' ? hinted.action.hintUsed : null, true, 'an answer scored with a hint keeps the hint shown');
      const kept: RoundMeta = { runId: 'run-old', startDay: null, dailyAnswers: [], shownAt: null };
      const missing = planResume({ round: { ...left, questions: [...saved.slice(0, 2), { dimension: 'location', unitId: 'NOT-A-PLACE' }] }, sharedRun: null, runGone: false, units, meta: kept, newId });
      same(missing, { kind: 'unplayable', meta: { runId: 'run-old', startDay: '2026-12-13', dailyAnswers: [answer('Paris'), answer('Rome')], shownAt: { index: 1, at: 777 } } }, 'U2: nothing resumed; the day, answers and clock were already taken, the run id wasn\'t');
      same(afterUnplayable({ ...left, mode: 'daily' }), { kind: 'restartDaily', notice: PLACES_CHANGED_DAILY }, 'U2: the Daily starts again, with a note');
      same(afterUnplayable({ ...left, mode: 'daily', isRetry: true }).kind, 'dropped', 'a Daily practice pass is dropped');
      same(afterUnplayable(classic), { kind: 'dropped', notice: PLACES_CHANGED_ROUND }, 'U2: any other round is dropped, with a note');
    },
  },
  {
    name: 'The Daily’s clock: five minutes from question 1, a question’s last 15 seconds, and over time by the server’s limits',
    run: () => {
      const at = (over: Partial<SavedRound>, seconds: number) => clockFace(round({ clockFrom: 1000, shownAt: 1000, ...over }), 1000 + seconds * 1000);
      const given = (seconds: number): DailyAnswer => ({ ...answer('Paris'), seconds });
      same(at({}, 0), { kind: 'daily', seconds: 300 }, 'starts full');
      same(at({}, -50), { kind: 'daily', seconds: 300 }, 'a device clock put back');
      same(at({}, 44), { kind: 'daily', seconds: 256 }, 'the Daily’s time');
      same(at({}, 46), { kind: 'question', seconds: 14 }, 'the question’s last seconds');
      same(at({}, 60), { kind: 'question', seconds: 0 }, 'exactly 60 s still counts');
      same(at({}, 60.1), { kind: 'over' }, 'over 60 s on a question');
      same(at({ submitted: result(0), answers: [given(50)] }, 100), { kind: 'daily', seconds: 200 }, 'answered: only the Daily’s time runs');
      same(at({ index: 1, shownAt: 100_000, answers: [given(61)] }, 101), { kind: 'over' }, 'over time stays over');
      same(at({ index: 4, shownAt: 246_000 }, 295), { kind: 'daily', seconds: 5 }, 'the Daily ends first');
      same(at({ index: 4, submitted: result(0) }, 301), { kind: 'over' }, 'over five minutes');
      same(clockFace(round({ shownAt: 1000 }), 2000), null, 'an attempt from before the start was kept: no clock');
      same(clockFace(record({ clockFrom: 1000, answers: [given(50)] }), 281_000), { kind: 'daily', seconds: 20 }, 'finished, not posted: it still runs');
      same(clockFace(record({ clockFrom: 1000, answers: [given(61)] }), 100_000), { kind: 'over' }, 'finished, with one question over 60 s');
      same([125, 60, 59].map((seconds) => spokenRoughly({ kind: 'daily', seconds })), ['2 minutes left', '1 minute left', 'less than a minute left'], 'on the Post button');
      same([digits(300), digits(65), digits(9)], ['5:00', '1:05', '0:09'], 'digits');
      same([spoken({ kind: 'daily', seconds: 61 }), spoken({ kind: 'question', seconds: 1 })], ['1 minute 1 second left for the Daily', '1 second left on this question'], 'spoken');
    },
  },
  {
    name: 'The Daily’s clock keeps the first start: later questions, a reload and another tab never restart it',
    run: () => {
      memoryStorage();
      const save = (index: number, now: number, meta = emptyMeta) => {
        const s = roundSnapshot({ round: playing(index), mode: 'daily', scope: 'world', dailyDay: DAY, setupKey: 'easy:all', meta, betaDaily: true, ready: true, now, today: DAY });
        saveDailyProgress('world', DAY, s.snapshot);
        return s.meta;
      };
      save(0, 1000);
      save(0, 9000); // another tab, opened later
      same(loadDailyProgress('world', DAY)?.clockFrom, 1000, 'question 1');
      save(1, 50_000);
      same(loadDailyProgress('world', DAY)?.clockFrom, 1000, 'question 2');
      same(roundSnapshot({ round: playing(0), mode: 'daily', scope: 'world', dailyDay: DAY, setupKey: 'easy:all', meta: emptyMeta, betaDaily: false, ready: true, now: 1, today: DAY }).snapshot.clockFrom, undefined, 'not joined: none kept');
    },
  },
  {
    name: 'U7: a new round: a new run id (none for practice), and its answers, clock and start day cleared',
    run: () => {
      ids = 10;
      const meta: RoundMeta = { runId: 'old', startDay: '2026-12-01', dailyAnswers: [answer('x')], shownAt: { index: 0, at: 1 } };
      same(metaForBegin(meta, false, newId), { runId: 'run-11', startDay: null, dailyAnswers: [], shownAt: null }, 'U7: no start day from the round before');
      same(metaForBegin(meta, true, newId).runId, null, 'practice: no run');
      // After a run ended in another tab yesterday, Play starts a Review today: it counts for today.
      const review = roundSnapshot({ round: playing(0), mode: 'review', scope: 'world', dailyDay: DAY, setupKey: 'easy:all', meta: metaForBegin(meta, false, newId), betaDaily: false, ready: true, now: 1, today: '2026-12-02' });
      same(review.snapshot.startedDay, '2026-12-02', 'U7: the first save gives it today');
      const first = withDailyAnswer(emptyMeta, 1, answer('Paris'));
      same(first.dailyAnswers, [undefined, answer('Paris')].map((a) => a ?? null), 'kept at its question');
      same(emptyMeta.dailyAnswers, [], 'the old meta is unchanged');
    },
  },
  {
    name: 'MNT-1 D2/D3/D5: two tabs on one Daily through the real store: the later tab follows, the first answer stands, a finish elsewhere shows',
    run: () => {
      memoryStorage();
      const base = { scope: 'world' as const, mode: 'daily' as const, dailyDay: DAY, setupKey: '', betaDaily: false, ready: true, now: 1, today: DAY };
      // Tab A answers question 1 with 5,000 and saves; tab B, still on question 1 unanswered, looks.
      const tabA = roundReducer(playing(0), { type: 'answer', result: result(5000) });
      saveDailyProgress('world', DAY, roundSnapshot({ ...base, round: tabA, meta: emptyMeta }).snapshot);
      const tabB = playing(0);
      const seen = readSharedView(true, 'world', DAY, null, false);
      const plan = planAdoption({ units, isDaily: true, round: tabB, runId: null, hasDailyRecord: false, view: seen });
      same(plan.kind === 'adopt' ? plan.actions : null, [{ type: 'adopt', index: 0, results: [], hintUsed: false, submitted: result(5000) }], 'B shows A\'s answer');
      // B saves its own (different) answer anyway: the stored one stands.
      const tabBAnswered = roundReducer(tabB, { type: 'answer', result: result(10) });
      saveDailyProgress('world', DAY, roundSnapshot({ ...base, round: tabBAnswered, meta: emptyMeta }).snapshot);
      same(readSharedView(true, 'world', DAY, null, false).shared?.submitted, result(5000), 'first answer stands');
      same(mergeWithShared([], result(10), readSharedView(true, 'world', DAY, null, false).shared), [result(5000)], 'and is what B moves on with');
      // A finishes; B, mid-round, is told so.
      recordDaily(record(), DAY, DAY);
      saveDailyProgress('world', DAY, null);
      const after = planAdoption({ units, isDaily: true, round: tabB, runId: null, hasDailyRecord: false, view: readSharedView(true, 'world', DAY, null, false) });
      same(after.kind, 'finishedDaily', 'B shows the finished Daily');
      check(loadDaily('world', DAY) !== null, 'one record');
      same(readSharedView(true, 'world', DAY, null, true), { finishedDaily: null, shared: null, runGone: false }, 'a practice pass reads nothing');
    },
  },
];
