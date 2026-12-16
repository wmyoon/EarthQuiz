// The App screen's resume and multi-tab rules (Classic, Daily, Pinpoint, Review), as pure functions (MNT-1,
// 14 Dec 2026). App reads storage, passes what it read in, and applies what comes back: nothing here touches
// storage, the clock, the network or React. The Daily's rules are written out in AUDIT.md ("MNT-1 refactor").
import type { DailyAnswer } from '../api/contract';
import type { RoundQuestion } from '../engine/picker';
import type { DailyRecord } from '../store/progress';
import { mergeForward, type SavedRound } from '../store/round';
import type { GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import type { RoundAction, RoundState } from './roundReducer';
import type { AppMode } from './roundHelpers';

/** What App keeps about the round on screen beside the reducer's state. */
export type RoundMeta = {
  /** Classic, Pinpoint and Review: this round's id, shared with other tabs (Gate 2, R12-3). */
  runId: string | null;
  /** UTC day the round began (set on its first save; restored on resume). */
  startDay: string | null;
  /** Beta, the Daily: each answer as given (kept across a reload). */
  dailyAnswers: Array<DailyAnswer | null>;
  /** Beta, the Daily: when the question on screen appeared. */
  shownAt: { index: number; at: number } | null;
};

export const emptyMeta: RoundMeta = { runId: null, startDay: null, dailyAnswers: [], shownAt: null };

/**
 * A new round (or practice pass): a new run id unless practising, and no start day yet: the first save
 * gives it today's (U7, 14 Dec 2026: it used to keep the round before's, so a Review could count for that day).
 */
export const metaForBegin = (meta: RoundMeta, retry: boolean, newId: () => string): RoundMeta => ({
  ...meta,
  runId: retry ? null : newId(),
  startDay: null,
  dailyAnswers: [],
  shownAt: null,
});

/** The first answer given to a question is the one kept for Post my score. */
export const withDailyAnswer = (meta: RoundMeta, index: number, answer: DailyAnswer): RoundMeta => {
  const dailyAnswers = [...meta.dailyAnswers];
  dailyAnswers[index] = answer;
  return { ...meta, dailyAnswers };
};

/** What another tab (or storage) says about this round, read by App just before deciding. */
export type SharedView = {
  /** The Daily: its finished record, if any tab finished it. */
  finishedDaily: DailyRecord | null;
  /** The shared copy: the Daily's attempt, or (Classic, Pinpoint, Review) the run's. */
  shared: SavedRound | null;
  /** Classic, Pinpoint, Review: the run was pushed out of storage. */
  runGone: boolean;
};

export type AdoptInput = {
  isDaily: boolean;
  round: Pick<RoundState, 'phase' | 'isRetry' | 'index' | 'hintUsed' | 'submitted' | 'questions'>;
  runId: string | null;
  /** The Daily: this screen already holds its finished record. */
  hasDailyRecord: boolean;
  view: SharedView;
};

export type AdoptPlan =
  /** Nothing to take over (a hint seen elsewhere may still apply). Not adopted. */
  | { kind: 'none'; actions: RoundAction[] }
  /** The Daily's intro or summary: refresh what it offers (Gate 1, N8). Not adopted. */
  | { kind: 'refresh'; dailyRecord: DailyRecord | null; savedRound: SavedRound | null }
  /** Classic, Pinpoint, Review: scored in another tab or pushed out of storage (R12-3). Adopted. */
  | { kind: 'runEnded' }
  /** The Daily was finished in another tab: show that result. Adopted. */
  | { kind: 'finishedDaily'; record: DailyRecord }
  /** Another tab is further along, or scored this question with a hint. Adopted. */
  | { kind: 'adopt'; actions: RoundAction[]; resetGuards: boolean };

/** Whether the plan took over the round, so the action that asked (submit, Next) stops there. */
export const adopted = (plan: AdoptPlan): boolean => plan.kind === 'runEnded' || plan.kind === 'finishedDaily' || plan.kind === 'adopt';

/**
 * Daily, several tabs: if the shared attempt is further along than this tab (another tab answered or
 * revealed a question), jump to it with the revealed answer shown, so no question is answered twice and
 * no answer seen in one tab can be used in another (Gate 1, F2). Classic, Pinpoint and Review do the same
 * with their run, and stop when another tab scored it (Gate 2, R12-3).
 */
export const planAdoption = ({ isDaily, round, runId, hasDailyRecord, view }: AdoptInput): AdoptPlan => {
  const none: AdoptPlan = { kind: 'none', actions: [] };
  if (round.isRetry) return none;
  if (!isDaily) {
    if (round.phase !== 'quiz' || !runId) return none;
    if (view.runGone || view.shared?.finished) return { kind: 'runEnded' };
  } else if (round.phase !== 'quiz') {
    const done = view.finishedDaily;
    return { kind: 'refresh', dailyRecord: done && !hasDailyRecord ? done : null, savedRound: done ? null : view.shared };
  }
  const finished = isDaily ? view.finishedDaily : null;
  if (finished) return { kind: 'finishedDaily', record: finished };
  const stored = view.shared;
  if (!stored) return none;
  const actions: RoundAction[] = [];
  // A hint seen in another tab on this question applies here too (Gate 1, N6).
  if (stored.index === round.index && stored.hintUsed && !round.hintUsed && !round.submitted) actions.push({ type: 'hint' });
  // This tab scored without a hint that another tab took at the same moment: take the penalised result (N13).
  if (stored.index === round.index && round.submitted && !round.submitted.hintUsed && stored.submitted?.hintUsed) {
    return { kind: 'adopt', actions: [...actions, { type: 'adoptAnswer', result: stored.submitted }], resetGuards: false };
  }
  const ahead = stored.index > round.index || (stored.index === round.index && Boolean(stored.submitted) && !round.submitted);
  if (!ahead) return { kind: 'none', actions };
  actions.push({
    type: 'adopt',
    index: Math.min(stored.index, round.questions.length - 1),
    results: stored.results.slice(0, stored.index),
    hintUsed: Boolean(stored.hintUsed || stored.submitted?.hintUsed),
    submitted: stored.submitted ?? null,
  });
  return { kind: 'adopt', actions, resetGuards: true };
};

/** A hint seen in any tab on this question costs here too (Gate 1, N6). */
export const hintCounts = (hintUsed: boolean, index: number, shared: SavedRound | null): boolean =>
  hintUsed || Boolean(shared && shared.index === index && shared.hintUsed);

/** On Next: the shared copy is the source of truth (first answer stands, every hint penalty applied). */
export const mergeWithShared = (results: QuestionResult[], submitted: QuestionResult, shared: SavedRound | null): QuestionResult[] =>
  [...results, submitted].map((result, i) =>
    shared ? (i < shared.results.length ? shared.results[i] : i === shared.index && shared.submitted ? shared.submitted : result) : result,
  );

export type SnapshotInput = {
  round: Pick<RoundState, 'questions' | 'index' | 'results' | 'isRetry' | 'submitted' | 'hintUsed'>;
  mode: AppMode;
  scope: GeoScope;
  dailyDay: string;
  setupKey: string;
  meta: RoundMeta;
  /** The Daily, for a joined tester (not a practice pass): its answers and clock go with the snapshot. */
  betaDaily: boolean;
  /** Now (ms) and today's UTC day. */
  now: number;
  today: string;
};

/** The round on screen as saved after every change, and the meta with its shown time and start day set. */
export const roundSnapshot = ({ round, mode, scope, dailyDay, setupKey, meta, betaDaily, now, today }: SnapshotInput): { snapshot: SavedRound; meta: RoundMeta } => {
  const isDaily = mode === 'daily';
  // Beta: when this question appeared (a resumed one keeps its time).
  const shownAt = meta.shownAt && meta.shownAt.index === round.index ? meta.shownAt : { index: round.index, at: now };
  // First write wins in the shared copy, so this records the day the attempt began. Other rounds keep
  // the day they began too, so a Review started before midnight counts for that day (Gate 2, R2-1).
  const startedDay = isDaily ? today : (meta.startDay ?? today);
  const startDay = isDaily ? meta.startDay : startedDay;
  const snapshot: SavedRound = {
    scope,
    mode,
    day: isDaily ? dailyDay : undefined,
    setup: mode === 'pinpoint' ? setupKey : undefined,
    startedDay,
    questions: round.questions.map((q) => ({ dimension: q.dimension, unitId: q.unit.id, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs })),
    index: round.index,
    results: round.results,
    isRetry: round.isRetry,
    submitted: round.submitted,
    hintUsed: round.hintUsed,
    runId: isDaily ? undefined : meta.runId ?? undefined,
    ...(betaDaily ? { answers: [...meta.dailyAnswers], shownAt: shownAt.at, ...(round.index === 0 ? { clockFrom: shownAt.at } : {}) } : {}),
  };
  return { snapshot, meta: { ...meta, shownAt, startDay } };
};

/** Classic, Pinpoint, Review: the snapshot merged forward into the run's shared copy, versioned (R12-3). */
export const publishedRun = (stored: SavedRound | null, snapshot: SavedRound & { runId: string }): SavedRound & { runId: string; v: number } => {
  const merged = mergeForward(stored, snapshot);
  return { ...merged, runId: snapshot.runId, v: merged.index * 2 + (merged.submitted ? 1 : 0) };
};

export type Screen = { scope: GeoScope; mode: AppMode; dailyDay: string; setupKey: string };

/** The saved round belongs to this screen: same scope, same mode, and for a Daily the same day (Pinpoint: setup). */
export const savedRoundHere = (saved: SavedRound | null, { scope, mode, dailyDay, setupKey }: Screen): SavedRound | null =>
  saved &&
  saved.scope === scope &&
  (saved.mode ?? 'classic') === mode &&
  (mode !== 'daily' || saved.day === dailyDay) &&
  (mode !== 'pinpoint' || saved.setup === setupKey)
    ? saved
    : null;

/** What the screen offers to resume when it opens: a finished Daily offers nothing (one attempt). */
export const initialSavedRound = (
  isDaily: boolean,
  read: { dailyFinished: boolean; dailyProgress: SavedRound | null; tabRound: SavedRound | null },
): SavedRound | null => (isDaily ? (read.dailyFinished ? null : read.dailyProgress) : read.tabRound);

export type DailyStart =
  /** Finished (here or in another tab): it only ever shows its result. */
  | { kind: 'shown' }
  /** Started (here or in another tab): it only resumes. */
  | { kind: 'resume'; round: SavedRound }
  /** Opened as today's Daily, but the UTC day has moved on: go to the new one (Gate 1, N14). */
  | { kind: 'rollover'; day: string }
  /**
   * Progress was saved by a newer version of EarthQuiz (COR-1), so this page can't see or save the Daily's
   * attempt: reload rather than offer it again (U3, 14 Dec 2026).
   */
  | { kind: 'reload' }
  | { kind: 'new' };

/** The Daily's Play: one attempt. */
export const planDailyStart = (input: {
  finished: boolean;
  started: SavedRound | null;
  day: string;
  mountedDay: string;
  today: string;
  /** `hasNewerStore()`: progress saved by a newer version. */
  newerStore?: boolean;
}): DailyStart => {
  if (input.finished) return { kind: 'shown' };
  if (input.newerStore) return { kind: 'reload' };
  if (input.started) return { kind: 'resume', round: input.started };
  if (input.day === input.mountedDay && input.today !== input.day) return { kind: 'rollover', day: input.today };
  return { kind: 'new' };
};

/** The run id whose shared copy a resume must check: Classic, Pinpoint and Review rounds that aren't practice. */
export const sharedRunIdOf = (round: SavedRound): string | null => (round.runId && round.mode !== 'daily' && !round.isRetry ? round.runId : null);

export type ResumeInput = {
  round: SavedRound;
  /** For `sharedRunIdOf(round)`: the run's shared copy, and whether it left storage. */
  sharedRun: SavedRound | null;
  runGone: boolean;
  units: GeoUnitRecord[];
  meta: RoundMeta;
  newId: () => string;
};

export type ResumePlan =
  /** Scored in another tab, or pushed out of storage: it can't be resumed here (Gate 2, R12-3). */
  | { kind: 'runEnded'; runId: string }
  /** A question's place isn't in the data loaded now: nothing is resumed (the meta was already set). */
  | { kind: 'unplayable'; meta: RoundMeta }
  /** Come back exactly as it was: an answered question stays answered, a used hint stays used. */
  | { kind: 'resume'; meta: RoundMeta; action: RoundAction; submitted: boolean };

/** Said when a saved round names a place that isn't in the data loaded now (U2, 14 Dec 2026). */
export const PLACES_CHANGED_ROUND = 'Your round couldn’t carry on: a place in it has changed in an update. Start a new one.';
export const PLACES_CHANGED_DAILY = 'Today’s Daily has started again: a place in it changed in an update, so your earlier answers couldn’t carry on.';

/**
 * What an unplayable saved round becomes (U2, WM 14 Dec 2026): the Daily's attempt starts again from the first
 * question (the server still takes one post a day); any other round, a practice pass included, is dropped.
 */
export const afterUnplayable = (round: SavedRound): { kind: 'restartDaily'; notice: string } | { kind: 'dropped'; notice: string } =>
  round.mode === 'daily' && !round.isRetry
    ? { kind: 'restartDaily', notice: PLACES_CHANGED_DAILY }
    : { kind: 'dropped', notice: PLACES_CHANGED_ROUND };

export const planResume = ({ round: saved, sharedRun, runGone, units, meta, newId }: ResumeInput): ResumePlan => {
  let round = saved;
  const sharedId = sharedRunIdOf(round);
  if (sharedId) {
    if (runGone || sharedRun?.finished) return { kind: 'runEnded', runId: sharedId };
    if (sharedRun) round = { ...mergeForward(sharedRun, round), runId: sharedId };
  }
  const next: RoundMeta = {
    ...meta,
    startDay: round.startedDay ?? null,
    dailyAnswers: [...(round.answers ?? [])],
    shownAt: round.shownAt ? { index: round.index, at: round.shownAt } : null,
  };
  const runId = round.runId ?? (round.mode === 'daily' || round.isRetry ? null : newId());
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const questions = round.questions
    .map((q): RoundQuestion | null => {
      const unit = byId.get(q.unitId);
      return unit ? { dimension: q.dimension, unit, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs } : null;
    })
    .filter((q): q is RoundQuestion => q !== null);
  if (questions.length !== round.questions.length) return { kind: 'unplayable', meta: next };
  return {
    kind: 'resume',
    meta: { ...next, runId },
    action: {
      type: 'resume',
      questions,
      retry: round.isRetry,
      index: round.index,
      results: round.results,
      hintUsed: Boolean(round.hintUsed || round.submitted?.hintUsed),
      submitted: round.submitted ?? null,
    },
    submitted: Boolean(round.submitted),
  };
};
