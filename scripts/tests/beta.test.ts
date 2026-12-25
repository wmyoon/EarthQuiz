// The closed beta's pure parts: the device key, the records-of-play queue, the beta state in the v3
// store (old stores still load; Export/Import carries it), Daily answers, and the beta's routes.
import { api, ApiError, base64url, makeDeviceKey, SIGNED_OUT_MESSAGE } from '../../src/api/client.ts';
import { APP_OUTDATED_MESSAGE, BETA_TERMS_VERSION, DAILY_DRAW, DRAW_HEADER, PlayEvent, RoundEvent } from '../../src/api/contract.ts';
import {
  BATCH_BYTES, CLOCK_CAP, CLOCK_KEY, CLOCK_TICK_MS, dailyRoundId, deviceClass, enqueue, errorText, nextBatch, noteRoundAway, noteRoundHidden, noteRoundShown, noteRoundStart, QUEUE_CAP, readQueue, recordInRound,
  recordOpen, recordRound, screenOf, tickRoundClock, withoutSent,
} from '../../src/beta/records.ts';
import { accountCheckDue } from '../../src/beta/accountCheck.ts';
import { finishSwitch, importOnWelcome, importWithItsName, joinBeta, lessProgressNote, switchToFileAccount } from '../../src/beta/membership.ts';
import { betaStatus, changesSince, wipeAppStorage } from '../../src/beta/state.ts';
import { forgetOutdated, isOutdated, isOutdatedRefusal } from '../../src/beta/outdated.ts';
import { alreadyPosted, dailyPostBody, NOTHING_GIVEN, postableDay, rawAnswer } from '../../src/beta/daily.ts';
import { biggestFirst, leagueTable, ordinal, placeLine, playedIn, rowsAround } from '../../src/beta/league.ts';
import { droppedDay, weekOf } from '../../src/engine/leagueWeek.ts';
import { normaliseCode, boardWords, LEAGUE_HELP, LEAGUE_SENDS, leagueInvite, postSummary, SENDING_TEXT, weekLeft, weekStart } from '../../src/beta/text.ts';
import { exportProgress, importProgress, loadBeta, loadStore, parseProgressFile, saveBeta, sanitizeBeta, STORE_KEY } from '../../src/store/progress.ts';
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
      const S = 1000;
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
    name: 'Beta: device class from the screen size (phone under 600 px on the short side, tablet if touch, else computer)',
    run: () => {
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

      same(await bring(() => answer(200, { playerId: '2', name: 'File Now', nameKind: 'own', termsVersion: 2 })), [['GET /api/beta/me as the file'], ''], 'the server has the file’s account');
      same([...now(), loadBeta()?.termsVersion], [500, 'the file', 'File Now', false, 2], 'the account moves here as the server has it now, with nothing left to choose');

      same(
        await bring(gone, () => answer(200, { playerId: '1', name: 'File', nameKind: 'own', termsVersion: 1 })),
        [['GET /api/beta/me as the file', 'PATCH /api/player as this device'], ''],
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
        await bring(fileWith(file), () => answer(200, { playerId: '2', name: 'File Now', nameKind: 'own', termsVersion: 2 })),
        [['GET /api/beta/me as the file'], { state: 'moved' }],
        'the file’s account is asked about, and nothing else',
      );
      same([loadStore().xp, loadBeta()?.key, loadBeta()?.playerId, loadBeta()?.name, loadBeta()?.termsVersion], [500, OTHER, '2', 'File Now', 2], 'the account and the progress are here');

      // The account has gone: nothing is written; they join, and the file comes in under the new account.
      freshStorage();
      same(await bring(fileWith(file), gone), [['GET /api/beta/me as the file'], { state: 'join', name: 'File' }], 'the account has gone: its name is offered');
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
      type Server = { device: string[]; file: string[]; unnamed?: boolean; rename?: () => Response; join?: (code: string, deleted: boolean) => Response; leave?: () => Response; leagues?: (who: string) => Response | null };
      /** Switches with a server that has these leagues for each account. Returns what was asked, in order, and the outcome (or what it threw). */
      const move = async (server: Server): Promise<[string[], unknown]> => {
        freshStorage();
        saveBeta(account(KEY, '1', 'Device'));
        const asked: string[] = [];
        let deleted = false;
        globalThis.fetch = (async (path: unknown, init?: RequestInit) => {
          const who = new Headers(init?.headers).get('Authorization') === `Device ${KEY}` ? 'device' : 'file';
          const method = init?.method ?? 'GET';
          const code = init?.body ? (JSON.parse(String(init.body)) as { code?: string }).code : undefined;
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
      // 46 marks from an exact 23,000, and 44 from 23,497 (SCORING 4.1): marks first, so the 46 is above.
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
    name: 'Beta: a league’s week — the best six days of seven: the lowest falls away only once all seven are played; level weeks go to the closer answers, never the time',
    run: () => {
      const day = (marks: number, exact = marks * 500) => ({ marks, exact });
      same(weekOf([day(40), null, day(10), null, null, null, null]), { marks: 50, exact: 25_000, dropped: null }, 'two days: both count');
      same(weekOf([day(40), day(41), day(42), day(3), day(44), day(45), null]), { marks: 215, exact: 107_500, dropped: null }, 'six days: all count');
      same(weekOf([day(40), day(41), day(42), day(3), day(44), day(45), day(46)]), { marks: 258, exact: 129_000, dropped: 3 }, 'seven: the lowest goes');
      same(droppedDay([day(9, 4_700), day(9, 4_600), day(9, 4_900), day(20), day(20), day(20), day(20)]), 1, 'level on marks: the less exact of them');
      same(droppedDay([day(9), day(9), day(20), day(20), day(20), day(20), day(20)]), 1, 'level on both: the later');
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
      same(parseHash('#/results/china/beta'), { name: 'settings', scope: 'china' }, 'an old link to the beta test’s part of Results');
      for (const hash of ['#/beta', '#/boards/china', '#/league/china/K7QX2M', '#/join/K7QX2M', '#/join/china/K7QX2M', '#/settings/china']) same(routeHash(parseHash(hash)), hash, `round trip ${hash}`);
    },
  },
];
