// A question left unanswered is replaced on return (src/engine/redeal.ts), and what that does to a saved round and
// to two tabs on it (src/app/roundSync.ts, src/store/round.ts). Run by scripts/run-tests.ts.
import { initialRoundState, roundReducer, RoundState } from '../../src/app/roundReducer.ts';
import { planAdoption, planResume, emptyMeta, replaceUnanswered, ResumeAction, roundSnapshot, SharedView } from '../../src/app/roundSync.ts';
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations.ts';
import { buildCharacterRound } from '../../src/engine/characters.ts';
import { pinpointPool } from '../../src/engine/pinpoint.ts';
import { buildRoundQuestions, capitalIsInName, RoundQuestion } from '../../src/engine/picker.ts';
import { skippedResult } from '../../src/engine/questions.ts';
import { guessCount, missCount, Redeal, redeal, replaceCharacter, replaceOutline } from '../../src/engine/redeal.ts';
import { borderGraph, heldBackOutlines } from '../../src/engine/silhouette.ts';
import { StoredCard } from '../../src/engine/srs.ts';
import { mergeForward, SavedRound } from '../../src/store/round.ts';
import { GeoUnitRecord, QuestionResult, QuizDimension } from '../../src/types.ts';
import { assert, assertEqual, factsFile, realChina, realWorld, TestCase } from './harness.ts';

const same = (actual: unknown, expected: unknown, message: string): void =>
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
const swapped = (dealt: Redeal): RoundQuestion[] => {
  assert(dealt.kind === 'swapped', `a question is swapped in (${dealt.kind})`);
  return dealt.questions;
};
const ids = (questions: RoundQuestion[]): string[] => questions.map((q) => q.unit.id);

const DIMENSIONS: QuizDimension[] = ['capital', 'population', 'area', 'location', 'outline'];
const world = realWorld.units;
const china = realChina.units;
const classic = buildRoundQuestions('world', world, DIMENSIONS, 7, new Set(), {});

/** A card due `ago` days before NOW. */
const NOW = new Date('2026-12-21T12:00:00Z');
const card = (ago: number): StoredCard => ({ due: new Date(NOW.getTime() - ago * 86_400_000).toISOString(), stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 0, learning_steps: 0, state: 2 });
const cardsFor = (entries: Array<[string, QuizDimension, number]>): Record<string, StoredCard> =>
  Object.fromEntries(entries.map(([unitId, dimension, ago]) => [`world:${unitId}:${dimension}`, card(ago)]));
const unit = (units: GeoUnitRecord[], id: string): GeoUnitRecord => units.find((u) => u.id === id)!;

const result = (finalScore: number): QuestionResult => ({
  dimension: 'capital', rawScore: finalScore, finalScore, hintUsed: false, isCorrect: finalScore > 0, guessLabel: 'guess', answerLabel: 'answer', feedback: 'ok',
});
const asSaved = (questions: RoundQuestion[]): SavedRound['questions'] =>
  questions.map((q) => ({ dimension: q.dimension, unitId: q.unit.id, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs }));
const round = (over: Partial<SavedRound> = {}): SavedRound => ({ scope: 'world', mode: 'classic', questions: asSaved(classic), index: 1, results: [result(5000)], isRetry: false, runId: 'run', ...over });
const deal = (action: ResumeAction): Redeal =>
  redeal({ mode: 'classic', scope: 'world', units: world, questions: action.questions, index: action.index, dropped: action.dropped ?? [], seed: 11 });
const skipped = (q: RoundQuestion, hint: boolean): QuestionResult => skippedResult(q.dimension, q.unit, hint);
const resumed = (saved: SavedRound, sharedRun: SavedRound | null = null): ResumeAction => {
  const plan = planResume({ round: saved, sharedRun, runGone: false, units: world, meta: emptyMeta, newId: () => 'new' });
  assert(plan.kind === 'resume', 'resumes');
  return plan.action;
};
/** The reducer state of a saved round as it comes back. */
const state = (saved: SavedRound): RoundState => roundReducer(initialRoundState, resumed(saved));
const view = (shared: SavedRound | null): SharedView => ({ finishedDaily: null, shared, runGone: false });

