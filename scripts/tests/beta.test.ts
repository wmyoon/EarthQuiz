// The beta's pure parts: the device key, the records-of-play queue, the beta state in the v3
// store (old stores still load; Export/Import carries it), Daily answers, and the beta's routes.
import { api, ApiError, base64url, makeDeviceKey, SIGNED_OUT_MESSAGE } from '../../src/api/client.ts';
import {
  AnswerCount, ANSWERS_MAX, APP_OUTDATED_MESSAGE, bandOf, BETA_TERMS_VERSION, DAILY_DRAW, DAY_EDGES, DRAW_HEADER, ErrorEvent, MOVE_HEADER, PICKS_MAX, PlayEvent, RoundEvent, ScreenName, SCREENS, StartEvent, TIME_EDGES,
  VISIT_PROBLEMS_MAX, VISIT_SCREENS_MAX, VisitEvent,
} from '../../src/api/contract.ts';
import {
  BATCH_BYTES, CLOCK_CAP, CLOCK_KEY, CLOCK_TICK_MS, dailyRoundId, deviceClass, enqueue, errorText, errorWhere, flushEvents, medalsWon, nextBatch, noteMapUsed, noteRoundAway, noteRoundHidden, noteRoundShown,
  noteRoundStart, noteScreenAfterRound, QUEUE_CAP, readQueue, recordError, recordInRound, recordLeaving, recordNext, recordOpen, recordPress, recordRound, recordShare, ROUND_BYTES, screenOf, systemKind,
  tickRoundClock, WHERE_MAX, withoutSent,
} from '../../src/beta/records.ts';
import { answerCount, ANSWER_ROUNDS_CAP, ANSWERS_KEY, dropAnswers, holdAnswer, reviewCount, takeAnswers, tookBand } from '../../src/beta/answers.ts';
import { noteLoad, noteProblem } from '../../src/beta/noticed.ts';
import { forgetVisitForTests, languageOf, NEW_VISIT_MS, screenName, tickVisit, VISIT_KEY, visitHidden, visitScreen, visitShown, wayIn } from '../../src/beta/visitRecord.ts';
import { accountCheckDue } from '../../src/beta/accountCheck.ts';
import { acceptTerms, checkMembership, finishSwitch, importOnWelcome, importWithItsName, joinBeta, lessProgressNote, playHere, switchToFileAccount } from '../../src/beta/membership.ts';
import { isMoved } from '../../src/beta/moved.ts';
import { dayWords, importedWords, lastPlayed, movedWords } from '../../src/beta/movedWords.ts';
import { activeBeta, betaStatus, changesSince, wipeAppStorage } from '../../src/beta/state.ts';
import { forgetOutdated, isOutdated, isOutdatedRefusal } from '../../src/beta/outdated.ts';
import { alreadyPosted, dailyPostBody, NOTHING_GIVEN, postableDay, rawAnswer } from '../../src/beta/daily.ts';
import { biggestFirst, leagueTable, ordinal, placeLine, playedIn, rowsAround } from '../../src/beta/league.ts';
import { droppedDay, weekOf } from '../../src/engine/leagueWeek.ts';
import { normaliseCode, boardWords, LEAGUE_HELP, LEAGUE_SENDS, leagueInvite, postSummary, SENDING_TEXT, weekLeft, weekStart } from '../../src/beta/text.ts';
import { exportProgress, importProgress, loadBeta, loadStore, parseProgressFile, saveBeta, sanitizeBeta, saveSettings, STORE_KEY } from '../../src/store/progress.ts';
import { mergeForward, SavedRound } from '../../src/store/round.ts';
import { parseHash, routeHash } from '../../src/app/router.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);

const memory = (): Storage => {
  const data = new Map<string, string>();
  return {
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
const freshStorage = (): void => {
  (globalThis as unknown as { localStorage: Storage }).localStorage = memory();
};

const KEY = 'A'.repeat(43);
/** A tester who has joined on the text of now, with nothing else on the device and nothing yet in this tab. */
const joined = (): void => {
  freshStorage();
  (globalThis as unknown as { sessionStorage: Storage }).sessionStorage = memory();
  saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-10T00:00:00Z' });
  forgetVisitForTests();
};
/** What the app asks the server while `run` does its work, and how each is answered (by default, as if all were well). */
const asking = async (run: () => unknown, answer: (body: { events?: PlayEvent[] }) => Response = () => Response.json({ stored: 0 })) => {
  const real = globalThis.fetch;
  const asked: Array<{ path: string; body: Record<string, unknown>; key: string | null; keepalive: boolean }> = [];
  globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    asked.push({ path: `${init?.method} ${String(path)}`, body, key: new Headers(init?.headers).get('Authorization'), keepalive: init?.keepalive === true });
    return answer(body);
  }) as typeof fetch;
  try {
    await run();
    await new Promise((resolve) => setTimeout(resolve, 0)); // answers nobody waits for
  } finally {
    globalThis.fetch = real;
  }
  return asked;
};
const S = 1000;
const round = (n: number): RoundEvent => ({
  kind: 'round', at: `2026-12-08T10:00:${String(n).padStart(2, '0')}.000Z`, mode: 'classic', scope: 'world', score: n, max: 25000, questions: 5, seconds: 60, device: 'phone', appVersion: 'test',
});

