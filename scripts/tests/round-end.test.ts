// MNT-1 (14 Dec 2026): the end of a round on the App screen (src/app/roundEnd.ts), pinned as it behaved inside
// App.tsx before it was moved: who scores, what the summary shows, and what the screen keeps. Run by
// scripts/run-tests.ts.
import { sampleWorldRegistry } from '../../src/data/sample-world-registry.ts';
import type { RoundQuestion } from '../../src/engine/picker.ts';
import { mulberry32 } from '../../src/lib/random.ts';
import { afterScoring, planFinish, practiceMisses, summaryFromDailyRecord } from '../../src/app/roundEnd.ts';
import { planDailyStart } from '../../src/app/roundSync.ts';
import { scoreRound, ScoredRound } from '../../src/app/scoreRound.ts';
import { BETA_TERMS_VERSION } from '../../src/api/contract.ts';
import { canPost } from '../../src/beta/daily.ts';
import { awardPracticeXp, DailyRecord, hasNewerStore, loadDaily, resumeSavingForTests, saveBeta, STORE_KEY, STORE_VERSION } from '../../src/store/progress.ts';
import type { QuestionResult } from '../../src/types.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);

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
  { dimension: 'capital', unit: units[1], choiceOptionIds: ['a', 'b', 'c', 'd'] },
  { dimension: 'location', unit: units[2] },
];
const result = (finalScore: number): QuestionResult => ({
  dimension: 'capital', rawScore: finalScore, finalScore, hintUsed: false, isCorrect: finalScore > 0, guessLabel: 'guess', answerLabel: 'answer', feedback: 'ok',
});
const DAY = '2026-12-14';
const record = (over: Partial<DailyRecord> = {}): DailyRecord => ({
  scope: 'world', day: DAY, number: 1, dimensions: questions.map((q) => q.dimension), unitIds: questions.map((q) => q.unit.id),
  scores: [5000, 5000, 5000], max: 15000, completedAt: `${DAY}T10:00:00.000Z`, results: [result(5000), result(5000), result(5000)], ...over,
});
const mine = [result(1000), result(2000), result(3000)];
const base = {
  scope: 'world' as const, isDaily: true, isRetry: false, questions, results: mine, finishedElsewhere: null,
  progress: { roundsPlayed: 3, bestRoundScore: 1500 }, runId: 'run-a', startDay: '2026-12-13',
};

