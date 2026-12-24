// Rounds shared across tabs (src/store/round.ts mergeForward, src/store/sharedRun.ts).
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { loadDailyProgress, saveDailyProgress } from '../../src/store/progress.ts';
import { mergeForward, SavedRound } from '../../src/store/round.ts';
import { advanceRun, latestRun, newRunId, publishRun, readSharedRun, runGone } from '../../src/store/sharedRun.ts';
import { TestCase, assertEqual, assert, memoryStorage } from './harness.ts';

export const sharedRunTests: TestCase[] = [
  {
    name: 'Gate 1 F2: the shared Daily attempt only moves forward (no rewind, first answer stands, a revealed answer stays revealed)',
    run: () => {
      const q = [0, 1, 2, 3, 4].map((i) => ({ dimension: 'capital' as const, unitId: `U${i}` }));
      const res = (score: number) => ({ dimension: 'capital' as const, rawScore: score, finalScore: score, hintUsed: false, isCorrect: score > 0, guessLabel: 'g', answerLabel: 'a', feedback: '' });
      const a: SavedRound = { scope: 'world', mode: 'daily', day: '2026-12-02', startedDay: '2026-12-02', questions: q, index: 4, results: [res(0), res(0), res(0), res(0)], isRetry: false, submitted: res(0) };
      const b: SavedRound = { scope: 'world', mode: 'daily', day: '2026-12-02', startedDay: '2026-12-03', questions: q, index: 0, results: [], isRetry: false, submitted: res(5000) };
      const merged = mergeForward(a, b);
      assertEqual(merged.index, 4, 'never rewinds');
      assertEqual(merged.results.length, 4, 'keeps answers');
      assertEqual(merged.results[0].finalScore, 0, 'first answer stands');
      assert(merged.submitted !== null && merged.submitted!.finalScore === 0, 'revealed answer stays');
      assertEqual(merged.startedDay, '2026-12-02', 'start day is the first one written');
      const same = mergeForward({ ...a, submitted: res(0) }, { ...a, submitted: null });
      assert(same.submitted !== null, 'a submitted answer is never cleared');
      // N6: a hint seen in one tab costs even if the other tab scored without it.
      const hinted = mergeForward({ ...a, index: 0, results: [], submitted: null, hintUsed: true }, { ...a, index: 0, results: [], submitted: res(5000), hintUsed: false });
      assertEqual(hinted.submitted!.finalScore, 4000, 'shared hint costs 2 marks');
      assert(hinted.submitted!.hintUsed && hinted.hintUsed, 'hint recorded');
      // C-13: the answer as posted carries the hint too, so the server scores it the same.
      const given = { dimension: 'capital' as const, input: { text: 'Paris' }, hintUsed: false, seconds: 4 };
      const posted = mergeForward({ ...a, index: 0, results: [], submitted: null, hintUsed: true }, { ...a, index: 0, results: [], submitted: res(5000), hintUsed: false, answers: [given] });
      assertEqual(posted.answers?.[0]?.hintUsed, true, 'posted answer has the hint');
      memoryStorage();
      saveDailyProgress('world', '2026-12-02', a);
      saveDailyProgress('world', '2026-12-02', b); // a lagging tab writes its stale copy
      assertEqual(loadDailyProgress('world', '2026-12-02')!.index, 4, 'stored attempt not rewound');
    },
  },
  {
    name: 'Gate 2 R9-2: a run shared across tabs: the newest version wins, older copies adopt it',
    run: () => {
      memoryStorage();
      type S = { runId: string; v: number; done: boolean; gone?: boolean };
      const first: S = { runId: newRunId(), v: 0, done: false };
      publishRun(first);
      const tab1 = advanceRun(first, { done: true }); // revealed in tab 1
      const tab2: S = { ...first }; // the duplicated tab's copy
      assertEqual(latestRun(tab2).done, true, 'tab 2 adopts the reveal');
      assertEqual(latestRun(tab1), tab1, 'tab 1 is current');
      // R10-2: pushed out of storage by other games, the run is over, not replayable from a stale copy.
      for (let i = 0; i < 40; i += 1) publishRun({ runId: newRunId(), v: 0, done: false });
      assertEqual(latestRun(tab2).gone, true, 'an evicted run is gone');
      const until = Date.now() + 3;
      while (Date.now() < until) {
        // a run started later than every evicted one
      }
      const recent: S = { runId: newRunId(), v: 0, done: false };
      assertEqual(latestRun(recent), recent, 'a newer, unpublished run is still playable');
    },
  },
  {
    name: 'Gate 2 R13-1: runs in progress outlive finished ones in shared storage',
    run: () => {
      memoryStorage();
      const open = { runId: newRunId(), v: 0, index: 1 };
      publishRun(open);
      for (let i = 0; i < 40; i += 1) publishRun({ runId: newRunId(), v: 0, finished: true });
      assert(!runGone(open.runId) && readSharedRun(open.runId) !== null, 'a round in progress survives 40 finished games');
      for (let i = 0; i < 61; i += 1) publishRun({ runId: newRunId(), v: 0 });
      assert(runGone(open.runId), 'only dropped once 60 other rounds are open');
    },
  },
];