export const betaTests = [
  {
    name: 'Beta: the device key is 32 random bytes as base64url (43 characters, no padding), different every time',
    run: () => {
      same(base64url(new Uint8Array([0xfb, 0xff])), '-_8', 'base64url uses - and _ and drops =');
      same(base64url(new Uint8Array([102, 111, 111, 98, 97, 114])), 'Zm9vYmFy', 'RFC 4648 test vector');
      const a = makeDeviceKey();
      const b = makeDeviceKey();
      check(/^[A-Za-z0-9_-]{43}$/.test(a), `key shape: ${a}`);
      check(a !== b, 'two keys differ');
    },
  },
  {
    name: 'Beta: the events queue keeps at most 100, dropping the oldest; a sent batch is removed, later events stay',
    run: () => {
      let queue: PlayEvent[] = [];
      for (let i = 0; i < QUEUE_CAP + 5; i += 1) queue = enqueue(queue, round(i % 60));
      check(queue.length === QUEUE_CAP, `capped at ${QUEUE_CAP}, got ${queue.length}`);
      same((queue[0] as RoundEvent).score, 5, 'the 5 oldest dropped');
      const batch = queue.slice(0, 20);
      const later = enqueue(queue, round(59));
      const left = withoutSent(later, batch);
      check(left.length === later.length - 20, 'exactly the batch removed');
      same(left[left.length - 1], round(59), 'an event added while sending stays');
      // Two identical events, one sent: one stays.
      same(withoutSent([round(1), round(1)], [round(1)]).length, 1, 'duplicates removed one for one');
    },
  },
  {
    name: 'Beta: nothing is queued for a player who has not joined; a joined tester’s round is queued with its time',
    run: () => {
      freshStorage();
      recordRound({ mode: 'classic', scope: 'world', score: 100, max: 25000, questions: 5 });
      same(readQueue().length, 0, 'not asked: nothing');
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 0, acceptedAt: '2026-12-08T00:00:00Z' });
      recordRound({ mode: 'classic', scope: 'world', score: 100, max: 25000, questions: 5 });
      same(readQueue().length, 0, 'joined on an older text: nothing until accepted');
      saveBeta({ ...loadBeta(), termsVersion: BETA_TERMS_VERSION });
      recordRound({ mode: 'nameit', scope: 'china', score: 7, max: 10, questions: 10 });
      const [event] = readQueue() as RoundEvent[];
      check(event?.kind === 'round' && event.mode === 'nameit' && event.scope === 'china' && event.questions === 10, 'joined: the round is queued');
      check(typeof event.seconds === 'number' && event.seconds >= 0 && typeof event.appVersion === 'string', 'seconds and app version');
    },
  },
  {
    name: 'Beta: a round records its start once, then how many questions are answered (newest only), then its end under the same id',
    run: () => {
      freshStorage();
      const at = (answered: number, roundId = 'r-1') => recordInRound({ roundId, mode: 'classic', scope: 'world', questions: 5, answered });
      at(0);
      same(readQueue().length, 0, 'not joined: nothing');
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-10T00:00:00Z' });
      at(0);
      at(0);
      same(readQueue().map((e) => e.kind), ['start'], 'one start');
      check(!('answered' in readQueue()[0]), 'a start says nothing about answers');
      at(1);
      at(2);
      at(2);
      const [, progress] = readQueue();
      same([readQueue().length, progress.kind === 'progress' && progress.answered], [2, 2], 'only the newest count is kept');
      same(Object.keys(progress).sort(), ['answered', 'at', 'kind', 'roundId'], 'a count, never the answers');
      recordRound({ roundId: 'r-1', mode: 'classic', scope: 'world', score: 100, max: 25000, questions: 5 });
      at(5);
      const kinds = readQueue();
      same(kinds.map((e) => e.kind), ['start', 'progress', 'round'], 'finished: nothing more for it');
      check(kinds.every((e) => 'roundId' in e && e.roundId === 'r-1'), 'one id throughout');
      noteScreenAfterRound('games'); // the page changes in between: it isn't what came straight after
      at(3, 'r-2'); // a round taken up again after a reload
      same(readQueue().slice(3).map((e) => e.kind), ['start', 'progress'], 'resumed: its start and where it had got to');
      same(dailyRoundId('china', '2026-12-10'), 'daily-china-2026-12-10', 'a Daily is one round');
    },
  },
  {
    name: 'Beta: how long a round took is the time it was on screen: not hidden or asleep, from Play, and carried over a reload',
    run: () => {
      freshStorage();
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-10T00:00:00Z' });
      const T0 = Date.parse('2026-12-22T10:00:00Z');
      /** The round showing from `from` to `to`: the clock ticks every 15 seconds. */
      const play = (from: number, to: number): void => {
        for (let t = from + CLOCK_TICK_MS; t < to; t += CLOCK_TICK_MS) tickRoundClock(t);
      };
      const answer = (roundId: string, answered: number, now: number): void => recordInRound({ roundId, mode: 'classic', scope: 'world', questions: 5, answered }, now);
      /** The round ends: the seconds it's recorded with. */
      const finish = (roundId: string | undefined, now: number): number => {
        recordRound({ roundId, mode: 'classic', scope: 'world', score: 1, max: 25000, questions: 5 }, now);
        return (readQueue().filter((e) => e.kind === 'round').at(-1) as RoundEvent).seconds;
      };
      const kept = (): unknown => JSON.parse(localStorage.getItem(CLOCK_KEY) ?? '[]');

      // A minute of play, ten minutes in another app, half a minute more.
      noteRoundStart(T0);
      answer('c-1', 0, T0);
      play(T0, T0 + 60 * S);
      noteRoundHidden(T0 + 60 * S);
      tickRoundClock(T0 + 300 * S); // nothing runs while it's hidden
      noteRoundShown(T0 + 660 * S);
      play(T0 + 660 * S, T0 + 690 * S);
      same(finish('c-1', T0 + 690 * S), 90, 'ten minutes out of sight aren’t counted');
      same(kept(), [], 'once the round is recorded, nothing of its time is kept on the device');

      // The window before a round is on the round's own screen, but reading it isn't playing: the time runs from Play.
      noteRoundStart(T0);
      play(T0, T0 + 40 * S);
      noteRoundStart(T0 + 40 * S); // Play
      answer('c-2', 0, T0 + 40 * S);
      same(finish('c-2', T0 + 50 * S), 10, 'from Play');

      // A computer asleep with the round on screen says nothing, but nothing ticks: at most two ticks of the gap count.
      noteRoundStart(T0);
      answer('c-3', 0, T0);
      play(T0, T0 + 20 * S);
      tickRoundClock(T0 + 3620 * S); // the tick that was due an hour ago
      same(finish('c-3', T0 + 3625 * S), 15 + 30 + 5, 'an hour asleep is half a minute at most');

      // A reload in the middle: kept at each answer and as the page goes, and taken up by the page that follows.
      noteRoundStart(T0);
      answer('c-4', 0, T0);
      play(T0, T0 + 40 * S);
      answer('c-4', 1, T0 + 40 * S);
      same(kept(), [['c-4', 40_000]], 'kept at an answer');
      noteRoundHidden(T0 + 52 * S);
      same(kept(), [['c-4', 52_000]], 'and as the page is closed');
      noteRoundStart(T0 + 1000 * S); // the page that follows: the round comes back on screen
      answer('c-4', 1, T0 + 1000 * S);
      same(finish('c-4', T0 + 1008 * S), 60, 'both stretches, and none of the time between');

      // Left for Home and taken up again on the same page; and a round that leaves the screen just before it's recorded.
      noteRoundStart(T0);
      answer('c-5', 0, T0);
      noteRoundAway(T0 + 10 * S);
      noteRoundHidden(T0 + 20 * S);
      noteRoundShown(T0 + 30 * S); // the page is showing again, but not the round
      noteRoundHidden(T0 + 40 * S);
      noteRoundShown(T0 + 50 * S);
      same(kept(), [['c-5', 10_000]], 'kept as it left the screen, and no longer running');
      noteRoundStart(T0 + 500 * S);
      answer('c-5', 0, T0 + 500 * S);
      noteRoundAway(T0 + 505 * S);
      same(finish('c-5', T0 + 506 * S), 15, 'what it had, and what it took after');
      noteRoundAway(T0 + 507 * S); // nothing left to stop

      // A round with no id of its own (practising misses), and one that starts with nothing to say so.
      noteRoundStart(T0);
      same(finish(undefined, T0 + 12 * S), 12, 'no id: this page’s time with it');
      answer('c-6', 0, T0 + 20 * S);
      same(finish('c-6', T0 + 27 * S), 7, 'no start: from its first record');
      // One round in the place of another, with nothing in between: each has its own time, and the first keeps its own.
      noteRoundStart(T0);
      answer('c-6a', 0, T0);
      answer('c-6b', 0, T0 + 9 * S);
      same(kept(), [['c-6a', 9000], ['c-6b', 0]], 'the first round’s time is kept as the second takes its place');
      same(finish('c-6b', T0 + 13 * S), 4, 'the second round’s own time');
      noteRoundStart(T0 + 20 * S);
      answer('c-6a', 0, T0 + 20 * S);
      same([finish('c-6a', T0 + 21 * S), kept()], [10, []], 'and the first is taken up from where it was');

      // A day at most (the server takes no more), and only the 20 newest rounds' times are kept.
      noteRoundStart(T0);
      answer('c-7', 0, T0);
      play(T0, T0 + 90_000 * S);
      same(finish('c-7', T0 + 90_000 * S), 86_400, 'a day at most');
      for (let i = 0; i < CLOCK_CAP + 3; i += 1) {
        noteRoundStart(T0);
        answer(`many-${i}`, 0, T0);
        noteRoundAway(T0 + S);
      }
      const many = kept() as Array<[string, number]>;
      same([many.length, many[0], many.at(-1)], [CLOCK_CAP, ['many-3', 1000], [`many-${CLOCK_CAP + 2}`, 1000]], 'the oldest go first');
      check(wipeAppStorage([localStorage]) > 0 && localStorage.getItem(CLOCK_KEY) === null, 'leaving the beta wipes it with the rest');

      // An account that goes in the middle of a round (deleted elsewhere): nothing more is kept. Not in the beta: nothing at all.
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-10T00:00:00Z' });
      noteRoundStart(T0);
      answer('c-8', 0, T0);
      answer('c-8', 1, T0 + 5 * S);
      saveBeta(undefined);
      noteRoundHidden(T0 + 9 * S);
      same(kept(), [['c-8', 5000]], 'no longer in the beta: nothing more is kept');
      freshStorage();
      noteRoundStart(T0);
      answer('c-9', 0, T0);
      noteRoundHidden(T0 + 5 * S);
      noteRoundAway(T0 + 6 * S);
      same(localStorage.getItem(CLOCK_KEY), null, 'not joined: nothing is kept');
    },
  },
  {
    name: 'Beta: a finished round says how it was set up and how it went, and a game only what it has',
    run: () => {
      joined();
      const T0 = Date.parse('2026-12-23T21:40:00Z');
      same(medalsWon([5000, 4000, 3999, 2500, 1500, 1499, 0]), [2, 2, 1], 'gold from 8, silver from 5, bronze from 3; a 2 and a 0 win none');
      noteMapUsed('flat');
      recordRound({ roundId: 'h-1', mode: 'pinpoint', scope: 'world', score: 41, max: 50, questions: 5, setup: 'medium:europe', medals: [3, 1, 0], hints: 1, skips: 0, onMap: true }, T0);
      recordRound({ roundId: 'h-2', mode: 'bigger', scope: 'china', score: 7, max: 8, questions: 8 }, T0 + S);
      const [full, plain] = readQueue().filter((e) => e.kind === 'round') as RoundEvent[];
      same([full.setup, full.map, full.medals, full.hints, full.skips], ['medium:europe', 'flat', [3, 1, 0], 1, 0], 'its level and region, the map, medals, hints and skips');
      same(full.hour, new Date(T0).getHours(), 'the hour on the player’s own clock');
      check(!('onMap' in full) && !('back' in full), 'nothing that isn’t so');
      same(Object.keys(plain).sort(), ['appVersion', 'at', 'device', 'hour', 'kind', 'max', 'mode', 'questions', 'roundId', 'scope', 'score', 'seconds'], 'Size Off: no level, medals, hints, or places to find');
    },
  },
  {
    // Counted, not kept (WM, 23 Dec 2026): src/beta/answers.ts, server/api/totals.ts.
    name: 'Totals: an answer is held on the device until its round is recorded, then goes with it once; nothing is held for a player who has not joined',
    run: () => {
      const answer = (place: string, marks = 10): AnswerCount => ({ place, asking: 'capital', marks });
      const held = (): unknown => JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? '[]');
      // Not joined, or joined on an older text: nothing.
      freshStorage();
      holdAnswer('r-1', 0, answer('FRA'));
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION - 1, acceptedAt: '2026-12-10T00:00:00Z' });
      holdAnswer('r-1', 0, answer('FRA'));
      same(localStorage.getItem(ANSWERS_KEY), null, 'nothing held');
      same(takeAnswers('r-1'), [], 'and nothing to take');

      joined();
      holdAnswer(null, 0, answer('FRA'));
      holdAnswer(undefined, 0, answer('FRA'));
      same(localStorage.getItem(ANSWERS_KEY), null, 'a round with no id: nothing');
      // By the number of the question, whatever order they come in; the latest for a question stands.
      holdAnswer('r-1', 2, answer('ESP'));
      holdAnswer('r-1', 0, answer('FRA', 3));
      holdAnswer('r-2', 0, answer('DEU'));
      holdAnswer('r-1', 0, answer('FRA', 7));
      holdAnswer('r-1', 10, answer('ITA'));
      same(held(), [['r-2', { 0: answer('DEU') }], ['r-1', { 0: answer('FRA', 7), 2: answer('ESP'), 10: answer('ITA') }]], 'two rounds, the one touched last at the end');
      same(takeAnswers('r-1'), [answer('FRA', 7), answer('ESP'), answer('ITA')], 'in the order asked');
      same(takeAnswers('r-1'), [], 'taken once');
      same(held(), [['r-2', { 0: answer('DEU') }]], 'the other round’s are still held');
      dropAnswers('r-2');
      dropAnswers('nothing-of-that-name');
      same(localStorage.getItem(ANSWERS_KEY), null, 'a round thrown away: its answers go, and the key with the last of them');

      // Twenty rounds at most: a round never finished gives way to newer ones. A long chain goes as its last forty.
      for (let i = 0; i < ANSWER_ROUNDS_CAP + 3; i += 1) holdAnswer(`many-${i}`, 0, answer('FRA'));
      same((held() as unknown[]).length, ANSWER_ROUNDS_CAP, 'twenty rounds');
      same([takeAnswers('many-2'), takeAnswers('many-3')], [[], [answer('FRA')]], 'the oldest went first');
      for (let i = 0; i < ANSWERS_MAX + 5; i += 1) holdAnswer('chain', i, answer('FRA', i % 11));
      same(Object.keys((held() as Array<[string, object]>).at(-1)![1]).length, ANSWERS_MAX, 'and no more than that is held');
      const chain = takeAnswers('chain');
      same([chain.length, chain[0].marks, chain.at(-1)?.marks], [ANSWERS_MAX, 5, (ANSWERS_MAX + 4) % 11], 'the last forty of a long chain');
      // Storage that holds something else there, or nothing that can be read: as if nothing were held.
      localStorage.setItem(ANSWERS_KEY, '{"not":"a list"}');
      same(takeAnswers('chain'), [], 'not a list');
      localStorage.setItem(ANSWERS_KEY, 'not JSON');
      holdAnswer('after', 1, answer('FRA'));
      same(takeAnswers('after'), [answer('FRA')], 'and holding goes on');
      // Marks the server would refuse: not held, or the round's whole record would be refused with them.
      for (const marks of [NaN, 2.5, Infinity]) holdAnswer('odd', 0, answer('FRA', marks));
      same(localStorage.getItem(ANSWERS_KEY), null, 'marks that aren’t a whole number');
    },
  },
  {
    // The account can be deleted elsewhere (another device with the same file, or an unused account). The device learns
    // of it in three places, and in each the answers it held go with the key: nothing is held for someone not joined.
    name: 'Totals: when the server no longer knows this device, the answers it held go with its key',
    run: async () => {
      const gone = (): Response => Response.json({ error: 'not_joined', message: 'Not in the beta.' }, { status: 401 });
      const holding = (): void => {
        joined();
        holdAnswer('r-1', 0, { place: 'FRA', asking: 'capital', marks: 10 });
        check(localStorage.getItem(ANSWERS_KEY) !== null, 'an answer is held');
      };
      const left = (): unknown => [loadBeta(), localStorage.getItem(ANSWERS_KEY)];
      // As records of play are sent.
      holding();
      recordPress('invite');
      await asking(flushEvents, gone);
      same(left(), [undefined, null], 'sending records');
      // As the new text is agreed to.
      holding();
      await asking(acceptTerms, gone);
      same(left(), [undefined, null], 'agreeing to the text');
      // As EarthQuiz opens and checks its account.
      holding();
      await asking(checkMembership, gone);
      same(left(), [undefined, null], 'checking the account');
      // An account that is still there, or a server that can't be reached: the answers stay.
      holding();
      await asking(checkMembership, () => Response.json({ playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup' }));
      await asking(checkMembership, () => {
        throw new TypeError('no connection');
      });
      check(loadBeta()?.key === KEY && localStorage.getItem(ANSWERS_KEY) !== null, 'still joined: still held');
    },
  },
  {
    name: 'Totals: what an answer adds: its place, kind and marks, a band of time, and the wrong places only where marks were lost',
    run: () => {
      same(answerCount('FRA', 'location', 5000), { place: 'FRA', asking: 'location', marks: 10 }, 'the least an answer says');
      same(answerCount('FRA', 'location', 4999).marks, 9, 'marks as the game gives them: the score over 500, rounded down');
      same(
        answerCount('TCD', 'location', 1600, { ms: 12_400, level: 'borderless', hint: true, picked: ['NER', null, 'NER', 'TCD', undefined, 'SDN'] }),
        { place: 'TCD', asking: 'location', marks: 3, took: 3, level: 'borderless', hint: true, picked: ['NER', 'SDN'] },
        'everything: each wrong place once, never the place itself or a miss of every place',
      );
      same(answerCount('FRA', 'outline', 5000, { picked: ['ESP', 'FRA'], hint: false, skip: false, level: '' }), { place: 'FRA', asking: 'outline', marks: 10 }, 'full marks: no wrong picks, and nothing that isn’t so');
      same(answerCount('FRA', 'outline', 0, { picked: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((x) => `${x}${x}${x}`) }).picked?.length, PICKS_MAX, 'six wrong places at most');
      same(answerCount('DEU', 'population', 2000, { way: 'over' }), { place: 'DEU', asking: 'population', marks: 4, way: 'over' }, 'an estimate: which way it was out');
      same(answerCount('DEU', 'population', 0, { skip: true, way: 'under', ms: 800 }), { place: 'DEU', asking: 'population', marks: 0, took: 0, skip: true }, 'a skip is only a skip');
      // Time is a band, never the seconds: under 3, 3 to 5, 5 to 10, 10 to 20, 20 to 30, 30 to 60, a minute or more.
      same([0, 2_999, 3_000, 4_999, 5_000, 9_999, 10_000, 19_999, 20_000, 30_000, 59_999, 60_000, 3_600_000, -50].map(tookBand), [0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6, 0], 'bands of seconds');
      same(TIME_EDGES.length, 6, 'seven bands');
      // Review: the days since the place was last asked, as a band, and whether it was remembered (any rating but "again").
      const now = Date.parse('2026-12-24T12:00:00Z');
      const ago = (days: number): string => new Date(now - days * 86_400_000).toISOString();
      const base = answerCount('FRA', 'capital', 5000);
      const reviewed = (score: number, last: string | undefined, hintUsed = false, isCorrect = true) => reviewCount(base, { rawScore: score, hintUsed, isCorrect }, last, now);
      same(reviewed(5000, ago(5)), { ...base, after: 3, remembered: true }, 'five days on, remembered');
      same([0.5, 1, 1.9, 2, 3.9, 4, 7.9, 8, 14.9, 15, 30.9, 31, 90.9, 91, 400].map((days) => reviewed(5000, ago(days)).after), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7], 'bands of days');
      same(DAY_EDGES.length, 7, 'eight bands');
      same([reviewed(1999, ago(5)).remembered, reviewed(2000, ago(5)).remembered, reviewed(5000, ago(5), true, false).remembered], [false, true, true], 'forgotten is a rating of "again": under 2,000');
      same([reviewed(5000, undefined), reviewed(5000, 'not a date')], [base, base], 'never asked before: only the answer');
      same(reviewed(5000, ago(-3)).after, 0, 'a clock that went back: the same day');
      same(bandOf(10, [3, 5, 10]), 3, 'a band starts at its edge');
    },
  },
  {
    name: 'Totals: a finished round’s record carries its answers once, fits one request, and a round thrown away sends none',
    run: async () => {
      joined();
      const T0 = Date.parse('2026-12-24T10:00:00Z');
      const rounds = (): RoundEvent[] => readQueue().filter((e): e is RoundEvent => e.kind === 'round');
      const answer = (place: string, more: Partial<AnswerCount> = {}): AnswerCount => ({ place, asking: 'location', marks: 4, took: 3, level: 'medium', ...more });
      holdAnswer('a-1', 0, answer('FRA'));
      holdAnswer('a-1', 1, answer('TCD', { picked: ['NER'] }));
      holdAnswer('a-2', 0, answer('DEU'));
      recordRound({ roundId: 'a-1', mode: 'pinpoint', scope: 'world', score: 8, max: 20, questions: 2, setup: 'medium' }, T0);
      same(rounds()[0].answers, [answer('FRA'), answer('TCD', { picked: ['NER'] })], 'the round’s own answers');
      recordRound({ roundId: 'a-1', mode: 'pinpoint', scope: 'world', score: 8, max: 20, questions: 2, setup: 'medium' }, T0 + S);
      check(!('answers' in rounds()[1]), 'recorded again (another tab): no answers a second time');
      recordRound({ mode: 'classic', scope: 'world', score: 1, max: 50, questions: 5 }, T0 + 2 * S);
      recordRound({ roundId: 'a-3', mode: 'classic', scope: 'world', score: 1, max: 50, questions: 5 }, T0 + 3 * S);
      same(rounds().slice(2).map((r) => 'answers' in r), [false, false], 'no id, or none held: a record without the field');
      // Start, progress and what came next never carry them.
      check(readQueue().filter((e) => e.kind !== 'round').every((e) => !('answers' in e)), 'only a finished round has answers');

      // A round with every answer as long as one can be still fits a request: the first ones give way.
      const long = (i: number): AnswerCount => ({ place: `CN-X${i % 10}`, asking: 'chineseName', marks: 10, took: 6, level: 'advanced', hint: true, way: 'under', picked: ['CN-AA', 'CN-BB', 'CN-CC', 'CN-DD', 'CN-EE', 'CN-FF'], after: 7, remembered: false });
      for (let i = 0; i < ANSWERS_MAX; i += 1) holdAnswer('a-4', i, long(i));
      recordRound({ roundId: 'a-4', mode: 'characters', scope: 'china', score: 99999, max: 99999, questions: ANSWERS_MAX, setup: 'advanced', medals: [40, 40, 40], hints: 40, skips: 40, onMap: true }, T0 + 4 * S);
      const big = rounds().at(-1)!;
      const size = new TextEncoder().encode(JSON.stringify(big)).length;
      check(size <= ROUND_BYTES && size > ROUND_BYTES - 200, `as many as fit: ${size} bytes`);
      check(new TextEncoder().encode(JSON.stringify({ events: [big] })).length < 4096, 'under the server’s 4 KB');
      same([big.answers!.length < ANSWERS_MAX, big.answers!.at(-1)], [true, long(ANSWERS_MAX - 1)], 'the last answers are the ones kept');
      same(nextBatch([big, big]).length, 1, 'and it goes in a request of its own');

      // Quit: the round is thrown away, and so are its answers. Saved for later: they wait for it.
      const leave = (roundId: string, how: 'quit' | 'saved'): void => {
        noteRoundStart(T0 + 10 * S);
        recordInRound({ roundId, mode: 'classic', scope: 'world', questions: 5, answered: 1 }, T0 + 10 * S);
        holdAnswer(roundId, 0, answer('ESP'));
        recordLeaving(how, T0 + 11 * S);
        noteRoundAway(T0 + 11 * S);
      };
      leave('a-5', 'saved');
      leave('a-6', 'quit');
      same([takeAnswers('a-6'), takeAnswers('a-5'), takeAnswers('a-2')], [[], [answer('ESP')], [answer('DEU')]], 'only the round that was quit lost its answers');
    },
  },
  {
    name: 'Beta: a round under way says the kind of question on screen, the map a place is looked for on, how it was left, and that it was taken up again',
    run: () => {
      joined();
      const T0 = Date.parse('2026-12-23T10:00:00Z');
      const at = (answered: number, kind: string, now: number): void => recordInRound({ roundId: 'k-1', mode: 'classic', scope: 'world', questions: 5, answered, asking: kind }, now);
      const starts = (): StartEvent[] => readQueue().filter((e): e is StartEvent => e.kind === 'start');
      const progress = (): Record<string, unknown> => {
        const waiting = readQueue().filter((e) => e.kind === 'progress');
        check(waiting.length === 1, `one count waiting, the newest (${waiting.length})`);
        const { kind: _kind, at: _at, roundId: _id, ...rest } = waiting[0] as unknown as Record<string, unknown>;
        return rest;
      };
      noteMapUsed('globe');
      noteRoundStart(T0);
      at(0, 'outline', T0);
      same([starts().length, starts()[0].asking, 'back' in starts()[0]], [1, 'outline', false], 'it begins at an outline');
      at(1, 'location', T0 + 10 * S);
      same(progress(), { answered: 1, asking: 'location', map: 'globe' }, 'a place to find: on the globe');
      at(2, 'capital', T0 + 20 * S);
      same(progress(), { answered: 2, asking: 'capital' }, 'a capital isn’t looked for on a map');
      recordLeaving('saved', T0 + 25 * S);
      same(progress(), { answered: 2, asking: 'capital', left: 'saved' }, 'Save and leave');
      noteRoundAway(T0 + 25 * S);
      recordLeaving('quit', T0 + 30 * S);
      same(progress().left, 'saved', 'nothing is left when no round is on screen');

      // Taken up again, with no reload in between: it says so, and it's no longer a round that was left.
      noteRoundStart(T0 + 100 * S);
      at(2, 'capital', T0 + 100 * S);
      same([starts().length, starts()[1].asking, starts()[1].back], [2, 'capital', 1], 'taken up again at the capital');
      same(readQueue().at(-1)!.kind, 'start', 'after the leaving, so the leaving no longer stands');
      at(3, 'location', T0 + 110 * S);
      same(progress(), { answered: 3, asking: 'location', map: 'globe' }, 'and nothing is left over from it');
      noteRoundHidden(T0 + 115 * S);
      noteRoundShown(T0 + 200 * S);
      at(4, 'area', T0 + 205 * S);
      same(starts().length, 2, 'the page out of sight for a moment isn’t leaving');
      recordRound({ roundId: 'k-1', mode: 'classic', scope: 'world', score: 30, max: 50, questions: 5 }, T0 + 210 * S);
      same((readQueue().at(-1) as RoundEvent).back, 1, 'its record says it was taken up again once');

      // Quit: thrown away, and the next one is its own.
      noteRoundStart(T0 + 300 * S);
      recordInRound({ roundId: 'k-2', mode: 'flight', scope: 'world', questions: 5, answered: 0 }, T0 + 300 * S);
      recordLeaving('quit', T0 + 305 * S);
      const last = readQueue().at(-1)!;
      check(last.kind === 'progress' && last.roundId === 'k-2' && last.left === 'quit' && last.answered === 0 && !('asking' in last), 'Quit round, before any answer');
    },
  },
  {
    name: 'Beta: what came next is what was done straight after a round: played again, practised, shared or opened Learn, each once',
    run: () => {
      joined();
      const next = (): string[] => readQueue().flatMap((e) => (e.kind === 'next' ? [`${e.roundId} ${e.what}`] : []));
      const finish = (roundId: string): void => recordRound({ roundId, mode: 'silhouette', scope: 'world', score: 30, max: 50, questions: 5 });
      const begin = (roundId: string, scope: 'world' | 'china' = 'world'): void => {
        noteRoundStart();
        recordInRound({ roundId, mode: 'silhouette', scope, questions: 5, answered: 0 });
      };
      noteScreenAfterRound('games');
      recordNext('practised');
      same(next(), [], 'no round has just ended');
      finish('n-1');
      recordNext('practised');
      recordShare();
      recordShare();
      begin('n-2');
      same(next(), ['n-1 practised', 'n-1 shared', 'n-1 again'], 'each once, with the round it came after');
      same(readQueue().filter((e) => e.kind === 'press').length, 2, 'Share is also counted each time it’s pressed');
      finish('n-2');
      noteScreenAfterRound('silhouette');
      noteScreenAfterRound('learn');
      begin('n-3');
      same(next().slice(3), ['n-2 learn'], 'Learn; another round after reading isn’t straight after');
      finish('n-3');
      noteScreenAfterRound('games');
      recordNext('shared');
      begin('n-4');
      same(next().length, 4, 'back on Games, whatever comes isn’t what came next');
      finish('n-4');
      begin('n-5', 'china');
      same(next().length, 4, 'nor is the other map');
      // A round with no id of its own (practising the misses) has no record for it to go on.
      recordRound({ mode: 'silhouette', scope: 'world', score: 1, max: 50, questions: 5 });
      recordNext('shared');
      same(next().length, 4, 'nothing to say it about');
    },
  },
  {
    name: 'Beta: buttons pressed are recorded for joined testers only: which one and when, and nothing else',
    run: () => {
      freshStorage();
      recordPress('export');
      same(readQueue().length, 0, 'not joined: nothing');
      joined();
      recordPress('invite', Date.parse('2026-12-23T10:00:00Z'));
      const [press] = readQueue();
      same(Object.keys(press).sort(), ['appVersion', 'at', 'device', 'kind', 'what'], 'what and when');
      check(press.kind === 'press' && press.what === 'invite' && press.at === '2026-12-23T10:00:00.000Z', 'Invite');
    },
  },
  {
    name: 'Beta: records the server can’t take are dropped one by one, and never hold up or take away the rest',
    run: async () => {
      joined();
      visitScreen('games');
      for (let i = 0; i < 25; i += 1) recordRound({ roundId: `f-${i}`, mode: i === 7 || i === 21 ? 'review' : 'classic', scope: 'world', score: i, max: 50, questions: 5 });
      const stored: string[] = [];
      const answer = ({ events = [] }: { events?: PlayEvent[] }): Response => {
        // A server that knows no Review: the whole request is refused, as it checks everything before it stores anything.
        if (events.some((e) => e.kind === 'round' && e.mode === 'review')) return Response.json({ error: 'bad_request', message: 'mode is not valid.' }, { status: 400 });
        stored.push(...events.map((e) => ('roundId' in e ? String(e.roundId) : e.kind)));
        return Response.json({ stored: events.length });
      };
      await asking(flushEvents, answer);
      const rounds = Array.from({ length: 25 }, (_, i) => `f-${i}`).filter((id) => id !== 'f-7' && id !== 'f-21');
      same(stored, ['visit', ...rounds], 'all the others, in order and once');
      same(readQueue(), [], 'nothing left to try for ever');
      // It says so on the visit, which goes with the next sending rather than starting one of its own.
      visitScreen('settings');
      const visit = readQueue().at(-1) as VisitEvent;
      same(visit.problems, { 'api-events-bad_request': 4, 'records-lost': 2 }, 'a problem it dealt with by itself');
      // No connection: everything waits.
      const down = await asking(flushEvents, () => {
        throw new TypeError('no connection');
      });
      same([down.length, readQueue().length], [1, 1], 'one try, and it stays');
    },
  },
  {
    name: 'Beta: a visit is recorded for joined testers only: when it began, the time on screen, the screens by name; a reload carries it on, half an hour away begins another',
    run: async () => {
      const T0 = Date.parse('2026-12-23T10:00:00Z');
      const visits = (): VisitEvent[] => readQueue().filter((e): e is VisitEvent => e.kind === 'visit');
      const kept = (): string | null => sessionStorage.getItem(VISIT_KEY);
      /** On screen from `from` to `to`: the clock ticks every 15 seconds. */
      const stay = (from: number, to: number): void => {
        for (let t = from + CLOCK_TICK_MS; t < to; t += CLOCK_TICK_MS) tickVisit(t);
      };
      joined();
      saveBeta(undefined);
      visitScreen('home', T0);
      stay(T0, T0 + 60 * S);
      same([visits(), kept()], [[], null], 'not joined: nothing is kept or sent');
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION - 1, acceptedAt: '2026-12-10T00:00:00Z' });
      visitScreen('games', T0);
      same([visits(), kept()], [[], null], 'nor before the changed text is accepted');

      // A visit: Games, the Daily, and ten minutes in another app.
      joined();
      visitScreen('games', T0);
      const [first] = visits();
      same([first.at, first.seconds, first.screens], ['2026-12-23T10:00:00.000Z', 0, [['games', 0]]], 'it begins');
      stay(T0, T0 + 20 * S);
      visitScreen('daily', T0 + 20 * S);
      visitScreen('daily', T0 + 25 * S); // today's, then another day's: a screen's name is all that's known
      stay(T0 + 25 * S, T0 + 80 * S);
      let asked = await asking(() => visitHidden(T0 + 80 * S));
      same([visits().length, asked.length, asked[0].path, asked[0].keepalive, asked[0].key], [0, 1, 'POST /api/events', true, `Device ${KEY}`], 'sent as the page goes out of sight, and it won’t be sent again');
      const sent = (asked[0].body.events as VisitEvent[])[0];
      same([sent.visitId, sent.seconds, sent.screens], [first.visitId, 80, [['games', 20], ['daily', 60]]], 'the same visit, with its time and where it was spent');
      same((await asking(() => visitHidden(T0 + 81 * S))).length, 0, 'closing the page after that sends nothing more');
      tickVisit(T0 + 600 * S);
      visitShown(T0 + 700 * S);
      tickVisit(T0 + 710 * S);
      visitScreen('results', T0 + 715 * S);
      same([visits().length, visits()[0].visitId, visits()[0].seconds, visits()[0].screens.length], [1, first.visitId, 95, 3], 'back within half an hour: the same visit, and no time counted while it was away');

      // A reload: the tab still has it. (No connection as it closed: it stays queued, and goes with the next.)
      asked = await asking(() => visitHidden(T0 + 720 * S), () => {
        throw new TypeError('no connection');
      });
      same([asked.length, visits().length], [1, 1], 'not sent: it waits');
      forgetVisitForTests();
      visitScreen('results', T0 + 730 * S);
      tickVisit(T0 + 740 * S);
      visitScreen('learn', T0 + 740 * S);
      same([visits().length, visits()[0].visitId, visits()[0].seconds], [1, first.visitId, 110], 'a reload carries the visit on');
      same(visits()[0].screens, [['games', 20], ['daily', 75], ['results', 15], ['learn', 0]], 'on the screen it was on');

      // A computer asleep with EarthQuiz on screen: at most two ticks of the gap count.
      tickVisit(T0 + 9000 * S);
      visitScreen('games', T0 + 9000 * S);
      same(visits()[0].seconds, 140, 'half a minute at most');

      // Half an hour out of sight, or a page opened that much later: another visit.
      await asking(() => visitHidden(T0 + 9000 * S));
      visitShown(T0 + 9000 * S + NEW_VISIT_MS);
      const second = visits().at(-1)!;
      check(second.visitId !== first.visitId, 'another visit');
      same([second.at, second.seconds, second.screens], [new Date(T0 + 9000 * S + NEW_VISIT_MS).toISOString(), 0, [['games', 0]]], 'from the screen it came back to');
      forgetVisitForTests();
      visitScreen('home', T0 + 9000 * S + 2 * NEW_VISIT_MS);
      const ids = visits().map((v) => v.visitId);
      same([ids.length, new Set(ids).size, ids[0]], [2, 2, second.visitId], 'and so is a page opened after that');

      // Leaving the beta takes it away with the rest.
      check(kept() !== null, 'kept in this tab');
      wipeAppStorage([localStorage, sessionStorage]);
      same([kept(), readQueue()], [null, []], 'nothing left');
      const inTab = globalThis as unknown as { sessionStorage?: Storage };
      delete inTab.sessionStorage;
      joined();
      delete inTab.sessionStorage;
      visitScreen('games', T0);
      same(visits().length, 1, 'a browser with no storage for the tab: the visit is recorded all the same');
    },
  },
  {
    name: 'Beta: a visit says the settings, how long things took and the problems met; a very long one keeps how it began and ended',
    run: () => {
      joined();
      const visit = (): VisitEvent => readQueue().filter((e): e is VisitEvent => e.kind === 'visit').at(-1)!;
      const T0 = Date.parse('2026-12-23T10:00:00Z');
      saveSettings({ sound: 'off', measure: 'metric' });
      visitScreen('games', T0);
      same(visit().settings, { sound: false, miles: false, flat: [], skip: [] }, 'as they are');
      check(!('home' in visit()) && !('via' in visit()) && !('offline' in visit()) && !('loads' in visit()) && !('problems' in visit()), 'nothing that isn’t so');
      // Learn's window is switched off too: it is not a game's, and is not recorded (WM's data list has no line for it).
      saveSettings({ sound: 'on', measure: 'imperial', surfaces: { daily: 'flat', learn: 'auto' }, skipStart: { choice: true, flight: false, learn: true } });
      noteLoad('map', 412.6);
      same([visit().settings, visit().loads], [{ sound: true, miles: true, flat: ['daily'], skip: ['nameit'] }, { map: 413 }], 'the newest, with what has just loaded');
      noteLoad('map', 5);
      noteLoad('globe', 9_999_999);
      same(visit().loads, { map: 413, globe: 3_600_000 }, 'the first of each, and an hour at most');

      const waiting = JSON.stringify(readQueue());
      noteProblem('globe-slow');
      noteProblem('api-events-rate_limited');
      noteProblem('api-events-rate_limited');
      same(JSON.stringify(readQueue()), waiting, 'a problem never starts a sending: one with sending would try again for ever');
      visitScreen('daily', T0 + S);
      same(visit().problems, { 'globe-slow': 1, 'api-events-rate_limited': 2 }, 'it goes with the next');
      for (let i = 0; i < VISIT_PROBLEMS_MAX; i += 1) noteProblem(`api-x${'y'.repeat(i)}-server_error`);
      noteProblem('globe-slow');
      visitScreen('results', T0 + 2 * S);
      same([Object.keys(visit().problems!).length, visit().problems!['globe-slow']], [VISIT_PROBLEMS_MAX, 2], 'so many kinds, and those known still count');

      const names: ScreenName[] = ['learn', 'passport'];
      for (let i = 0; i < 100; i += 1) visitScreen(names[i % 2], T0 + (3 + i) * S);
      visitScreen('settings', T0 + 103 * S);
      const { screens, seconds } = visit();
      same([screens.length, screens.slice(0, 4).map(([name]) => name), screens.at(-1)], [VISIT_SCREENS_MAX, ['games', 'daily', 'results', 'learn'], ['settings', 0]], 'the ones in the middle go');
      same(seconds, 103, 'and none of the time');
      check(new TextEncoder().encode(JSON.stringify({ events: [visit()] })).length < BATCH_BYTES, 'it still fits one request');
    },
  },
  {
    name: 'Beta: looking at a league is recorded once for each time it’s opened',
    run: () => {
      joined();
      const looked = (): number => readQueue().filter((e) => e.kind === 'press' && e.what === 'league').length;
      visitScreen('boards');
      visitScreen('league');
      visitScreen('league');
      same(looked(), 1, 'its table refreshed, or another one of theirs: still one look');
      visitScreen('games');
      visitScreen('league');
      same(looked(), 2, 'opened again');
    },
  },
  {
    name: 'Beta: how EarthQuiz was opened: an invitation, a shared result or another site, and never which; the language, never the country',
    run: () => {
      const OWN = 'https://earthquiz.org';
      const from = (hash: string, { referrer = '', fresh = true, played = false } = {}): unknown => wayIn(hash, referrer, OWN, fresh, () => played);
      same(from('#/join/K7QX2M'), 'invite', 'a league’s invitation');
      same(from('#/daily/world/2026-12-23'), 'shared', 'a shared Daily');
      same(from('#/daily/china/2026-12-23', { referrer: 'https://example.com/' }), 'shared', 'wherever it was shared');
      same(from('#/daily/world/2026-12-23', { played: true }), null, 'their own result, opened again');
      same(from('#/daily/world/2026-12-23/play'), null, 'not an address that is shared');
      same(from('', { referrer: 'https://example.com/page?q=earthquiz' }), 'link', 'a link on another site, and not which');
      same(from('#/learn/world/FRA', { referrer: 'https://example.com/' }), 'link', 'to any page of it');
      same(from('', { referrer: `${OWN}/countries/france/` }), null, 'its own pages');
      same(from('', { referrer: 'https://earthquiz.cloudflareaccess.com/' }), null, 'the sign-in in front of staging');
      same(from(''), null, 'typed, a bookmark or the Home Screen');
      same(from('', { referrer: 'about:nonsense' }) === null || from('', { referrer: 'about:nonsense' }) === 'link', true, 'whatever a browser says');
      same(from('', { referrer: 'not an address' }), null, 'or gets wrong');
      same([from('#/join/K7QX2M', { fresh: false }), from('', { referrer: 'https://example.com/', fresh: false })], [null, null], 'a reload, or Back, isn’t being opened');

      same(['en-GB', 'zh-Hans-CN', 'fr', 'EN-us', 'fil-PH', '', undefined, 'x', 'english'].map(languageOf), ['en', 'zh', 'fr', 'en', 'fil', undefined, undefined, undefined, undefined], 'the language alone');
    },
  },
  {
    name: 'Beta: a screen is known by its name: not the place, the day or the league it shows',
    run: () => {
      const named = (hash: string): string => screenName(parseHash(hash));
      same(
        ['#/home/world', '#/', '#/daily/world/2026-12-23', '#/daily-history', '#/choice/world/europe', '#/learn/world/FRA', '#/beta', '#/boards', '#/league/world/K7QX2M', '#/join/K7QX2M', '#/results/china'].map(named),
        // Daily History's old address opens Results: no visit is named 'history' any more (WM, 27 Dec 2026).
        ['home', 'games', 'daily', 'results', 'nameit', 'learn', 'policy', 'boards', 'league', 'invitation', 'results'],
        'names only',
      );
      check(['#/classic', '#/pinpoint', '#/review', '#/silhouette', '#/bigger', '#/flight', '#/characters', '#/passport', '#/settings'].every((hash) => (SCREENS as readonly string[]).includes(named(hash))), 'every one the server knows');
      // About is read from Settings and counted with it: nothing new is recorded for it.
      same(named('#/about/world'), 'settings', 'About, with Settings');
    },
  },
  {
    name: 'Beta: help pages opened are recorded for joined testers only',
    run: () => {
      freshStorage();
      recordOpen('classic', '#/classic/world');
      same(readQueue().length, 0, 'not joined: nothing');
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 1, acceptedAt: '2026-12-10T00:00:00Z' });
      recordOpen('classic', '#/classic/world');
      same(readQueue().length, 0, 'joined on the old text: nothing until they accept the new one');
      saveBeta({ ...loadBeta(), termsVersion: BETA_TERMS_VERSION });
      recordOpen('classic', '#/classic/world');
      recordOpen('policy', 'welcome', true);
      const [help, policy] = readQueue();
      check(help.kind === 'open' && help.what === 'classic' && help.screen === '#/classic/world' && help.beforeJoining === undefined, 'a help page');
      check(policy.kind === 'open' && policy.what === 'policy' && policy.screen === 'welcome' && policy.beforeJoining === true, 'the policy, read before joining');
    },
  },
  {
    name: 'Beta: a batch is at most 20 events and fits the server’s 4 KB request',
    run: () => {
      const size = (events: PlayEvent[]) => new TextEncoder().encode(JSON.stringify({ events })).length;
      const many = Array.from({ length: 60 }, (_, i) => round(i));
      const batch = nextBatch(many);
      check(batch.length > 5 && batch.length <= 20 && size(batch) <= BATCH_BYTES, `${batch.length} events, ${size(batch)} bytes`);
      same(batch, many.slice(0, batch.length), 'oldest first');
      const errors: PlayEvent[] = Array.from({ length: 20 }, () => ({ kind: 'error', at: round(1).at, message: '—'.repeat(300), screen: '#/', device: 'phone', appVersion: 'test' }));
      check(size(nextBatch(errors)) <= BATCH_BYTES && nextBatch(errors).length >= 1, 'long messages: fewer at a time');
      same(nextBatch([]), [], 'empty');
    },
  },
  {
    name: 'Beta: error reports carry the message only, trimmed to 300 characters; the screen without places or days',
    run: () => {
      same(errorText(new TypeError('x is undefined')), 'TypeError: x is undefined', 'name and message');
      same(errorText(new Error('a'.repeat(500))).length, 300, 'trimmed');
      same(errorText({ secret: 'FRA' }), 'Unknown error', 'objects are not serialised');
      same(screenOf('#/learn/world/FRA'), '#/learn/world', 'no place code');
      same(screenOf('#/daily/world/2026-12-08/play'), '#/daily/world', 'no day');
      same(screenOf(''), '#/', 'Home');
    },
  },
  {
    name: 'Beta: where an error was is EarthQuiz’s own files and lines, the nearest first, from any browser’s trace; the kind of system, never its version',
    run: () => {
      const OWN = 'https://earthquiz.org';
      const at = (stack: string): string | undefined => errorWhere(Object.assign(new Error('x'), { stack }), OWN);
      const chrome = `TypeError: Cannot read properties of undefined (reading 'FRA')\n    at Choice (${OWN}/assets/Choice-Bx71a.js:4:88)\n    at ${OWN}/assets/index-D3kq9.js:12:3456\n    at Array.map (<anonymous>)\n    at chrome-extension://abcdef/content.js:1:2`;
      same(at(chrome), 'Choice-Bx71a.js:4:88 < index-D3kq9.js:12:3456', 'Chrome');
      same(at(`choice@${OWN}/assets/Choice-Bx71a.js:4:88\n@${OWN}/assets/index-D3kq9.js:12:3456\n[native code]`), 'Choice-Bx71a.js:4:88 < index-D3kq9.js:12:3456', 'Safari and Firefox');
      same(at(`x@${OWN}/src/App.tsx?t=1766:12:3`), 'App.tsx:12:3', 'a file with a question mark after it');
      same(at(['a:1:1', 'a:1:1', 'b:2:2', 'c:3:3', 'd:4:4'].map((step) => `at ${OWN}/assets/${step.replace(':', '.js:')}`).join('\n')), 'a.js:1:1 < b.js:2:2 < c.js:3:3', 'three steps, each once');
      check(at(Array.from({ length: 3 }, (_, i) => `at ${OWN}/assets/${'n'.repeat(90)}${i}.js:1:1`).join('\n'))!.length <= WHERE_MAX, 'never longer than the server takes');
      same([at('at https://example.com/ads.js:1:2'), at(`at ${OWN}.example.com/x.js:1:2`), at(''), errorWhere('a message', OWN), errorWhere(undefined, OWN)], [undefined, undefined, undefined, undefined, undefined], 'nobody else’s code, and nothing where nothing is known');

      const safari = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/604.1';
      same(
        [
          systemKind(`Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${safari}`, 5),
          systemKind(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${safari}`, 5),
          systemKind(`Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ${safari}`, 0),
          systemKind('Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36', 5),
          systemKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36', 10),
          systemKind('Mozilla/5.0 (X11; Linux x86_64) Gecko/20100101 Firefox/146.0', 0),
        ],
        ['ios', 'ios', 'mac', 'android', 'windows', 'other'],
        'an iPad says it’s a Mac, but only it has a touch screen',
      );
    },
  },
  {
    name: 'Beta: an error before joining is counted by its message, three a page at most; a tester’s is recorded with where, on what and in which game',
    run: async () => {
      const page = globalThis as unknown as { window: { location?: unknown } };
      const real = page.window.location;
      Object.defineProperty(page.window, 'location', { value: { hash: '#/daily/world/2026-12-23', origin: 'https://earthquiz.org' }, configurable: true, writable: true });
      try {
        // On an older text: nothing at all is sent until they accept the new one.
        joined();
        saveBeta({ ...loadBeta(), termsVersion: BETA_TERMS_VERSION - 1 });
        same(await asking(() => recordError(new Error('older text'))), [], 'a tester who hasn’t accepted the changed text');
        // Not in the beta.
        saveBeta(undefined);
        const asked = await asking(() => ['one', 'two', 'two', 'three', 'four'].forEach((what) => recordError(new TypeError(what))));
        same(asked.map((a) => [a.path, a.body, a.key]), ['one', 'two', 'three'].map((what) => ['POST /api/early-error', { message: `TypeError: ${what}` }, null]), 'the message alone, with no key, each once and three at most');
        same(readQueue(), [], 'and nothing is kept');
        // A tester, in the Daily.
        joined();
        noteRoundStart();
        recordInRound({ roundId: 'e-1', mode: 'daily', scope: 'world', questions: 5, answered: 1, asking: 'location' });
        const fault = Object.assign(new Error('in a round'), { stack: 'at https://earthquiz.org/assets/App-x1.js:1:2' });
        const errors = (): ErrorEvent[] => readQueue().filter((e): e is ErrorEvent => e.kind === 'error');
        same(await asking(() => recordError(fault)), [], 'kept to be sent with the rest, and never counted as someone who hasn’t joined');
        const [error] = errors();
        same([error.message, error.screen, error.where, error.mode, error.asking, 'offline' in error], ['Error: in a round', '#/daily/world', 'App-x1.js:1:2', 'daily', 'location', false], 'where, and in which game');
        check(['ios', 'android', 'mac', 'windows', 'other'].includes(String(error.system)), `a kind of system (${error.system})`);
        noteRoundAway();
        recordError(new Error('after the round'));
        check(!('mode' in errors()[1]) && !('asking' in errors()[1]) && !('where' in errors()[1]) === (errors()[1].where === undefined), 'no round on screen: no game');
      } finally {
        Object.defineProperty(page.window, 'location', { value: real, configurable: true, writable: true });
      }
    },
  },
  {
    name: 'Beta: device class from the screen size (phone under 600 px on the short side, small one like an iPhone SE, tablet if touch, else computer)',
    run: () => {
      same(deviceClass(375, 667, true), 'small', 'iPhone SE');
      same(deviceClass(667, 375, true), 'small', 'on its side');
      same(deviceClass(320, 720, true), 'small', 'a narrow one');
      same(deviceClass(375, 812, true), 'phone', 'iPhone 13 mini: the width of an SE, but taller');
      same(deviceClass(360, 780, true), 'phone', 'most Android phones');
      same(deviceClass(390, 844, true), 'phone', 'iPhone');
      same(deviceClass(820, 1180, true), 'tablet', 'iPad');
      same(deviceClass(1440, 900, false), 'desktop', 'laptop');
      same(deviceClass(1024, 768, false), 'desktop', 'small laptop, no touch');
    },
  },
  {
    name: 'Beta: status from the store — not asked, joined, or joined on an older text',
    run: () => {
      same(betaStatus(undefined), 'unasked', 'absent');
      same(betaStatus(sanitizeBeta({ declined: true })), 'unasked', 'declined before 10 Dec 2026, when that let people play: asked again');
      same(betaStatus({ key: KEY, playerId: '1', termsVersion: 1 }, 1), 'joined', 'current');
      same(betaStatus({ key: KEY, playerId: '1', termsVersion: 1 }, 2), 'outdated', 'text bumped');
      // Joining silently from a link ended on 10 Dec 2026: one the server never answered is asked instead.
      same(sanitizeBeta({ key: KEY, name: 'Amber Heron 27', joinedVia: 'deeplink', nameUnchosen: true }), undefined, 'a link join never finished: not asked yet');
      check(sanitizeBeta({ key: KEY, playerId: '1', termsVersion: 1, joinedVia: 'deeplink', nameUnchosen: true })?.nameUnchosen === true, 'one that did still picks a name');
      same(
        alreadyPosted(new ApiError('already_posted', 409, 'Posted', { error: 'already_posted', message: 'Posted', result: { score: 40, max: 50 } })),
        { score: 40, max: 50 },
        '409 already_posted carries the first result',
      );
      same(alreadyPosted(new ApiError('wrong_day', 409, 'No')), null, 'other 409s carry none');
      check(changesSince(0, 1).length > 0, 'version 1 has a what-changed line');
      same(changesSince(1, 1), [], 'nothing new since the current version');
      check(changesSince(1).length > 0, 'someone on the last version is told what changed');
    },
  },
  {
    name: 'Beta: a v3 store from before the beta still loads; the beta field is sanitised, and Export/Import carries it',
    run: () => {
      freshStorage();
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 120 }));
      const old = loadStore();
      same(old.xp, 75, 'old store loads (120 old-curve XP: level 1, 60% through, kept on the new curve)');
      same(old.beta, undefined, 'no beta: not asked yet');
      saveBeta({ key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 1, acceptedAt: '2026-12-08T00:00:00Z' });
      const file = exportProgress();
      check(file.includes(KEY), 'the export holds the device key');
      const parsed = parseProgressFile(file);
      check(parsed.ok && parsed.store.beta?.key === KEY && parsed.store.beta.playerId === '42', 'import reads it back');
      // Junk is dropped: a key of the wrong shape, unknown fields.
      const junk = parseProgressFile(JSON.stringify({ app: 'geofusion', version: 3, scopes: {}, beta: { key: 'short', playerId: '1', extra: 1 } }));
      check(junk.ok && junk.store.beta === undefined, 'a bad key is dropped');
    },
  },
  {
    name: 'COR-2: Import keeps the device key when the file has none, and asks before replacing a different key',
    run: () => {
      const joined = (key: string, name: string) => ({ key, playerId: name === 'Device' ? '1' : '2', name, nameKind: 'madeup' as const, termsVersion: 1, acceptedAt: '2026-12-08T00:00:00Z' });
      const fileWith = (beta?: ReturnType<typeof joined>): string =>
        JSON.stringify({ app: 'earthquiz', version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 500, xpCurve: 2, ...(beta ? { beta } : {}) });
      const OTHER = 'B'.repeat(43);
      // A file with no key: the progress comes in, the device stays joined.
      freshStorage();
      saveBeta(joined(KEY, 'Device'));
      const plain = importProgress(fileWith());
      check(plain.ok, 'a file with no key imports');
      same(loadStore().xp, 500, 'progress replaced');
      same(loadBeta()?.key, KEY, 'device key kept');
      // A file with another key: nothing is written until the tester chooses.
      freshStorage();
      saveBeta(joined(KEY, 'Device'));
      const before = localStorage.getItem(STORE_KEY);
      const asked = importProgress(fileWith(joined(OTHER, 'File')));
      check(!asked.ok && asked.clash?.device.name === 'Device' && asked.clash.file.name === 'File', 'the clash is reported with both names');
      same(localStorage.getItem(STORE_KEY), before, 'nothing written yet');
      check(importProgress(fileWith(joined(OTHER, 'File')), 'device').ok, 'keep this device');
      same([loadStore().xp, loadBeta()?.key], [500, KEY], 'progress from the file, key from the device');
      freshStorage();
      saveBeta(joined(KEY, 'Device'));
      check(importProgress(fileWith(joined(OTHER, 'File')), 'file').ok, 'use the file');
      same([loadStore().xp, loadBeta()?.key], [500, OTHER], 'progress and key from the file');
      // Not joined here: the file's key comes in without a question, as before.
      freshStorage();
      check(importProgress(fileWith(joined(OTHER, 'File'))).ok, 'no key on the device');
      same(loadBeta()?.key, OTHER, 'the file moves the account to this device');
      // A backup of this very account, from before a new name and a newer text: neither is put back.
      freshStorage();
      saveBeta({ ...joined(KEY, 'Device'), name: 'Newer', termsVersion: 2 });
      check(importProgress(fileWith({ ...joined(KEY, 'Device'), name: 'Older' })).ok, 'the same account: no question');
      same([loadStore().xp, loadBeta()?.name, loadBeta()?.termsVersion], [500, 'Newer', 2], 'the progress comes in; the account stays as it is here');
    },
  },
  {
    name: 'A backup from another account, under the name in it: the tester gets that name, and never loses their own account (WM, 17 Dec 2026)',
    run: async () => {
      const OTHER = 'B'.repeat(43);
      const account = (key: string, playerId: string, name: string) => ({ key, playerId, name, nameKind: 'own' as const, termsVersion: 1, acceptedAt: '2026-12-08T00:00:00Z' });
      const file = { ...account(OTHER, '2', 'File'), nameUnchosen: true as const };
      const text = JSON.stringify({ app: 'earthquiz', version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 500, xpCurve: 2, beta: file });
      const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      const real = globalThis.fetch;
      /** Imports with a server that answers `me` and `rename` so. Returns what was asked, and what it threw. */
      const bring = async (me: () => Response, rename = (): Response => answer(500, {})): Promise<[string[], string]> => {
        freshStorage();
        saveBeta(account(KEY, '1', 'Device'));
        const asked: string[] = [];
        globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
          const own = new Headers(init?.headers).get('Authorization') === `Device ${KEY}`;
          asked.push(`${init?.method} ${String(path)} as ${own ? 'this device' : 'the file'}`);
          return init?.method === 'PATCH' ? rename() : me();
        }) as typeof fetch;
        try {
          await importWithItsName(text, file);
          return [asked, ''];
        } catch (error) {
          return [asked, error instanceof ApiError ? error.code : String(error)];
        } finally {
          globalThis.fetch = real;
        }
      };
      const now = () => [loadStore().xp, loadBeta()?.key === KEY ? 'this device' : 'the file', loadBeta()?.name, loadBeta()?.nameUnchosen ?? false];
      const gone = () => answer(401, { error: 'not_joined', message: 'Not in the beta.' });

      // One copy plays: the account isn't only asked about, it is taken (POST /api/beta/claim), and this copy holds its count.
      same(await bring(() => answer(200, { playerId: '2', name: 'File Now', nameKind: 'own', termsVersion: 2, moves: 4 })), [['POST /api/beta/claim as the file'], ''], 'the server has the file’s account');
      same([...now(), loadBeta()?.termsVersion, loadBeta()?.moves], [500, 'the file', 'File Now', false, 2, 4], 'the account moves here as the server has it now, with nothing left to choose');

      same(
        await bring(gone, () => answer(200, { playerId: '1', name: 'File', nameKind: 'own', termsVersion: 1 })),
        [['POST /api/beta/claim as the file', 'PATCH /api/player as this device'], ''],
        'the file’s account has gone',
      );
      same([...now(), loadBeta()?.playerId], [500, 'this device', 'File', false, '1'], 'this device’s account stays, under the file’s name');

      same((await bring(gone, () => answer(429, { error: 'rate_limited', message: 'Once a day.' })))[1], 'rate_limited', 'the name is refused');
      same(now(), [0, 'this device', 'Device', false], 'then nothing has changed');
      const offline = (): Response => {
        throw new TypeError('no connection');
      };
      same((await bring(offline))[1], 'offline', 'no connection');
      same(now(), [0, 'this device', 'Device', false], 'nor then');
    },
  },
  {
    name: 'Opening EarthQuiz: whether the account is still there is asked only on a day nothing has been saved here',
    run: () => {
      const at = Date.parse('2026-12-19T00:30:00Z');
      const beta = { key: 'A'.repeat(43), playerId: '1', name: 'Device', nameKind: 'own', termsVersion: 2, acceptedAt: '2026-12-08T00:00:00Z' };
      const due = (savedAt: string, joined = true): boolean => {
        localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, savedAt, scopes: { world: {}, china: {} }, xp: 1, xpCurve: 2, ...(joined ? { beta } : {}) }));
        return accountCheckDue(at);
      };
      same([due('2026-11-01T09:00:00Z'), due('2026-12-18T23:59:00Z'), due('2026-12-19T00:01:00Z')], [true, true, false], 'weeks ago, yesterday (UTC), today');
      same(due('2026-11-01T09:00:00Z', false), false, 'not in the beta: nothing to ask');
      localStorage.clear();
      same(accountCheckDue(at), false, 'a first visit');
    },
  },
  {
    // WM, 27 Dec 2026: Safari and the app on the Home Screen had the same player after an import, and couldn't be told apart.
    name: 'One copy plays: a copy sends the count it holds with its own key only; told its account has moved, it sends nothing more until it takes the account back',
    run: async () => {
      const OTHER = 'B'.repeat(43);
      const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      const account = { playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup' as const, termsVersion: BETA_TERMS_VERSION };
      const moved = { at: '2026-12-27T09:30:00.000Z', home: true };
      const real = globalThis.fetch;
      /** Runs `step` with a server that answers so. Returns each call as "METHOD path [count sent]", and what it threw. */
      const withServer = async (server: (path: string, method: string) => Response, step: () => Promise<unknown>): Promise<[string[], string]> => {
        const asked: string[] = [];
        globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
          const sent = new Headers(init?.headers).get(MOVE_HEADER);
          asked.push(`${init?.method ?? 'GET'} ${String(path)}${sent === null ? '' : ` [${sent}]`}`);
          return server(String(path), init?.method ?? 'GET');
        }) as typeof fetch;
        try {
          await step();
          return [asked, ''];
        } catch (error) {
          return [asked, error instanceof ApiError ? error.code : String(error)];
        } finally {
          globalThis.fetch = real;
        }
      };
      const ok = (): Response => answer(200, account);

      // A copy that has never been told a count sends none; one that holds a count sends it, with its own key only.
      joined();
      same((await withServer(ok, () => api.me(KEY)))[0], ['GET /api/beta/me'], 'no count held: none sent');
      saveBeta({ ...loadBeta()!, moves: 3 });
      same((await withServer(ok, () => api.me(KEY)))[0], ['GET /api/beta/me [3]'], 'the count this copy holds');
      same((await withServer(ok, () => api.me(OTHER)))[0], ['GET /api/beta/me'], 'never with another account’s key (a file’s, or the one a device left behind)');

      // What a copy knows of the moves is its own: never in an exported file, and never taken from one.
      saveBeta({ ...loadBeta()!, moved, exported: true });
      same([loadBeta()?.moves, loadBeta()?.moved, loadBeta()?.exported], [3, moved, true], 'kept on this device');
      const exported = JSON.parse(exportProgress()) as { beta: Record<string, unknown> };
      same([exported.beta.key, 'moves' in exported.beta, 'moved' in exported.beta, 'exported' in exported.beta], [KEY, false, false, false], 'an export holds the key and none of them');
      const planted = parseProgressFile(JSON.stringify({ ...exported, beta: { ...exported.beta, moves: 9, moved, exported: true } }));
      check(planted.ok && planted.store.beta?.moves === undefined && planted.store.beta?.moved === undefined && planted.store.beta?.exported === undefined, 'a file can’t bring them');
      same(sanitizeBeta({ ...loadBeta(), moves: -1, moved: { at: 5, home: 'yes' } })?.moved ?? sanitizeBeta({ ...loadBeta(), moves: 1.5 })?.moves ?? null, null, 'anything else in their place is dropped');

      // The server refuses a call because the account has moved: the copy notes where, and from then on sends nothing.
      joined();
      same(activeBeta()?.key, KEY, 'before: a tester whose records are sent');
      const refusal = (): Response => answer(409, { error: 'moved', message: 'Your progress has moved to another copy of EarthQuiz.', moved });
      same((await withServer(refusal, () => api.events(KEY, { events: [] })))[1], 'moved', 'refused');
      same([loadBeta()?.moved, isMoved(), betaStatus(loadBeta()), activeBeta()], [moved, true, 'joined', null], 'it knows where the account went; still joined, but nothing is sent');
      recordPress('export');
      same([readQueue(), (await withServer(ok, () => flushEvents()))[0]], [[], []], 'nothing is recorded in a copy left behind, and nothing sent');
      // A refusal for another account's key says nothing about this copy's.
      joined();
      await withServer(refusal, () => api.myLeagues(OTHER));
      same(isMoved(), false, 'another account’s refusal isn’t this copy’s');

      // As it opens (checkMembership): the answer says it has moved, or that it hasn't any more.
      joined();
      await withServer(() => answer(200, { ...account, moved }), () => checkMembership());
      same(loadBeta()?.moved, moved, 'told as it opens');
      await withServer(ok, () => checkMembership());
      same([loadBeta()?.moved ?? null, loadBeta()?.key], [null, KEY], 'the server says this copy holds it after all: it plays again');

      // "Play here instead": the copy takes the account back, with the count it holds from now on.
      saveBeta({ ...loadBeta()!, moves: 1, moved });
      same(await withServer(() => answer(200, { ...account, name: 'Zoë', nameKind: 'own', moves: 2 }), () => playHere()), [['POST /api/beta/claim [1]'], ''], 'the account is taken');
      same([loadBeta()?.moves, loadBeta()?.moved ?? null, loadBeta()?.name, activeBeta()?.key], [2, null, 'Zoë', KEY], 'this copy plays again, as the server has the account now');
      same((await withServer(ok, () => api.me(KEY)))[0], ['GET /api/beta/me [2]'], 'and sends the new count');
      // No answer: nothing changes, and the page can say so. The account gone altogether: the welcome, as anywhere.
      saveBeta({ ...loadBeta()!, moved });
      same((await withServer(() => { throw new TypeError('no connection'); }, () => playHere()))[1], 'offline', 'no connection');
      same([loadBeta()?.moves, loadBeta()?.moved], [2, moved], 'then it is still left behind');
      await withServer(() => answer(401, { error: 'not_joined', message: 'Not in the beta.' }), () => playHere());
      same(loadBeta() ?? null, null, 'an account the server no longer has: the key is dropped');

      // A copy that has exported asks about its account each time it opens, whatever was saved today.
      const at = Date.parse('2026-12-27T10:00:00Z');
      const store = (beta: object) => localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, savedAt: '2026-12-27T09:59:00Z', scopes: { world: {}, china: {} }, beta: { key: KEY, playerId: '1', termsVersion: BETA_TERMS_VERSION, ...beta } }));
      store({});
      same(accountCheckDue(at), false, 'saved today, never exported: not asked again');
      store({ exported: true });
      same(accountCheckDue(at), true, 'exported: asked each time it opens');
    },
  },
  {
    name: 'One copy plays: the words say where to play, with the day the account moved and how far this copy’s progress goes',
    run: () => {
      const now = new Date(2026, 11, 28);
      same([dayWords(new Date(2026, 11, 27, 9).toISOString(), now), dayWords(new Date(2025, 11, 27, 9).toISOString(), now)], ['27 December', '27 December 2025'], 'the day, with the year when it isn’t this one');
      same([dayWords('', now), dayWords(undefined, now), dayWords('soon', now)], [null, null, null], 'no day that can be read: none said');
      const round = (at: string) => ({ at, scope: 'world' as const, mode: 'classic' as const, score: 1, xp: 0 });
      const daily = (completedAt: string) => ({ completedAt }) as unknown as NonNullable<ReturnType<typeof loadStore>['dailies']>[string];
      same(lastPlayed({ history: [round('2026-12-20T10:00:00Z'), round('2026-12-24T10:00:00Z')], dailies: { 'world:2026-12-25': daily('2026-12-25T08:00:00Z') } }), '2026-12-25T08:00:00Z', 'the last game or Daily finished here');
      same(lastPlayed({}), undefined, 'never played here');

      const home = movedWords(true, '27 December', '25 December');
      same(
        [home.title, home.line],
        ['You now play from your Home Screen', 'Your progress moved to the EarthQuiz app there on 27 December. Open it from your Home Screen to play.'],
        'into the app on this device’s Home Screen',
      );
      same(home.insteadAbout, 'Only if the app is no longer on your Home Screen. This copy has your progress up to 25 December.', 'the way back, and what it brings');
      const other = movedWords(false, '27 December', null);
      same([other.title, other.line], ['Your progress has moved', 'It moved to another browser or device on 27 December. Open EarthQuiz there to play.'], 'anywhere else');
      same(other.insteadAbout, 'Only if you can no longer play there.', 'nothing played here: no day to give');
      // The question before taking the account back: what this copy has, and what it hasn't.
      same(home.ask[0], 'This copy has your progress up to 25 December. Anything you’ve done since then in the Home Screen app isn’t here.', 'the question, with how far this copy goes');
      same(other.ask[0], 'Anything you’ve done where you play now isn’t here.', 'nothing played here: no “since then”');
      same(movedWords(true, '27 December', null).ask[0], 'Anything you’ve done in the Home Screen app isn’t here.', 'the same, for the Home Screen');
      same(movedWords(true, null, null).line, 'Your progress moved to the EarthQuiz app there. Open it from your Home Screen to play.', 'no day known: none said');
      // Nothing about a player's data says "I" or "me" (WM, 17 Dec 2026).
      const all = [true, false].flatMap((toHome) => {
        const said = movedWords(toHome, '27 December', '25 December');
        return [said.title, said.line, said.insteadAbout, ...said.ask, said.whereLeague, said.joined, ...importedWords(toHome).lines];
      });
      check(all.every((line) => !/\b(I|me|my|we|our)\b/.test(line)), 'impersonal throughout');
      same(importedWords(true).lines[0], 'From now on, play EarthQuiz here, from your Home Screen.', 'the copy that imported, on a Home Screen');
      same(importedWords(false).lines[0], 'From now on, play EarthQuiz here.', 'and in a browser');
    },
  },
  {
    name: 'A backup chosen on the welcome: its account moves here and nobody signs up; if it has gone, the file comes in on joining (WM, 18 Dec 2026)',
    run: async () => {
      const OTHER = 'B'.repeat(43);
      const file = { key: OTHER, playerId: '2', name: 'File', nameKind: 'own' as const, termsVersion: 1, acceptedAt: '2026-12-08T00:00:00Z' };
      const fileWith = (beta?: typeof file): string =>
        JSON.stringify({ app: 'earthquiz', version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 500, xpCurve: 2, ...(beta ? { beta } : {}) });
      const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      const real = globalThis.fetch;
      /** Imports with nobody joined here, and a server that answers so. Returns what was asked, and the outcome (or what it threw). */
      const bring = async (text: string, server: (method: string) => Response): Promise<[string[], unknown]> => {
        const asked: string[] = [];
        globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
          const from = new Headers(init?.headers).get('Authorization') === `Device ${OTHER}` ? 'the file' : 'a new key';
          asked.push(`${init?.method} ${String(path)} as ${from}`);
          return server(init?.method ?? 'GET');
        }) as typeof fetch;
        try {
          return [asked, await importOnWelcome(text)];
        } catch (error) {
          return [asked, error instanceof ApiError ? error.code : String(error)];
        } finally {
          globalThis.fetch = real;
        }
      };
      const gone = () => answer(401, { error: 'not_joined', message: 'Not in the beta.' });

      // The server has the account: it's on this device as the server has it now, and no join was sent.
      freshStorage();
      same(
        await bring(fileWith(file), () => answer(200, { playerId: '2', name: 'File Now', nameKind: 'own', termsVersion: 2, moves: 1 })),
        [['POST /api/beta/claim as the file'], { state: 'moved' }],
        'the file’s account is taken (one copy plays), and nothing else is asked',
      );
      same([loadStore().xp, loadBeta()?.key, loadBeta()?.playerId, loadBeta()?.name, loadBeta()?.termsVersion], [500, OTHER, '2', 'File Now', 2], 'the account and the progress are here');
      same(loadBeta()?.moves, 1, 'with the count of its moves that this copy now holds');

      // The account has gone: nothing is written; they join, and the file comes in under the new account.
      freshStorage();
      same(await bring(fileWith(file), gone), [['POST /api/beta/claim as the file'], { state: 'join', name: 'File' }], 'the account has gone: its name is offered');
      same([loadStore().xp, loadBeta() ?? null], [0, null], 'nothing written before joining');
      globalThis.fetch = (async () => answer(200, { playerId: '7', name: 'File', nameKind: 'own', termsVersion: BETA_TERMS_VERSION })) as typeof fetch;
      try {
        await joinBeta({ name: 'File', kind: 'own' }, fileWith(file));
      } finally {
        globalThis.fetch = real;
      }
      check(loadBeta()?.key !== OTHER && loadBeta()?.playerId === '7', 'joined as a new account, not the one that has gone');
      same([loadStore().xp, loadBeta()?.name], [500, 'File'], 'with the file’s progress');

      // A file with no account in it: nothing to ask the server.
      freshStorage();
      same(await bring(fileWith(), gone), [[], { state: 'join' }], 'no key in the file');
      // Not one of ours, or no connection: says so, and nothing is written.
      same(await bring('{}', gone), [[], { state: 'invalid', error: 'That isn’t an EarthQuiz progress file.' }], 'not a progress file');
      const offline = (): Response => {
        throw new TypeError('no connection');
      };
      same((await bring(fileWith(file), offline))[1], 'offline', 'no connection');
      same([loadStore().xp, loadBeta() ?? null], [0, null], 'then nothing has changed');
    },
  },
  {
    name: 'Settings: a file for another account the server has moves the device to it, with the leagues of both, and deletes the one left behind (WM, 18 Dec 2026)',
    run: async () => {
      const OTHER = 'B'.repeat(43);
      const account = (key: string, playerId: string, name: string) => ({ key, playerId, name, nameKind: 'own' as const, termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T00:00:00Z' });
      const file = account(OTHER, '2', 'File');
      const text = JSON.stringify({ app: 'earthquiz', version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 500, xpCurve: 2, beta: file });
      const me = { playerId: '2', name: 'File Now', nameKind: 'own' as const, termsVersion: BETA_TERMS_VERSION };
      const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
      const league = (code: string) => ({ code, name: `League ${code}`, members: 3 });
      const real = globalThis.fetch;
      type Server = {
        device: string[]; file: string[]; unnamed?: boolean; rename?: () => Response; join?: (code: string, deleted: boolean) => Response; leave?: () => Response; leagues?: (who: string) => Response | null;
        claim?: () => Response;
      };
      /** Each time an account was taken (POST /api/beta/claim): whose, and after how many other calls. */
      let claims: string[] = [];
      /** Switches with a server that has these leagues for each account. Returns what was asked, in order, and the outcome (or what it threw). */
      const move = async (server: Server): Promise<[string[], unknown]> => {
        freshStorage();
        saveBeta(account(KEY, '1', 'Device'));
        claims = [];
        const asked: string[] = [];
        let deleted = false;
        globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
          const who = new Headers(init?.headers).get('Authorization') === `Device ${KEY}` ? 'device' : 'file';
          const method = init?.method ?? 'GET';
          const code = init?.body ? (JSON.parse(String(init.body)) as { code?: string }).code : undefined;
          // One copy plays: the file's account is taken first, before anything is written or asked (checked below).
          if (String(path) === '/api/beta/claim') {
            claims.push(`${who}, after ${asked.length} other calls`);
            return server.claim?.() ?? answer(200, { ...me, ...(server.unnamed ? { name: '' } : {}), moves: 2 });
          }
          asked.push(`${method} ${String(path)}${code ? ` ${code}` : ''} as the ${who}`);
          if (String(path) === '/api/leagues/me') return server.leagues?.(who) ?? answer(200, { leagues: server[who].map(league) });
          if (String(path) === '/api/league/join') return server.join?.(code!, deleted) ?? answer(200, { ...league(code!), players: [], daily: {}, week: {} });
          if (String(path) === '/api/beta/me') return answer(200, { playerId: '1', name: 'Device', nameKind: 'own', termsVersion: BETA_TERMS_VERSION });
          if (method === 'PATCH') return server.rename?.() ?? answer(200, { ...me, name: (JSON.parse(String(init?.body)) as { name: string }).name });
          if (method === 'DELETE') {
            const response = server.leave?.() ?? answer(200, { deleted: true });
            deleted = response.ok;
            return response;
          }
          return answer(404, { error: 'not_found', message: 'Not found.' });
        }) as typeof fetch;
        try {
          return [asked, await switchToFileAccount(text, file, server.unnamed ? { ...me, name: '' } : me)];
        } catch (error) {
          return [asked, error instanceof ApiError ? error.code : String(error)];
        } finally {
          globalThis.fetch = real;
        }
      };
      const now = () => [loadStore().xp, loadBeta()?.key === KEY ? 'the device' : 'the file', loadBeta()?.name, loadBeta()?.leftBehind === KEY ? 'still to finish' : 'finished'];
      const lists = ['GET /api/leagues/me as the device', 'GET /api/leagues/me as the file'];

      // The device moves; the file's account joins what it isn't in yet; then the old account goes.
      const [asked, result] = await move({ device: ['AAA111', 'BBB222'], file: ['BBB222', 'CCC333'] });
      same(asked, [...lists, 'POST /api/league/join AAA111 as the file', 'DELETE /api/player as the device'], 'the one league is joined, and only then is the old account deleted');
      same([result, now()], [{ missed: [], pending: false }, [500, 'the file', 'File Now', 'finished']], 'the device is on the file’s account, as the server has it now');
      check(!exportProgress().includes(KEY), 'and the old key is nowhere in an export');
      same([claims, loadBeta()?.moves], [['file, after 0 other calls'], 2], 'the file’s account was taken first, once, and this copy holds its count');
      // It can't be taken (no answer, or gone in the moment since it was asked about): nothing is written, nothing else asked.
      const refusedClaim = await move({ device: ['AAA111'], file: [], claim: () => answer(500, { error: 'server_error', message: 'No.' }) });
      same([refusedClaim, now()], [[[], 'server_error'], [0, 'the device', 'Device', 'finished']], 'not taken: the device is as it was');
      const goneClaim = await move({ device: ['AAA111'], file: [], claim: () => answer(401, { error: 'not_joined', message: 'Gone.' }) });
      same([goneClaim, now()], [[[], 'not_joined'], [0, 'the device', 'Device', 'finished']], 'gone meanwhile: the same');

      // The file's account has no name yet (WM, 20 Dec 2026: none is chosen on joining): a league shows one, so it takes
      // the name those leagues know the player by, before joining them. With no league to carry over, it stays as it is.
      const naming = ['GET /api/beta/me as the device', 'PATCH /api/player as the file'];
      const [named, namedResult] = await move({ device: ['AAA111'], file: [], unnamed: true });
      same(named, [lists[0], ...naming, lists[1], 'POST /api/league/join AAA111 as the file', 'DELETE /api/player as the device'], 'named first, then joined');
      same([namedResult, now()], [{ missed: [], pending: false }, [500, 'the file', 'Device', 'finished']], 'under the name the league knew');
      same((await move({ device: [], file: [], unnamed: true }))[0], [lists[0], 'DELETE /api/player as the device'], 'no league: no name is taken');
      same(now()[2], '', 'and it has none still');
      // The name isn't taken (the rules have changed since): the leagues are missed, and the rest still goes ahead.
      const needed = (): Response => answer(409, { error: 'name_needed', message: 'Choose a player name first.' });
      const [, unnamedResult] = await move({ device: ['AAA111'], file: [], unnamed: true, rename: () => answer(422, { error: 'name_rejected', message: 'Please choose a different name.' }), join: needed });
      same([unnamedResult, now()], [{ missed: ['League AAA111'], pending: false }, [500, 'the file', '', 'finished']], 'the league is named as missed');

      // As many leagues as it may be in, or a league that has gone: named, and everything else goes ahead.
      const refuse = (code: string) => (code === 'AAA111' ? answer(409, { error: 'too_many_leagues', message: 'At most 10.' }) : null);
      same((await move({ device: ['AAA111', 'BBB222'], file: [], join: (code) => refuse(code) ?? answer(200, {}) }))[1], { missed: ['League AAA111'], pending: false }, 'a league it can’t join is named');
      same(now().slice(1), ['the file', 'File Now', 'finished'], 'and the device has still moved');

      // A full league the old account is in: joined once that account, and its place, have gone.
      const full = await move({ device: ['FULL50'], file: [], join: (_code, deleted) => (deleted ? answer(200, {}) : answer(409, { error: 'league_full', message: 'Full.' })) });
      same(full[0].slice(2), ['POST /api/league/join FULL50 as the file', 'DELETE /api/player as the device', 'POST /api/league/join FULL50 as the file'], 'tried again after the delete');
      same(full[1], { missed: [], pending: false }, 'and joined');

      // The delete fails: the device has moved, and the rest waits. The next time, it's finished, and a league already joined is left alone.
      const broken = await move({ device: ['AAA111'], file: [], leave: () => answer(500, { error: 'server_error', message: 'No.' }) });
      same([broken[1], now()], [{ missed: [], pending: true }, [500, 'the file', 'File Now', 'still to finish']], 'the delete failed: still to finish');
      check(!exportProgress().includes(KEY), 'an export made meanwhile doesn’t hold the old key');
      const again: string[] = [];
      globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
        again.push(`${init?.method ?? 'GET'} ${String(path)} as the ${new Headers(init?.headers).get('Authorization') === `Device ${KEY}` ? 'device' : 'file'}`);
        return String(path) === '/api/leagues/me' ? answer(200, { leagues: [league('AAA111')] }) : answer(200, { deleted: true });
      }) as typeof fetch;
      try {
        same(await finishSwitch(), [], 'finished the next time');
      } finally {
        globalThis.fetch = real;
      }
      same([again, now()[3]], [[...lists, 'DELETE /api/player as the device'], 'finished'], 'nothing joined twice, and the old account is deleted');
      same(await finishSwitch(), null, 'then there is nothing left to finish');

      // No connection once the device has moved: the same, with nothing deleted yet.
      const offline = await move({ device: [], file: [], leagues: () => { throw new TypeError('no connection'); } });
      same([offline[1], now()], [{ missed: [], pending: true }, [500, 'the file', 'File Now', 'still to finish']], 'no connection: still to finish');
      check(!offline[0].some((line) => line.startsWith('DELETE')), 'and nothing deleted');
      // The old account has an older data policy that nobody can accept for it now: nothing to carry over, and it's still deleted.
      const outdated = await move({ device: ['AAA111'], file: [], leagues: (who) => (who === 'device' ? answer(403, { error: 'terms_outdated', message: 'Accept first.' }) : null) });
      same([outdated[0], outdated[1]], [['GET /api/leagues/me as the device', 'DELETE /api/player as the device'], { missed: [], pending: false }], 'an old account that can’t be read is deleted all the same');
      // An already-deleted old account, and a file that names one to delete: nothing happens to anyone.
      same((await move({ device: [], file: [], leagues: (who) => (who === 'device' ? answer(401, { error: 'not_joined', message: 'Gone.' }) : null), leave: () => answer(401, { error: 'not_joined', message: 'Gone.' }) }))[1], { missed: [], pending: false }, 'already gone counts as finished');
      const planted = parseProgressFile(JSON.stringify({ ...JSON.parse(text), beta: { ...file, leftBehind: KEY } }));
      check(planted.ok && planted.store.beta?.leftBehind === undefined, 'a file can’t name an account to delete');

      // A file with less progress than this device says so; one with as much or more doesn't.
      freshStorage();
      importProgress(JSON.stringify({ app: 'earthquiz', version: 3, savedAt: '2026-12-01T00:00:00Z', scopes: { world: {}, china: {} }, xp: 1250, xpCurve: 2 }));
      same(lessProgressNote(text), 'This device has more progress than this file (1,250 XP here, 500 XP in the file).', 'less in the file');
      freshStorage();
      same(lessProgressNote(text), null, 'more in the file');
      same(lessProgressNote('{}'), null, 'not a progress file: the import says so');
    },
  },
  {
    name: 'COR-5: a Daily keeps the data version it was played with, and its post sends that and the unit ids',
    run: () => {
      freshStorage();
      const record = {
        scope: 'world' as const, day: '2026-12-14', number: 1, dimensions: ['capital' as const], unitIds: ['FRA'], scores: [5000], max: 5000,
        completedAt: '2026-12-14T08:00:00.000Z', answers: [{ dimension: 'capital' as const, input: { text: 'Paris' }, hintUsed: false, seconds: 12 }],
        dataVersion: '0123456789abcdef',
      };
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, savedAt: '2026-12-14T00:00:00Z', scopes: { world: {}, china: {} }, dailies: { 'world:2026-12-14': record } }));
      const kept = loadStore().dailies?.['world:2026-12-14'];
      same(kept?.dataVersion, '0123456789abcdef', 'kept through a reload');
      same(dailyPostBody(kept!, 'fedcba9876543210', 's1'), { startId: 's1', dataVersion: '0123456789abcdef', unitIds: ['FRA'], answers: record.answers }, 'the version played with, not the one loaded now');
      const { dataVersion: _old, ...before } = record;
      same(dailyPostBody(before, 'fedcba9876543210', null).dataVersion, 'fedcba9876543210', 'a Daily played before this was kept: the version loaded now');
    },
  },
  {
    name: 'Beta: a Daily record keeps its answers as given, start id and posted result through a reload',
    run: () => {
      freshStorage();
      const answers = [
        { dimension: 'location', input: { point: [2.35, 48.86] }, hintUsed: false, seconds: 7.25 },
        { dimension: 'population', input: { number: 67000000 }, hintUsed: true, seconds: 12 },
        { dimension: 'bogus', input: {}, hintUsed: false, seconds: 1 },
      ];
      const post = { score: 18000, max: 25000, perQuestion: [5000, 4000, 3000, 3000, 3000], rank: 12, of: 40, beatPercent: 64 };
      localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          version: 3, scopes: { world: {}, china: {} },
          dailies: { 'world:2026-12-08': { scope: 'world', day: '2026-12-08', number: 1, dimensions: [], unitIds: [], scores: [1], max: 25000, completedAt: '2026-12-08T10:00:00Z', answers, startId: 'abc', clockFrom: 1234, post } },
        }),
      );
      const record = loadStore().dailies?.['world:2026-12-08'];
      same(record?.answers?.length, 2, 'the bad answer dropped');
      same(record?.answers?.[0].input.point, [2.35, 48.86], 'point kept');
      same(record?.answers?.[0].seconds, 7.3, 'seconds to a tenth');
      same(record?.startId, 'abc', 'start id');
      check(!('clockFrom' in (record ?? {})), 'when it began, kept for the clock by a copy of the app from before 22 Dec 2026: read by nothing, so not kept');
      same(record?.post, post, 'posted result');
    },
  },
  {
    name: 'A copy of the app too old for the server says so: for app_outdated always, and for terms_outdated when this copy takes its tester to be up to date; never for the account a device left behind',
    run: async () => {
      freshStorage();
      forgetOutdated();
      const OTHER = 'B'.repeat(43);
      const account = (termsVersion: number) => ({ key: KEY, playerId: '1', name: 'Device', nameKind: 'own' as const, termsVersion, acceptedAt: '2026-12-08T00:00:00Z', leftBehind: OTHER });
      saveBeta(account(BETA_TERMS_VERSION));
      same(
        [isOutdatedRefusal('app_outdated', null), isOutdatedRefusal('app_outdated', KEY), isOutdatedRefusal('terms_outdated', KEY), isOutdatedRefusal('terms_outdated', OTHER), isOutdatedRefusal('terms_outdated', null), isOutdatedRefusal('not_joined', KEY)],
        [true, true, true, false, false, false],
        'which refusals are about the copy',
      );
      const TERMS = 'What the beta records has changed. Please accept the new text first.';
      const real = globalThis.fetch;
      const draws: Array<string | null> = [];
      let refusal: { error: string; message: string } = { error: 'terms_outdated', message: TERMS };
      globalThis.fetch = (async (_path: unknown, init?: RequestInit) => {
        draws.push(new Headers(init?.headers).get(DRAW_HEADER));
        return new Response(JSON.stringify(refusal), { status: 403 });
      }) as typeof fetch;
      const ask = async (key: string): Promise<[string, string, boolean]> => {
        const error = await api.myLeagues(key).then(() => null, (e: unknown) => e);
        return error instanceof ApiError ? [error.code, error.message, isOutdated()] : ['no error', '', isOutdated()];
      };
      try {
        same(await ask(OTHER), ['terms_outdated', TERMS, false], 'the account left behind: the server\'s own words, and nothing said about this copy');
        same(await ask(KEY), ['terms_outdated', APP_OUTDATED_MESSAGE, true], 'this copy\'s own tester: it needs updating, in one sentence wherever the failure shows');
        forgetOutdated();
        refusal = { error: 'app_outdated', message: 'Any words.' };
        same(await ask(KEY), ['app_outdated', APP_OUTDATED_MESSAGE, true], 'the draw has moved on');
        same(draws, [String(DAILY_DRAW), String(DAILY_DRAW), String(DAILY_DRAW)], 'every call says which draw this copy plays by');
        // By this copy's own count the tester is on an older text: the welcome asks again, and nothing is sent meanwhile.
        saveBeta(account(BETA_TERMS_VERSION - 1));
        check(!isOutdatedRefusal('terms_outdated', KEY), 'a tester still to be asked: not the copy\'s doing');
      } finally {
        globalThis.fetch = real;
        forgetOutdated();
      }
    },
  },
  {
    name: 'Beta: Daily answers merge like the round — the first answer stands, the start id is kept, the clock keeps its time',
    run: () => {
      const base: SavedRound = { scope: 'world', mode: 'daily', day: '2026-12-08', questions: [], index: 1, results: [], isRetry: false };
      const a = { dimension: 'capital' as const, input: { text: 'Paris' }, hintUsed: false, seconds: 3 };
      const b = { dimension: 'capital' as const, input: { text: 'Lyon' }, hintUsed: false, seconds: 4 };
      const stored: SavedRound = { ...base, answers: [a], startId: 'S1', shownAt: 1000 };
      const incoming: SavedRound = { ...base, answers: [b, null], shownAt: 2000 };
      const merged = mergeForward(stored, incoming);
      same(merged.answers?.[0], a, 'first answer stands');
      same(merged.startId, 'S1', 'start id kept');
      same(merged.shownAt, 1000, 'same question: the earlier time');
      const ahead = mergeForward(stored, { ...incoming, index: 2, shownAt: 3000 });
      same(ahead.shownAt, 3000, 'the next question: its own time');
      same(mergeForward(null, base).answers, undefined, 'non-testers: no answers field');
    },
  },
  {
    name: 'Beta: an answer as given — a point as [lng, lat], the typed number and its value, a picked id, typed text',
    run: () => {
      const given = { text: '  Paris ', number: 1200000, point: { lat: 48.86, lng: 2.35 }, pickedId: 'CN-GD' };
      same(rawAnswer('location', given, false, 4.04).input, { point: [2.35, 48.86] }, 'location');
      same(rawAnswer('population', { ...given, text: ' 1.2m ' }, true, 4).input, { text: '1.2m', number: 1200000 }, 'population: text and number');
      same(rawAnswer('area', { ...given, text: 'lots', number: null }, true, 4).input, { text: 'lots' }, 'area: text only when unread');
      same(rawAnswer('chineseName', given, false, 4).input, { pickedId: 'CN-GD' }, 'Chinese name');
      same(rawAnswer('capital', given, false, 4).input, { text: 'Paris' }, 'capital');
      same(rawAnswer('outline', given, false, 4).input, { pickedId: 'CN-GD' }, 'outline picked');
      same(rawAnswer('outline', { ...given, pickedId: null }, false, 4).input, { text: 'Paris' }, 'outline typed');
      same(rawAnswer('capital', given, false, 4.04).seconds, 4, 'seconds to a tenth');
      same(rawAnswer('area', { ...given, text: '', number: null }, false, 1).input, {}, 'nothing given');
    },
  },
  {
    name: 'Beta: a skipped question is an answer with nothing in it, of any kind, and stays so through a reload',
    run: () => {
      freshStorage();
      const dimensions = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'] as const;
      const answers = dimensions.map((dimension) => rawAnswer(dimension, NOTHING_GIVEN, true, 2.04));
      same(answers, dimensions.map((dimension) => ({ dimension, input: {}, hintUsed: true, seconds: 2 })), 'as sent');
      const record = { scope: 'china', day: '2026-12-15', number: 8, dimensions: [], unitIds: [], scores: [0], max: 30000, completedAt: '2026-12-15T08:00:00Z', answers };
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, scopes: { world: {}, china: {} }, dailies: { 'china:2026-12-15': record } }));
      same(loadStore().dailies?.['china:2026-12-15']?.answers, answers, 'kept');
    },
  },
  {
    name: 'Beta: post wording, the week’s Monday (UTC), league codes and which days can be posted',
    run: () => {
      same(postSummary({ score: 1, max: 1, perQuestion: [], rank: 12, of: 40, beatPercent: 64 }, 'world'), 'You beat 64% of players today (World #12)', 'beat');
      same(postSummary({ score: 1, max: 1, perQuestion: [], rank: 1, of: 1, beatPercent: null }, 'china'), 'You’re the first on today’s board (中国 #1)', 'first');
      const club = { code: 'K7QX2M', name: 'Map Club', members: 2 };
      same(SENDING_TEXT.sent([club]), 'Sent to Map Club.', 'one league, by name');
      same(SENDING_TEXT.sent([club, { ...club, name: 'Office' }]), 'Sent to your leagues.', 'several');
      same(biggestFirst([club, { ...club, name: 'Office', members: 9 }]).map((l) => l.name), ['Office', 'Map Club'], 'the one with the most players first');
      check(!/\bboards?\b|leaderboard/i.test([...Object.values(boardWords(false)), JSON.stringify(LEAGUE_HELP)].join(' ')), 'public boards hidden: never mentioned');
      check(!/\bpost/i.test([...Object.values(boardWords(false)), JSON.stringify(LEAGUE_HELP), LEAGUE_SENDS, JSON.stringify(SENDING_TEXT)].join(' ')), 'nothing about posting: a score goes by itself');
      same(leagueInvite(club, 'https://earthquiz.org/#/join/K7QX2M'), 'Join my EarthQuiz league “Map Club” (code K7QX2M):\nhttps://earthquiz.org/#/join/K7QX2M', 'an invitation');
      same([boardWords(true).title, boardWords(false).title], ['Leaderboards', 'Leagues'], 'the page’s name');
      same(weekStart('2026-12-08'), '2026-12-07', 'Tuesday → Monday');
      same(weekStart('2026-12-13'), '2026-12-07', 'Sunday → the Monday before');
      same(weekStart('2026-12-07'), '2026-12-07', 'Monday');
      same(normaliseCode(' k7qx-2m9 '), 'K7QX2M', 'code');
      same(normaliseCode('k7oi-2l'), 'K70121', 'O, I and L as the server reads them (audit M-01)');
      const now = Date.parse('2026-12-08T00:30:00Z');
      check(postableDay('2026-12-08', now) && postableDay('2026-12-07', now), 'today, and yesterday in the first hour');
      check(!postableDay('2026-12-07', Date.parse('2026-12-08T01:30:00Z')), 'not yesterday after 01:00');
      check(!postableDay('2026-12-01', now), 'not an older Daily');
    },
  },
  {
    name: 'Beta: a league’s table for today — everyone in it, by marks, then the closer answers (it says so), then the quicker time (it shows); still level share a place',
    run: () => {
      const players = ['ann', 'bo', 'cy', 'di', 'ed', 'fay'].map((playerId) => ({ playerId, name: playerId }));
      const score = (playerId: string, marks: number, exact: number, seconds?: number) => ({ playerId, marks, exact, answers: [marks, 0, 0, 0, 0], ...(seconds === undefined ? {} : { seconds }) });
      // 46 marks from an exact 23,000, and 44 from 23,497: marks first, so the 46 is above.
      const world = [score('cy', 44, 22_100), score('ann', 44, 23_497), score('bo', 46, 23_000), score('ed', 0, 300)];
      const table = leagueTable({ players, today: { world, china: [] }, week: { world: [], china: [] } }, 'world', 'today');
      same(table.map((r) => [r.rank, r.name, r.marks, r.closer]), [
        [1, 'bo', 46, false],
        [2, 'ann', 44, true],
        [3, 'cy', 44, false],
        [4, 'ed', 0, false],
        [null, 'di', null, false],
        [null, 'fay', null, false],
      ], 'marks, then the exact score; a 0 has a place; those who haven’t played are last, by name');
      same(playedIn(table), 4, 'played');
      same(table.map((r) => (r.by === 'today' ? r.answers : 'week'))[0], [46, 0, 0, 0, 0], 'each answer’s marks');
      // Two perfect days, and two more level on everything.
      const timed = [score('ann', 50, 25_000, 72), score('bo', 50, 25_000, 41), score('cy', 30, 15_000, 90), score('di', 30, 15_000, 90), score('ed', 30, 15_000, 95)];
      const settled = leagueTable({ players, today: { world: [], china: timed }, week: { world: [], china: [] } }, 'china', 'today');
      same(settled.map((r) => [r.rank, r.name, r.by === 'today' ? r.seconds : null, r.closer]), [
        [1, 'bo', 41, false],
        [2, 'ann', 72, false],
        [3, 'cy', 90, false],
        [3, 'di', 90, false],
        [5, 'ed', 95, false],
        [null, 'fay', null, false],
      ], 'the quicker first; the same second shares a place');
      same(settled.map((r) => r.joint), [false, false, true, true, false, false], 'only a shared place is joint ("3=")');
      const swapped = leagueTable({ players, today: { world: [], china: [timed[3], timed[2]] }, week: { world: [], china: [] } }, 'china', 'today');
      same(swapped.slice(0, 2).map((r) => [r.rank, r.name]), [[1, 'di'], [1, 'cy']], 'level rows stay in the order they were sent, not A to Z');
      same(leagueTable({ players, today: { world, china: [] }, week: { world: [], china: [] } }, 'china', 'today').every((r) => r.marks === null), true, 'World’s scores are not 中国’s');

      same(placeLine(table, 'bo'), '1st of 4 today.', 'the place');
      same(placeLine(table, 'ann'), '2nd of 4 today. Level with cy on 44, and closer.', 'what settled it (board S3)');
      same(placeLine(table, 'cy'), '3rd of 4 today.', 'the one below doesn’t say');
      same(placeLine(settled, 'bo'), '1st of 5 today. Level with ann on 50, and quicker.', 'by the time');
      same(placeLine(settled, 'cy'), 'Joint 3rd of 5 today.', 'a shared place');
      same([placeLine(table, 'di'), placeLine(table, 'nobody')], [null, null], 'no score, no place');
      same(placeLine(leagueTable({ players, today: { world: [score('ann', 9, 4_600)], china: [] }, week: { world: [], china: [] } }, 'world', 'today'), 'ann'), 'First to finish today.', 'alone');
      const many = table.concat(table.map((r) => ({ ...r, playerId: `${r.playerId}2` })));
      same(['bo', 'di', 'fay2'].map((me) => rowsAround(many, me, 5).map((r) => r.playerId)), [['bo', 'ann', 'cy', 'ed', 'di'], ['cy', 'ed', 'di', 'fay', 'bo2'], ['ann2', 'cy2', 'ed2', 'di2', 'fay2']], 'five rows, yours among them');
      same(['2026-12-07', '2026-12-11', '2026-12-13'].map(weekLeft), ['7 days left this week', '3 days left this week', 'last day this week'], 'the week: Monday, Friday, Sunday');
      same([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd', '111th'], 'ordinals');
      same(parseHash('#/league/world/K7QX2M/welcome'), { name: 'league', scope: 'world', code: 'K7QX2M', welcome: true }, 'just joined');
      same(routeHash({ name: 'league', scope: 'world', code: 'K7QX2M', welcome: true }), '#/league/world/K7QX2M/welcome', 'its address');
    },
  },
  {
    name: 'Beta: a league’s week — the best six days of seven: the lowest falls away only once all seven are played; level weeks go to the closer answers, then the quicker total time',
    run: () => {
      const day = (marks: number, exact = marks * 500) => ({ marks, exact });
      same(weekOf([day(40), null, day(10), null, null, null, null]), { marks: 50, exact: 25_000, dropped: null }, 'two days: both count');
      same(weekOf([day(40), day(41), day(42), day(3), day(44), day(45), null]), { marks: 215, exact: 107_500, dropped: null }, 'six days: all count');
      same(weekOf([day(40), day(41), day(42), day(3), day(44), day(45), day(46)]), { marks: 258, exact: 129_000, dropped: 3 }, 'seven: the lowest goes');
      same(droppedDay([day(9, 4_700), day(9, 4_600), day(9, 4_900), day(20), day(20), day(20), day(20)]), 1, 'level on marks: the less exact of them');
      same(droppedDay([day(9), day(9), day(20), day(20), day(20), day(20), day(20)]), 1, 'level on both: the later');
      const perfect = (tenths: number) => ({ ...day(50), tenths });
      same(droppedDay([400, 410, 620, 400, 390, 400, 250].map(perfect)), 2, 'seven perfect days: the slowest, so a quick Sunday counts');
      same(droppedDay([{ ...day(9), tenths: 100 }, ...[400, 410, 620, 400, 390, 400].map(perfect)]), 0, 'the lowest score goes first, however quick');
      same(weekOf([null, null, null, null, null, null, null]), { marks: 0, exact: 0, dropped: null }, 'nothing played');
      // A seventh day never lowers a week.
      for (let seventh = 0; seventh <= 50; seventh += 5) {
        const six = [day(40), day(41), day(42), day(30), day(44), day(45)];
        check(weekOf([...six, day(seventh)]).marks >= weekOf([...six, null]).marks, `a seventh day of ${seventh}`);
      }

      const players = ['ann', 'bo', 'cy'].map((playerId) => ({ playerId, name: playerId }));
      const week = (playerId: string, marks: number, exact: number) => ({ playerId, marks, exact, days: [marks, null, null, null, null, null, null], dropped: null });
      const table = leagueTable({ players, today: { world: [], china: [] }, week: { world: [week('ann', 80, 41_000), week('bo', 80, 41_900)], china: [] } }, 'world', 'week');
      same(table.map((r) => [r.rank, r.name, r.marks, r.closer, r.by === 'week' ? r.days[0] : 'today']), [[1, 'bo', 80, true, 80], [2, 'ann', 80, false, 80], [null, 'cy', null, false, undefined]], 'the closer week first');
      same(placeLine(table, 'bo'), '1st of 2 this week. Level with ann on 80, and closer.', 'and the line about it');
      // Level on both: the quicker total time (WM, 29 Dec 2026), and the row shows it.
      const timed = leagueTable({ players, today: { world: [], china: [] }, week: { world: [], china: [{ ...week('ann', 50, 25_000), seconds: 42 }, { ...week('cy', 50, 25_000), seconds: 22 }, week('bo', 50, 25_400)] } }, 'china', 'week');
      same(timed.map((r) => [r.rank, r.joint, r.name, r.seconds]), [[1, false, 'bo', null], [2, false, 'cy', 22], [3, false, 'ann', 42]], 'closer first, then quicker');
      same([placeLine(timed, 'bo'), placeLine(timed, 'cy')], ['1st of 3 this week. Level with cy on 50, and closer.', '2nd of 3 this week. Level with ann on 50, and quicker.'], 'each says what settled it');
      // The same total too: they share the place, in the order sent.
      const level = leagueTable({ players, today: { world: [], china: [] }, week: { world: [], china: [{ ...week('cy', 50, 25_000), seconds: 30 }, { ...week('ann', 50, 25_000), seconds: 30 }, week('bo', 40, 20_300)] } }, 'china', 'week');
      same(level.map((r) => [r.rank, r.joint, r.name]), [[1, true, 'cy'], [1, true, 'ann'], [3, false, 'bo']], 'joint 1st, as sent; the next is 3rd');
      same([placeLine(level, 'cy'), placeLine(level, 'ann')], ['Joint 1st of 3 this week.', 'Joint 1st of 3 this week.'], 'neither is said to be ahead');
    },
  },
  {
    name: 'Beta: leaving wipes every geofusion* and geo-fusion* key from both storages, and nothing else',
    run: () => {
      const local = memory();
      const session = memory();
      for (const key of ['geofusion-v3', 'geofusion-beta-events', 'geofusion-spot-ledger-v1', 'geofusion-run:abc', 'geo-fusion-progress-v2-world', 'other-site']) local.setItem(key, '1');
      for (const key of ['geo-fusion-round-in-progress', 'geofusion-reloaded-at', 'keep']) session.setItem(key, '1');
      same(wipeAppStorage([local, session]), 7, 'seven removed');
      same(local.length, 1, 'one other key left');
      same(local.key(0), 'other-site', 'the other site’s key stays');
      same(session.key(0), 'keep', 'session: unrelated key stays');
    },
  },
  {
    name: 'Beta: an API call sent to a sign-in page (staging, when Cloudflare Access has run out) asks for a reload; nothing is followed',
    run: async () => {
      const real = globalThis.fetch;
      let asked: RequestInit | undefined;
      globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
        asked = init;
        return { type: 'opaqueredirect', ok: false, status: 0 } as Response;
      }) as typeof fetch;
      try {
        const error = await api.me(KEY).then(
          () => null,
          (e: unknown) => e,
        );
        check(error instanceof ApiError && error.code === 'offline' && error.message === SIGNED_OUT_MESSAGE, 'not reached, with a reload');
        same(asked?.redirect, 'manual', 'the redirect is not followed');
      } finally {
        globalThis.fetch = real;
      }
    },
  },
  {
    name: 'Beta: routes for the detail page, the boards and a league',
    run: () => {
      same(parseHash('#/beta'), { name: 'beta' }, 'detail page');
      same(parseHash('#/boards/china'), { name: 'boards', scope: 'china' }, 'boards');
      same(parseHash('#/boards'), { name: 'boards', scope: 'world' }, 'boards default');
      same(parseHash('#/league/world/K7QX2M'), { name: 'league', scope: 'world', code: 'K7QX2M' }, 'league');
      same(parseHash('#/league/world/bad'), { name: 'home', scope: 'world' }, 'bad code: Home');
      same(parseHash('#/join/k7qx2m.'), { name: 'join', scope: 'world', code: 'K7QX2M' }, 'an invitation, tidied');
      same(parseHash('#/join/bad'), { name: 'boards', scope: 'world' }, 'not a code: Leagues');
      same(parseHash('#/learn'), { name: 'learn', scope: 'world' }, 'a bare #/learn');
      same(parseHash('#/settings/china'), { name: 'settings', scope: 'china' }, 'Settings');
      same(parseHash('#/settings'), { name: 'settings', scope: 'world' }, 'a bare #/settings');
      // About EarthQuiz, read from Settings (WM, 26 Dec 2026): its address keeps the map, so its arrow leads back to the same Settings.
      same(parseHash('#/about/china'), { name: 'about', scope: 'china' }, 'About');
      same(parseHash('#/about'), { name: 'about', scope: 'world' }, 'a bare #/about');
      same(routeHash({ name: 'about', scope: 'china' }), '#/about/china', 'About’s address');
      // It takes no other address: a near miss opens what it opened before, Games.
      for (const hash of ['#/About', '#/abouts', '#/about.html', '#/learn/world/about', '#/world/about', '#/results/world/about']) check(parseHash(hash).name !== 'about', `${hash} is not About`);
      same(parseHash('#/about/xyz'), { name: 'about', scope: 'world' }, 'About, with something after it');
      same(parseHash('#/results/china/beta'), { name: 'settings', scope: 'china' }, 'an old link to the beta test’s part of Results');
      for (const hash of ['#/beta', '#/boards/china', '#/league/china/K7QX2M', '#/join/K7QX2M', '#/join/china/K7QX2M', '#/settings/china']) same(routeHash(parseHash(hash)), hash, `round trip ${hash}`);
    },
  },
];