export const roundEndTests = [
  {
    name: 'MNT-1: the end of a round: scored here (the Daily without a run id), a practice pass never, summary and "new best"',
    run: () => {
      const daily = planFinish(base);
      same(daily.outcome, { kind: 'score', runId: null, startDay: '2026-12-13' }, 'Daily: scored here, no run');
      same(daily.finish, { type: 'finish', results: mine, summary: { scope: 'world', questions, results: mine, averageScore: 2000, isRetry: false, isNewBest: true } }, 'summary');
      same(planFinish({ ...base, isDaily: false }).outcome, { kind: 'score', runId: 'run-a', startDay: '2026-12-13' }, 'Classic: its run is marked scored');
      const practice = planFinish({ ...base, isRetry: true, finishedElsewhere: record() });
      same([practice.outcome, practice.finish.summary.isNewBest, practice.finish.summary.isRetry, practice.finish.results], [{ kind: 'practice' }, false, true, mine], 'practice: not recorded, not a best, even with a record elsewhere');
      same(planFinish({ ...base, progress: { roundsPlayed: 0, bestRoundScore: 0 } }).finish.summary.isNewBest, false, 'a first round is never a "new best"');
      same(planFinish({ ...base, progress: { roundsPlayed: 3, bestRoundScore: 2000 } }).finish.summary.isNewBest, false, 'equal is not a new best');
    },
  },
  {
    name: 'MNT-1 D5/U1: a Daily finished first in another tab: its results show and nothing is scored; the average and "new best" are this tab\'s',
    run: () => {
      const plan = planFinish({ ...base, finishedElsewhere: record() });
      same(plan.outcome, { kind: 'elsewhere', record: record() }, 'that record stands');
      same(plan.finish.results, record().results, 'its results are shown');
      same([plan.finish.summary.averageScore, plan.finish.summary.isNewBest], [2000, true], 'U1: average and new best from this tab\'s results');
      same(planFinish({ ...base, finishedElsewhere: record({ results: undefined }) }).finish.results, mine, 'an old record without details: this tab\'s');
      same(planFinish({ ...base, isDaily: false, finishedElsewhere: record() }).outcome.kind, 'score', 'only the Daily can be finished elsewhere this way');
    },
  },
  {
    name: 'MNT-1: after scoring, the screen keeps the progress, XP, stamps, best and record, and the places to avoid next round',
    run: () => {
      const scored = { progress: {}, xp: { gained: 1 }, stamps: ['FRA'], streak: 2, pinBest: { best: 9, isNew: true }, dailyRecord: null } as unknown as ScoredRound;
      const after = afterScoring(scored, questions);
      same([after.lastUnitIds, after.playStamp, after.streak, after.pinBest], [questions.map((q) => q.unit.id), true, 2, { best: 9, isNew: true }], 'kept');
      check(!afterScoring({ ...scored, stamps: [] }, questions).playStamp, 'no stamp, no sound');
    },
  },
  {
    name: 'MNT-1 D1/U2: a finished Daily opens on its summary rebuilt from the record; none without details; with a place missing from the data, the score without the questions',
    run: () => {
      const action = summaryFromDailyRecord(record(), units, 'world');
      same(action?.questions.map((q) => [q.dimension, q.unit.id]), questions.map((q) => [q.dimension, q.unit.id]), 'questions by id, without their options');
      same(action?.summary, { scope: 'world', questions: action?.questions, results: record().results, averageScore: 5000, isRetry: false, isNewBest: false }, 'summary');
      same(summaryFromDailyRecord(record({ results: undefined }), units, 'world'), null, 'played on an old version: no summary');
      const renamed = summaryFromDailyRecord(record({ unitIds: ['NOT-A-PLACE', ...record().unitIds.slice(1)] }), units, 'world');
      same(renamed, {
        type: 'showSummary', questions: [], results: record().results,
        summary: { scope: 'world', questions: [], results: record().results, averageScore: 5000, isRetry: false, isNewBest: false, placesChanged: true },
      }, 'U2: a renamed place: the score, no questions, and placesChanged for the note');
      check(practiceMisses({ ...renamed!.summary, results: [result(0)] }, mulberry32(1)).length === 0, 'nothing to practise without its questions');
    },
  },
  {
    name: 'MNT-1: practise my misses: only answers under a strong score, reshuffled with their options; none when all were strong',
    run: () => {
      const summary = { scope: 'world' as const, questions, results: [result(5000), result(100), result(0)], averageScore: 0, isRetry: false, isNewBest: false };
      const misses = practiceMisses(summary, mulberry32(7));
      same(misses.map((q) => q.unit.id).sort(), [units[1].id, units[2].id].sort(), 'the two misses');
      same(misses.find((q) => q.choiceOptionIds)?.choiceOptionIds?.slice().sort(), ['a', 'b', 'c', 'd'], 'same options');
      same(practiceMisses(summary, mulberry32(7)), misses, 'same seed, same pass');
      same(practiceMisses({ ...summary, results: [result(5000), result(5000), result(5000)] }, mulberry32(7)), [], 'nothing to practise');
      same(practiceMisses({ ...summary, results: [result(5000)] }, mulberry32(7)).length, 2, 'a missing result counts as a miss');
    },
  },
];

// Last of all (run-tests.ts adds it after COR-1's tests): a newer-version store sets a flag that lasts for the page
// (hasNewerStore), and COR-1's test needs to be the first to set it.
export const roundEndNewerStoreTests = [
  {
    name: 'U3: a tab whose store was saved by a newer version reloads instead of offering the Daily again, and never offers Post my score; nothing it scores is saved',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      // A tester who played the Daily in this tab before the newer version wrote the store.
      const today = new Date().toISOString().slice(0, 10);
      const played = record({ day: today, answers: questions.map((q) => ({ dimension: q.dimension, input: { text: 'x' }, hintUsed: false, seconds: 5 })) });
      saveBeta({ key: 'A'.repeat(43), playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: `${today}T00:00:00Z` });
      // The newer-version flag lasts for the page, and COR-1's test has set it first in a full run.
      if (!hasNewerStore()) check(canPost(played), 'postable before the newer version wrote');
      const newer = JSON.stringify({ version: STORE_VERSION + 1, scopes: {}, dailies: { [`world:${DAY}`]: record() } });
      localStorage.setItem(STORE_KEY, newer);
      check(loadDaily('world', DAY) === null, 'the newer record\'s Daily isn\'t seen');
      same(planDailyStart({ finished: false, started: null, day: DAY, mountedDay: DAY, today: DAY, newerStore: true }), { kind: 'reload' }, 'reload, not a new attempt');
      same(planDailyStart({ finished: true, started: null, day: DAY, mountedDay: DAY, today: DAY, newerStore: true }), { kind: 'shown' }, 'a result already on screen still shows');
      check(!canPost(played), 'no Post my score');
      const scored = scoreRound({ scope: 'world', mode: 'daily', dailyDay: DAY, dailyNo: 1, pinTier: 'easy', pinRegion: 'all', bestKey: '' }, questions, mine, null, DAY);
      check(!canPost(scored.dailyRecord), 'a round finished in this tab can\'t be posted either');
      same(localStorage.getItem(STORE_KEY), newer, 'nothing written');
      resumeSavingForTests();
    },
  },
];