export const redealTests: TestCase[] = [
  {
    name: 'New question on return, Classic: the same type about another place; answered ones stay; a dropped place doesn’t come back',
    run: () => {
      let questions = classic;
      const dropped: string[] = [];
      for (let seed = 1; seed <= 200; seed += 1) {
        const index = seed % questions.length;
        const next = swapped(redeal({ mode: 'classic', scope: 'world', units: world, questions, index, dropped, seed }));
        assertEqual(next[index].dimension, questions[index].dimension, 'same type');
        assert(!ids(questions).includes(next[index].unit.id) && !dropped.includes(next[index].unit.id), 'a new place');
        same(ids(next).filter((_, i) => i !== index), ids(questions).filter((_, i) => i !== index), 'the others stay');
        if (next[index].dimension === 'capital') assert(!capitalIsInName(next[index].unit), 'no capital that names itself');
        dropped.push(questions[index].unit.id);
        // Once nearly every place has been dropped, earlier ones may return rather than stop.
        if (dropped.length > 150) dropped.shift();
        questions = next;
      }
      // China's Chinese-name question keeps four names, the answer among them.
      const names = buildRoundQuestions('china', china, ['chineseName', 'area'], 3, new Set(), {});
      const at = names.findIndex((q) => q.dimension === 'chineseName');
      const next = swapped(redeal({ mode: 'classic', scope: 'china', units: china, questions: names, index: at, dropped: [], seed: 4 }))[at];
      assertEqual(next.choiceOptionIds?.length, 4, 'four names');
      assert(next.choiceOptionIds!.includes(next.unit.id), 'the answer among them');
    },
  },
  {
    name: 'New question on return, Pinpoint: the round keeps to its setup and China’s Chinese asking; a region with nothing to spare skips',
    run: () => {
      const questions = buildRoundQuestions('world', pinpointPool('world', world, 'easy', 'africa'), ['location', 'location', 'location'], 5, new Set(), {});
      const next = swapped(redeal({ mode: 'pinpoint', tier: 'easy', region: 'africa', scope: 'world', units: world, questions, index: 0, dropped: [], seed: 9 }))[0];
      assert(pinpointPool('world', world, 'easy', 'africa').some((u) => u.id === next.unit.id), 'in the level and region');
      const hard = buildRoundQuestions('china', china, ['location'], 5, new Set(), {});
      const asked = swapped(redeal({ mode: 'pinpoint', tier: 'medium', region: 'all', scope: 'china', units: china, questions: hard, index: 0, dropped: [], seed: 2 }))[0];
      assertEqual(asked.askedAs, asked.unit.nameLocal, 'asked in Chinese, by the new place’s name');
      // China's Northeast has three places and its round asks all three.
      const small = buildRoundQuestions('china', pinpointPool('china', china, 'easy', 'northeast'), ['location', 'location', 'location'], 5, new Set(), {});
      same(redeal({ mode: 'pinpoint', tier: 'easy', region: 'northeast', scope: 'china', units: china, questions: small, index: 0, dropped: [], seed: 2 }), { kind: 'none' }, 'nothing else to ask');
      // Five of Central's six in a round: one spare, then none, as a dropped place doesn't come back.
      const central = pinpointPool('china', china, 'easy', 'central');
      const five = central.slice(0, 5).map((u): RoundQuestion => ({ dimension: 'location', unit: u }));
      const once = swapped(redeal({ mode: 'pinpoint', tier: 'easy', region: 'central', scope: 'china', units: china, questions: five, index: 0, dropped: [], seed: 1 }));
      same(once[0].unit.id, central[5].id, 'the spare');
      same(redeal({ mode: 'pinpoint', tier: 'easy', region: 'central', scope: 'china', units: china, questions: once, index: 0, dropped: [five[0].unit.id], seed: 2 }), { kind: 'none' }, 'then none');
    },
  },
  {
    name: 'New question on return, Review: another due card, most overdue first; without one it leaves the round, or counts as skipped if last',
    run: () => {
      const questions: RoundQuestion[] = [
        { dimension: 'capital', unit: unit(world, 'FRA') },
        { dimension: 'area', unit: unit(world, 'BRA') },
      ];
      const cards = cardsFor([['FRA', 'capital', 5], ['BRA', 'area', 4], ['KEN', 'population', 1], ['PER', 'capital', 3], ['FRA', 'area', 9]]);
      const base = { mode: 'review' as const, scope: 'world' as const, units: world, cards, now: NOW, seed: 1 };
      const next = swapped(redeal({ ...base, questions, index: 0, dropped: [] }));
      same([next[0].unit.id, next[0].dimension], ['PER', 'capital'], 'the most overdue card not in the round (a place in it isn’t asked twice)');
      const after = swapped(redeal({ ...base, questions: next, index: 0, dropped: ['FRA'] }));
      same([after[0].unit.id, after[0].dimension], ['KEN', 'population'], 'a dropped place doesn’t come back');
      same(redeal({ ...base, questions: after, index: 0, dropped: ['FRA', 'PER'] }), { kind: 'removed', questions: after.slice(1) }, 'none left: it leaves the round');
      same(redeal({ ...base, questions: after, index: 1, dropped: ['FRA', 'PER'] }), { kind: 'none' }, 'the last one is skipped');
    },
  },
  {
    name: 'New question on return, Silhouette and Characters: the guesses and tries used stay used, however often',
    run: () => {
      const items = buildRoundQuestions('world', world, ['outline', 'outline'], 5, new Set(), {}).map((q) => ({ unitId: q.unit.id, guesses: [] as string[], done: false }));
      items[1].guesses = ['JPN', 'BRA'];
      const first = replaceOutline('world', world, items, 1, [], 3);
      assertEqual(guessCount(first.items[1]), 2, 'two guesses used');
      same(first.items[1].guesses, [], 'none shown against the new outline');
      assert(!items.some((it) => it.unitId === first.items[1].unitId), 'a new place');
      same(first.items[0], items[0], 'the others stay');
      same(first.dropped, [items[1].unitId], 'the old one is dropped');
      first.items[1].guesses.push('KEN');
      const second = replaceOutline('world', world, first.items, 1, first.dropped, 4);
      assertEqual(guessCount(second.items[1]), 3, 'and they add up');
      assert(![...first.dropped, first.items[1].unitId].includes(second.items[1].unitId), 'nor any dropped before');

      // Fair rounds (World only, 21 Dec 2026): the new outline borders none of the others, and isn't one held back.
      const graph = borderGraph(world, factsFile('world'));
      const fair = { borders: graph, heldBack: heldBackOutlines('world', []) };
      const round = ['DEU', 'BRA', 'CHN', 'ZAF', 'EGY'].map((unitId) => ({ unitId, guesses: [] as string[], done: false }));
      let now = { items: round, dropped: [] as string[] };
      for (let seed = 1; seed <= 400; seed += 1) {
        const index = seed % 5;
        const next = replaceOutline('world', world, now.items, index, now.dropped.slice(-20), seed, undefined, fair);
        const id = next.items[index].unitId;
        const others = next.items.filter((_, i) => i !== index).map((it) => it.unitId);
        assert(!others.includes(id), `${seed}: not one already in the round`);
        assert(!others.some((other) => graph.get(other)!.has(id)), `${seed}: ${id} borders one of ${others.join()}`);
        assert(!fair.heldBack.has(id), `${seed}: ${id} is a dot outline`);
        same(replaceOutline('world', world, now.items, index, now.dropped.slice(-20), seed, undefined, fair), next, 'the same seed, the same outline');
        now = { items: next.items.map((it) => ({ ...it, guesses: [] })), dropped: next.dropped };
      }
      // Without the rules it is drawn as before (the other games' and the old call).
      assertEqual(replaceOutline('world', world, items, 1, [], 3, undefined, undefined).items[1].unitId, first.items[1].unitId, 'no rules: unchanged');
      // The rules give way rather than leave nothing: only neighbours are left to draw from.
      const few = world.filter((u) => ['FRA', 'DEU', 'BEL'].includes(u.id));
      const tight = replaceOutline('world', few, [{ unitId: 'FRA', guesses: [], done: false }, { unitId: 'DEU', guesses: [], done: false }], 1, [], 9, undefined, fair);
      assertEqual(tight.items[1].unitId, 'BEL', 'a neighbour, when nothing else is left');

      for (const level of ['easy', 'advanced'] as const) {
        const asked = buildCharacterRound(china, 5, level).map((q) => ({ ...q, misses: [] as Array<string | null>, found: false }));
        asked[0].misses = [null];
        const next = replaceCharacter(china, level, asked, 0, [], 8);
        assertEqual(missCount(next.items[0]), 1, `${level}: the miss stays used`);
        assert(!asked.some((it) => it.unitId === next.items[0].unitId), `${level}: a new place`);
        if (level === 'easy') assertEqual(next.items[0].char, undefined, 'easy asks by the full name');
        else assert(CHINA_ABBREVIATIONS[next.items[0].unitId]!.names.some((n) => n.char === next.items[0].char), 'a short name of the new place');
      }
    },
  },
  {
    name: 'New question on return, a saved round: the unanswered question is replaced and unhinted; answered and practice ones are left',
    run: () => {
      const back = replaceUnanswered(resumed(round({ hintUsed: true })), deal, skipped)!;
      assert(back.action.questions[1].unit.id !== classic[1].unit.id, 'another place');
      same(back.action.dropped, [classic[1].unit.id], 'noted as dropped');
      assertEqual(back.action.hintUsed, false, 'no hint taken on the new one');
      same(back.action.results, [result(5000)], 'the answered one keeps its score');
      same(back.away, { unitId: back.action.questions[1].unit.id, skipped: false }, 'and says which');
      assertEqual(replaceUnanswered(resumed(round({ submitted: result(10) })), deal, skipped), null, 'answered: left as it was');
      assertEqual(replaceUnanswered(resumed(round({ isRetry: true, runId: undefined })), deal, skipped), null, 'practice: left as it was');
      const none = replaceUnanswered(resumed(round()), () => ({ kind: 'none' }), skipped)!;
      same([none.action.submitted?.finalScore, none.action.submitted?.feedback.startsWith('Skipped.'), none.away.skipped], [0, true, true], 'nothing else: skipped');
      // Saved again, the dropped places go with the round, and through another return.
      const next = roundReducer(initialRoundState, back.action);
      const snapshot = roundSnapshot({ round: next, mode: 'classic', scope: 'world', dailyDay: '', setupKey: '', meta: emptyMeta, betaDaily: false, ready: true, now: 1, today: '2026-12-21' }).snapshot;
      same(snapshot.dropped, [classic[1].unit.id], 'kept in the saved round');
      same(resumed(snapshot).dropped, [classic[1].unit.id], 'and read back');
      assert(!('dropped' in roundSnapshot({ round: state(round()), mode: 'classic', scope: 'world', dailyDay: '', setupKey: '', meta: emptyMeta, betaDaily: false, ready: true, now: 1, today: '2026-12-21' }).snapshot), 'a round with none is saved as before');
    },
  },
  {
    name: 'New question on return, two tabs: the replaced question wins in the shared record, the other tab takes it, and an answer is never undone',
    run: () => {
      const old = round({ hintUsed: true });
      const back = replaceUnanswered(resumed(old), deal, skipped)!;
      const dealt = round({ questions: asSaved(back.action.questions), dropped: back.action.dropped });
      const merged = mergeForward(old, dealt);
      same([merged.questions[1].unitId, merged.hintUsed, merged.dropped], [dealt.questions[1].unitId, undefined, dealt.dropped], 'the new deal is the round now');
      // A stale tab saving its old question doesn't bring it back, even with an answer to it.
      same(mergeForward(merged, old).questions[1].unitId, dealt.questions[1].unitId, 'the old question stays gone');
      same(mergeForward(merged, round({ submitted: result(5000) })).submitted, undefined, 'and can’t be answered');
      // An answer already in the shared record stands: nothing is dealt over it.
      const answered = round({ submitted: result(10) });
      same([mergeForward(answered, dealt).submitted, mergeForward(answered, dealt).questions[1].unitId], [result(10), classic[1].unit.id], 'answered first: it stands');
      // The other tab, about to answer the old question, is shown the new one instead.
      const here = state(old);
      const plan = planAdoption({ units: world, isDaily: false, round: here, runId: 'run', hasDailyRecord: false, view: view(dealt) });
      assert(plan.kind === 'adopt', 'adopts');
      const now = plan.actions.reduce(roundReducer, here);
      same([now.questions[1].unit.id, now.submitted, now.dropped], [dealt.questions[1].unitId, null, dealt.dropped], 'the new question, unanswered');
      // A copy older than this tab is left alone, and the Daily never changes its questions.
      assertEqual(planAdoption({ units: world, isDaily: false, round: now, runId: 'run', hasDailyRecord: false, view: view(old) }).kind, 'none', 'older: ignored');
      const daily = planAdoption({ units: world, isDaily: true, round: here, runId: null, hasDailyRecord: false, view: view(dealt) });
      assert(daily.kind === 'none' && !daily.actions.some((a) => a.type === 'resume'), 'not the Daily');
    },
  },
];
