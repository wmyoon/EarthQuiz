// The beta API end to end in Node: real Request/Response objects through server/routes.ts, against
// the migrations applied to node:sqlite (scripts/tests/d1-shim.ts). Run by scripts/run-tests.ts.
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  ANSWER_RULES, ANSWERS_MAX, APP_OUTDATED_MESSAGE, BETA_TERMS_VERSION, DAILY_DRAW, DAILY_ORDER_FROM, DAY_EDGES, DRAW_HEADER, EARLY_ERRORS_MAX, FEEDBACK_MAX, HELP_PAGES, isPublicDay, MOVE_HEADER, MOVED_MESSAGE,
  NEXT_STEPS, PICKS_MAX,
  PRESSES, PUBLIC_BOARDS_FROM, QUESTION_NOTE_MAX, RETENTION_DAYS, SCREENS, TIME_EDGES, VISIT_COUNT_MAX, VISIT_PROBLEMS_MAX, VISIT_SCREENS_MAX,
  type AnswerCount, type DailyAnswer, type ErrorEvent, type League, type ProgressEvent, type RoundEvent, type Scope, type StartEvent, type VisitEvent,
} from '../../src/api/contract.ts';
import { isMadeUpName, madeUpName } from '../../src/api/names.ts';
import { KEPT } from '../../src/beta/kept.ts';
import type { CharacterLevel } from '../../src/engine/characters.ts';
import { CHOICE_LEVELS } from '../../src/engine/choice.ts';
import type { FlightLevel } from '../../src/engine/flight.ts';
import { regionOptions, TIERS } from '../../src/engine/pinpoint.ts';
import { OUTLINE_LEVELS } from '../../src/engine/silhouette.ts';
import type { QuizDimension } from '../../src/types.ts';
import type { AnswerKeys } from '../../server/answerKeys.ts';
import { scoreDaily } from '../../server/answerKeys.ts';
import { checkPlayerName, shownName, standInName } from '../../server/names.ts';
import { ipCounterId, LIMITS } from '../../server/rateLimit.ts';
import { handleApi, normaliseCode } from '../../server/routes.ts';
import type { Env } from '../../server/types.ts';
import { buildAnswerKeys, REGISTRY_FILES } from '../answer-keys.ts';
import { NodeD1 } from './d1-shim.ts';
import { realChina, realWorld } from './harness.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const equal = <T>(actual: T, expected: T, message: string): void => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
};

const DAY = '2026-12-08';
const NOON = Date.parse(`${DAY}T12:00:00Z`);
const bytes = (scope: Scope) => fs.readFileSync(new URL(`../../public/data/${REGISTRY_FILES[scope]}`, import.meta.url));
let keysCache: AnswerKeys | null = null;
const keys = (): AnswerKeys => (keysCache ??= buildAnswerKeys({ world: bytes('world'), china: bytes('china') }, '2026-12-01', '2026-12-31', 'test'));

type Reply = { status: number; body: Record<string, unknown>; headers: Headers };
type CallOptions = { key?: string | null; body?: unknown; raw?: string; ip?: string; headers?: Record<string, string> };

/**
 * One API, one in-memory database, and a clock the test moves. The public boards are open unless a test says not.
 * `draw`: the rules of the Daily's draw the server plays by, where a test wants them ahead of the app's.
 */
const harness = (withDb = true, publicBoardsFrom: string | null | undefined = '2026-11-30', draw?: number) => {
  const db = NodeD1.migrated();
  let now = NOON;
  const env: Env = withDb ? { DB: db, IP_HASH_SECRET: 'test-secret' } : {};
  let ipCount = 0;
  const call = async (method: string, route: string, options: CallOptions = {}): Promise<Reply> => {
    const headers: Record<string, string> = { 'CF-Connecting-IP': options.ip ?? `198.51.100.${(ipCount += 1) % 250}`, ...options.headers };
    if (options.key) headers.Authorization = `Device ${options.key}`;
    if (options.body !== undefined || options.raw !== undefined) headers['Content-Type'] = 'application/json';
    const request = new Request(`https://geofusion.pages.dev/api/${route}`, {
      method,
      headers,
      body: options.raw ?? (options.body !== undefined ? JSON.stringify(options.body) : undefined),
    });
    const response = await handleApi(request, env, { keys: keys(), now: () => now, publicBoardsFrom, draw });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : {}, headers: response.headers };
  };
  const newKey = () => randomBytes(32).toString('base64url');
  const join = async (name = madeUpName(), nameKind: 'madeup' | 'own' = 'madeup') => {
    const key = newKey();
    const reply = await call('POST', 'beta/join', { key, body: { name, nameKind, termsVersion: BETA_TERMS_VERSION } });
    check(reply.status === 200, `join: ${reply.status} ${JSON.stringify(reply.body)}`);
    return { key, id: reply.body.playerId as string };
  };
  const count = (sql: string, ...values: Array<string | number>): number =>
    Number((db.sqlite.prepare(sql).get(...values) as { n: number }).n);
  return {
    db,
    env,
    call,
    join,
    newKey,
    count,
    get now() {
      return now;
    },
    set now(value: number) {
      now = value;
    },
  };
};

/** The Daily's right answers (outline by name, pin on the centroid, figures exact), 20 s each. */
const rightAnswers = (scope: Scope, day = DAY, seconds = 20): DailyAnswer[] => {
  const k = keys().scopes[scope];
  const units = new Map((JSON.parse(k.units) as Array<[string, string, string, string | null, string[], string, string[], [number, number], number, number]>).map((u) => [u[0], u]));
  return k.days[day].map(([dimension, id]) => {
    const u = units.get(id)!;
    const input: DailyAnswer['input'] =
      dimension === 'outline' ? { text: u[2] }
      : dimension === 'capital' ? { text: u[5] }
      : dimension === 'population' ? { number: u[8] }
      : dimension === 'area' ? { number: u[9] }
      : dimension === 'location' ? { point: u[7] }
      : { pickedId: id };
    return { dimension, input, hintUsed: false, seconds };
  });
};

/** Right answers with `misses` of them made wrong (for a lower score). */
const answersScoring = (scope: Scope, misses: number, day = DAY): DailyAnswer[] =>
  rightAnswers(scope, day).map((a, i) => {
    if (i >= misses) return a;
    if (a.input.text !== undefined) return { ...a, input: { text: 'Atlantis' } };
    if (a.input.number !== undefined) return { ...a, input: { number: a.input.number * 10 } };
    if (a.input.point) return { ...a, input: { point: [a.input.point[0] + 60 > 180 ? a.input.point[0] - 60 : a.input.point[0] + 60, 0] as [number, number] } };
    const k = keys().scopes[scope].days[day][i];
    return { ...a, input: { pickedId: k[2]!.find((o) => o !== k[1])! } };
  });

const dataVersion = (scope: Scope) => keys().scopes[scope].dataVersion;

/** A day's marks: each answer's exact score over 500, rounded down, then added (never the day's total over 500). */
const marksOfDay = (perQuestion: number[]): number => perQuestion.reduce((sum, score) => sum + Math.floor(score / 500), 0);

type H = ReturnType<typeof harness>;
/** Start, wait `seconds`, post. */
const play = async (h: H, key: string, scope: Scope, answers: DailyAnswer[], seconds = 60, day = DAY): Promise<Reply> => {
  const started = await h.call('POST', `daily/${scope}/${day}/start`, { key });
  check(started.status === 200, `start ${started.status} ${JSON.stringify(started.body)}`);
  h.now += seconds * 1000;
  return h.call('POST', `daily/${scope}/${day}`, { key, body: { startId: started.body.startId, dataVersion: dataVersion(scope), answers } });
};

/**
 * One record of each kind with everything it can hold: `Required`, so a field added to the contract fails the typecheck
 * until it's here, and then the full list's test (below) until the data policy names it.
 */
const fullRecords = (at: string) => {
  const about = { at, device: 'phone', appVersion: '1' } as const;
  // An answer with everything one can hold. It is counted (server/api/totals.ts) and never stored with the round.
  const answer: Required<AnswerCount> = { place: 'FRA', asking: 'location', marks: 4, took: 2, level: 'borderless', hint: true, skip: true, way: 'over', picked: ['ESP'], after: 3, remembered: false };
  const round: Required<RoundEvent> = {
    ...about, kind: 'round', roundId: 'r1', mode: 'daily', scope: 'world', score: 18000, max: 25000, questions: 5, seconds: 95,
    setup: 'medium:north-america', map: 'globe', medals: [2, 1, 0], hints: 1, skips: 1, hour: 21, back: 1, answers: [answer],
  };
  const start: Required<StartEvent> = { ...about, kind: 'start', roundId: 'r2', mode: 'pinpoint', scope: 'china', questions: 10, setup: 'easy', asking: 'outline', back: 1 };
  const progress: Required<ProgressEvent> = { kind: 'progress', at, roundId: 'r2', answered: 3, asking: 'location', map: 'flat', left: 'saved' };
  const error: Required<ErrorEvent> = {
    ...about, kind: 'error', message: 'TypeError: x is undefined', screen: '#/daily/world', where: 'App-x1.js:1:2 < index-y2.js:3:4', system: 'ios', mode: 'daily', asking: 'chineseName', offline: true,
  };
  const visit: Required<VisitEvent> = {
    ...about, kind: 'visit', visitId: 'v1', seconds: 300, home: true, via: 'invite', offline: true, language: 'en', screens: [['home', 12], ['daily', 288]],
    settings: { sound: true, miles: false, flat: ['daily'], skip: ['nameit'] }, loads: { app: 900, map: 400, globe: 1200 }, problems: { 'globe-slow': 1, 'api-events-rate_limited': 2 },
  };
  return { round, start, progress, error, visit, next: NEXT_STEPS.map((what) => ({ kind: 'next' as const, at, roundId: 'r1', what })) };
};

export const apiTests = [
  {
    name: 'Beta API: without a database every route answers 503 "The beta isn\'t open yet."',
    run: async () => {
      const h = harness(false);
      for (const [method, route] of [['POST', 'beta/join'], ['GET', 'beta/me'], ['GET', `board/daily/world/${DAY}`], ['DELETE', 'player'], ['GET', 'nothing/here']]) {
        const reply = await h.call(method, route, { key: h.newKey(), body: method === 'POST' ? {} : undefined });
        equal([reply.status, reply.body.error, reply.body.message], [503, 'server_error', "The beta isn't open yet."], `${method} ${route}`);
      }
    },
  },
  {
    name: 'Beta API: join stores only the key hash, returns a public id; me, retries and bad requests',
    run: async () => {
      const h = harness();
      equal((await h.call('POST', 'beta/join', { body: { name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } })).body.error, 'unauthorised', 'no key');
      equal((await h.call('POST', 'beta/join', { key: 'short', body: {} })).body.error, 'unauthorised', 'bad key');
      const key = h.newKey();
      const bad = async (body: unknown, error: string, what: string) => equal((await h.call('POST', 'beta/join', { key, body })).body.error, error, what);
      await bad({ name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 0 }, 'terms_outdated', 'old terms');
      await bad({ name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 99 }, 'bad_request', 'future terms');
      await bad({ name: 'x', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION }, 'name_rejected', 'not a made-up name: checked as an own name');
      await bad({ name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, email: 'x' }, 'bad_request', 'unknown field');
      equal((await h.call('POST', 'beta/join', { key, raw: '{"name":' })).body.error, 'bad_request', 'broken JSON');
      equal((await h.call('POST', 'beta/join', { key, raw: JSON.stringify({ name: 'x'.repeat(5000) }) })).body.message, 'The request is too large.', '4 KB cap');
      const joined = await h.call('POST', 'beta/join', { key, body: { name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } });
      equal(joined.status, 200, 'joined');
      check(/^[0-9a-f]{16}$/.test(joined.body.playerId as string), 'public id: 16 hex characters');
      equal(joined.body, { playerId: joined.body.playerId, name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION }, 'Me');
      equal(joined.headers.get('Cache-Control'), 'private, no-store', 'keyed answers are never cached');
      const stored = h.db.sqlite.prepare('SELECT * FROM players').all() as Array<Record<string, unknown>>;
      equal(stored.length, 1, 'one player');
      equal(stored[0].key_hash, createHash('sha256').update(key).digest('hex'), 'SHA-256 of the key');
      check(!JSON.stringify(stored).includes(key), 'the key itself is never stored');
      equal((await h.call('POST', 'beta/join', { key, body: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } })).body.playerId, joined.body.playerId, 'joining again: same player');
      equal((await h.call('GET', 'beta/me', { key })).body.name, 'Amber Heron 27', 'me');
      h.db.exec('UPDATE players SET is_mine = 1');
      equal(Object.keys((await h.call('GET', 'beta/me', { key })).body).sort(), ['name', 'nameKind', 'playerId', 'termsVersion'], 'WM’s own mark is never sent');
      equal((await h.call('GET', 'beta/me', { key: h.newKey() })).body.error, 'not_joined', 'unknown key: not joined');
      equal((await h.call('GET', 'beta/me', { key: h.newKey() })).status, 401, '401');
    },
  },
  {
    name: 'Beta API: custom names: 2–20 characters, Latin/CJK/digits/- \' ., NFKC, blocklist',
    run: async () => {
      const ok = (raw: string, name = raw) => equal(checkPlayerName(raw, 'own'), { name, kind: 'own' }, raw);
      const no = (raw: string) => {
        let rejected = false;
        try {
          checkPlayerName(raw, 'own');
        } catch {
          rejected = true;
        }
        check(rejected, `${raw} should be rejected`);
      };
      ok("Zoë O'Neill");
      ok('李小龙');
      ok('Jean-Luc 2');
      ok('Dr. Who');
      ok('ＡＢＣ  Mapper', 'ABC Mapper');
      ok('  José  ', 'José');
      ok('Essex Hancock');
      ok('Dickens');
      ok('さくら');
      ok('김민준');
      no('a');
      no('x'.repeat(21));
      no('emoji 😀');
      no('<script>');
      no('12345');
      no('f u c k');
      no('Sh1tty');
      no('傻逼');
      no('你妈的');
      no('admin');
      no('Geofusion');
      no('EarthQuiz');
      no('big cock');
      no('Zalgo ź́');
      equal(checkPlayerName('Amber Heron 27', 'own'), { name: 'Amber Heron 27', kind: 'madeup' }, 'an own name that is a made-up name');
      // C-12: a long made-up name with stray spaces is still a made-up one, not a too-long own name.
      equal(checkPlayerName(' Wandering  Albatross 99 ', 'madeup'), { name: 'Wandering Albatross 99', kind: 'madeup' }, 'tidied made-up name');
      check(isMadeUpName(standInName('0123456789abcdef')), 'stand-in names are made-up names');
      equal(standInName('0123456789abcdef'), standInName('0123456789abcdef'), 'stand-in is fixed per player');
    },
  },
  {
    name: 'Beta API: accept a newer text; outdated terms block posting; one rename a day, after a free first one',
    run: async () => {
      const h = harness();
      const p = await h.join();
      h.db.exec('UPDATE players SET terms_version = 0');
      equal((await h.call('POST', 'events', { key: p.key, body: { events: [] } })).body.error, 'terms_outdated', 'outdated');
      equal((await h.call('POST', `daily/world/${DAY}/start`, { key: p.key })).status, 403, 'start blocked');
      equal((await h.call('GET', 'beta/me', { key: p.key })).body.termsVersion, 0, 'me still works');
      equal((await h.call('POST', 'beta/accept', { key: p.key, body: { termsVersion: BETA_TERMS_VERSION + 1 } })).body.error, 'bad_request', 'unknown version');
      equal((await h.call('POST', 'beta/accept', { key: p.key, body: { termsVersion: BETA_TERMS_VERSION } })).body.termsVersion, BETA_TERMS_VERSION, 'accepted');
      equal((await h.call('POST', 'events', { key: p.key, body: { events: [] } })).body.stored, 0, 'unblocked');

      const renamed = await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zoë', nameKind: 'own' } });
      equal([renamed.status, renamed.body.name, renamed.body.nameKind], [200, 'Zoë', 'own'], 'renamed');
      equal((await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zoë', nameKind: 'own' } })).status, 200, 'same name: no change');
      // WM, 16 Dec 2026: the first change after joining doesn't count, so the day's own change is still to come. The
      // reports site shows when the name last changed, so the time kept is the real one.
      const kept = () => (h.db.sqlite.prepare('SELECT name_changed_at AS at FROM players WHERE id = ?').get(p.id) as { at: string }).at;
      equal(kept().slice(0, 16), new Date(h.now).toISOString().slice(0, 16), 'when it was changed');
      const counted = await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zoe', nameKind: 'own' } });
      equal([counted.status, counted.body.name, kept()], [200, 'Zoe', new Date(h.now).toISOString()], 'the first one was free');
      const again = await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zed', nameKind: 'own' } });
      equal([again.status, again.body.error], [429, 'rate_limited'], 'the next one today');
      // The bug (WM, 10 Dec 2026): after the refused change, the app sent the own name back as made-up and
      // got "That is not one of the made-up names.", so the Daily couldn't be posted. Now it is the same
      // own name: no change, no error.
      const back = await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zoe', nameKind: 'madeup' } });
      equal([back.status, back.body.name, back.body.nameKind], [200, 'Zoe', 'own'], 'own name sent as made-up: unchanged, not refused');
      equal((await h.call('PATCH', 'player', { key: p.key, body: { name: 'f.u.c.k', nameKind: 'own' } })).body.error, 'name_rejected', 'blocked');
      h.now += 86_400_000;
      equal((await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zed', nameKind: 'own' } })).body.name, 'Zed', 'next day');
      equal((await h.call('PATCH', 'player', { key: p.key, body: { name: 'Zoe', nameKind: 'own' } })).status, 429, 'and only one is free, ever');
    },
  },
  {
    name: 'Beta API: a copy of the app that plays by an older draw is told to update (app_outdated), from the set day and not a day before',
    run: async () => {
      type Harness = ReturnType<typeof harness>;
      /** Something only a current copy may do: here, sending its records of play (none). */
      const send = (h: Harness, key: string, sent?: string) => h.call('POST', 'events', { key, body: { events: [] }, headers: sent === undefined ? {} : { [DRAW_HEADER]: sent } });
      // Before the set day the first draw still gives the Daily, so no copy is behind, whatever it sends.
      const today = harness();
      const p = await today.join();
      for (const sent of [undefined, '1', '0', 'x', '1.5', '7']) equal((await send(today, p.key, sent)).status, 200, `the first draw, with ${sent ?? 'no number'} sent`);
      // The set day comes (the server reads its own clock): the last second before it, and the first of it.
      const setDay = Date.parse(`${DAILY_ORDER_FROM}T00:00:00Z`);
      today.now = setDay - 1000;
      equal([(await send(today, p.key, '1')).status, (await send(today, p.key)).status], [200, 200], 'the evening before the set day');
      today.now = setDay;
      equal([(await send(today, p.key, '1')).body.error, (await send(today, p.key)).body.error], ['app_outdated', 'app_outdated'], 'the set day: a copy with the first draw, and one from before the number');
      equal((await send(today, p.key, String(DAILY_DRAW))).status, 200, 'the set day: a copy with the second draw');
      // The day the draw's rules change: the server's number is the second.
      const later = harness(true, '2026-11-30', 2);
      const q = await later.join();
      const unnumbered = await send(later, q.key);
      equal([unnumbered.status, unnumbered.body.error, unnumbered.body.message], [403, 'app_outdated', APP_OUTDATED_MESSAGE], 'a copy from before the number was sent: the words it can show as they come');
      const behind = { key: q.key, headers: { [DRAW_HEADER]: '1' } };
      equal((await send(later, q.key, '1')).body.error, 'app_outdated', 'a copy that sends the first');
      equal((await later.call('POST', `daily/world/${DAY}/start`, behind)).body.error, 'app_outdated', 'starting the Daily');
      equal((await later.call('POST', `daily/world/${DAY}`, { ...behind, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world') } })).body.error, 'app_outdated', 'and posting it');
      equal((await later.call('POST', 'league', { ...behind, body: { name: 'Map Club' } })).body.error, 'app_outdated', 'starting a league');
      equal(later.count('SELECT COUNT(*) AS n FROM daily_starts') + later.count('SELECT COUNT(*) AS n FROM daily_scores') + later.count('SELECT COUNT(*) AS n FROM leagues'), 0, 'nothing stored');
      equal([(await later.call('GET', 'beta/me', behind)).status, (await later.call('GET', 'leagues/me', behind)).status], [200, 200], 'what a tester can always do still works: their account and their leagues');
      equal((await send(later, q.key, '2')).status, 200, 'a copy that plays by the new rules');
      // Behind on the beta's text as well: told of the one it can put right by itself.
      later.db.exec('UPDATE players SET terms_version = 0');
      equal((await send(later, q.key, '1')).body.error, 'app_outdated', 'behind on both: told to update');
      equal((await send(later, q.key, '2')).body.error, 'terms_outdated', 'updated: asked about the new text');
    },
  },
  {
    // WM, 27 Dec 2026: Safari and the app on the Home Screen had the same player after an import, and couldn't be told apart.
    name: 'Beta API: one copy plays: the copy that imports an account takes it, and a copy left behind is told where it went and sends nothing more',
    run: async () => {
      const h = harness();
      const p = await h.join('Amber Heron 27');
      type Copy = { key: string; headers?: Record<string, string> };
      /** A copy of EarthQuiz, by the count of the account's moves that it holds (none: it has never been told one). */
      const copy = (held?: number | string): Copy => ({ key: p.key, ...(held === undefined ? {} : { headers: { [MOVE_HEADER]: String(held) } }) });
      const [safari, app] = [copy(), copy(1)];
      const send = (from: Copy) => h.call('POST', 'events', { ...from, body: { events: [] } });
      const me = async (from: Copy) => (await h.call('GET', 'beta/me', from)).body;
      const account = { playerId: p.id, name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION };

      // Until an account moves, every copy of it holds it: nothing changes for anyone who never imports.
      equal([await me(safari), (await send(safari)).status], [account, 200], 'never moved: as before');
      for (const sent of ['0', 'x', '-1', '1.5']) equal((await send(copy(sent))).status, 200, `never moved, with ${sent} sent`);

      // The app on the Home Screen imports the file: it takes the account, and is given the count it holds from now on.
      const at = new Date(h.now).toISOString();
      equal((await h.call('POST', 'beta/claim', { key: p.key, body: {} })).body.error, 'bad_request', 'it has to say whether it is on a Home Screen');
      equal((await h.call('POST', 'beta/claim', { key: p.key, body: { home: true, copy: 'x' } })).body.error, 'bad_request', 'and nothing else');
      equal((await h.call('POST', 'beta/claim', { key: h.newKey(), body: { home: true } })).body.error, 'not_joined', 'a key the server doesn’t know has no account to take');
      equal((await h.call('POST', 'beta/claim', { key: p.key, body: { home: true } })).body, { ...account, moves: 1 }, 'taken: the account as the server has it, and the count');
      equal([await me(app), (await send(app)).status], [account, 200], 'the copy that took it plays on');
      equal(await me(copy(7)), account, 'a count ahead of the server’s is never behind');

      // Safari, left behind, is told as it opens (an answer, not a refusal), and by anything it tries to send.
      const moved = { at, home: true };
      equal(await me(safari), { ...account, moved }, 'asked as it opens: where the account went');
      const refused = await send(safari);
      equal([refused.status, refused.body], [409, { moved, error: 'moved', message: MOVED_MESSAGE }], 'its records of play are refused, with where the account went');
      const refusals = [
        await h.call('POST', `daily/world/${DAY}/start`, safari),
        await h.call('POST', `daily/world/${DAY}`, { ...safari, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world') } }),
        await h.call('POST', 'league', { ...safari, body: { name: 'Map Club' } }),
        await h.call('PATCH', 'player', { ...safari, body: { name: 'Zoë', nameKind: 'own' } }),
        await h.call('POST', 'feedback', { ...safari, body: { text: 'Hello', device: 'phone', appVersion: '1' } }),
      ];
      equal(refusals.map((reply) => reply.body.error), ['moved', 'moved', 'moved', 'moved', 'moved'], 'no Daily begun or posted, no league started, no name changed, no feedback');
      equal(h.count('SELECT COUNT(*) AS n FROM daily_starts') + h.count('SELECT COUNT(*) AS n FROM daily_scores') + h.count('SELECT COUNT(*) AS n FROM leagues') + h.count('SELECT COUNT(*) AS n FROM feedback'), 0, 'nothing stored');
      equal((await me(safari)).name, 'Amber Heron 27', 'nor the name changed');

      // What it can still do: accept a league's invitation (a link opens Safari, never the app), and what anyone always can.
      const owner = await h.join('Bold Fox 11');
      const code = (await h.call('POST', 'league', { key: owner.key, body: { name: 'Map Club' } })).body.code as string;
      equal((await h.call('GET', `league/${code}/invite`, safari)).body, { code, name: 'Map Club', members: 1, joined: false }, 'the invitation is read');
      equal((await h.call('POST', 'league/join', { ...safari, body: { code } })).status, 200, 'and accepted, from the copy left behind');
      equal((await h.call('GET', 'leagues/me', app)).body.leagues, [{ code, name: 'Map Club', members: 2 }], 'the league is the account’s: the copy that holds it has it');
      equal((await h.call('GET', `league/${code}`, safari)).body.error, 'moved', 'its table is for the copy that plays');
      equal([(await h.call('GET', 'leagues/me', safari)).status, (await h.call('POST', 'beta/accept', { ...safari, body: { termsVersion: BETA_TERMS_VERSION } })).status], [200, 200], 'its leagues listed, a text accepted');

      // "Play here instead": the copy left behind takes the account back, and now the app is the one left behind.
      h.now += 86_400_000;
      equal((await h.call('POST', 'beta/claim', { ...safari, body: { home: false } })).body, { ...account, moves: 2 }, 'taken back: one more move');
      const back = copy(2);
      equal([(await send(back)).status, (await send(app)).body.error], [200, 'moved'], 'the two have changed places');
      equal((await me(app)).moved, { at: new Date(h.now).toISOString(), home: false }, 'and the app is told it went to a browser, and when');
      const kept = h.db.sqlite.prepare('SELECT moves, moved_at, moved_home FROM players WHERE id = ?').get(p.id);
      equal(kept, { moves: 2, moved_at: new Date(h.now).toISOString(), moved_home: 0 }, 'all that is kept: a count, a time, and whether a Home Screen');

      // An account with no name yet may be given its first from the copy left behind: the invitation asks for one.
      const { key } = await (async () => {
        const fresh = h.newKey();
        await h.call('POST', 'beta/join', { key: fresh, body: { termsVersion: BETA_TERMS_VERSION } });
        return { key: fresh };
      })();
      await h.call('POST', 'beta/claim', { key, body: { home: true } });
      equal((await h.call('POST', 'league/join', { key, body: { code } })).body.error, 'name_needed', 'no name yet: asked for one, not told it has moved');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei', nameKind: 'own' } })).body.name, 'Mei', 'a first name, from the copy left behind');
      equal((await h.call('POST', 'league/join', { key, body: { code } })).status, 200, 'then the league');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei 2', nameKind: 'own' } })).body.error, 'moved', 'but a name is changed only where the account is played');

      // Leaving needs only the key, as ever; and an account can't be taken more than 20 times a day.
      const q = await h.join();
      for (let i = 0; i < LIMITS.claim[0].max; i += 1) await h.call('POST', 'beta/claim', { key: q.key, body: { home: false } });
      equal((await h.call('POST', 'beta/claim', { key: q.key, body: { home: false } })).status, 429, 'too many in a day');
      equal((await h.call('DELETE', 'player', { key: q.key })).body, { deleted: true }, 'a copy left behind can still leave the beta');
    },
  },
  {
    name: 'Beta API: one copy plays: on a preview whose database hasn’t the new columns yet, an import still works and no copy is told anything',
    run: async () => {
      const h = harness();
      for (const column of ['moves', 'moved_at', 'moved_home']) h.db.exec(`ALTER TABLE players DROP COLUMN ${column}`);
      const p = await h.join('Amber Heron 27');
      const taken = await h.call('POST', 'beta/claim', { key: p.key, body: { home: true } });
      equal([taken.status, taken.body.moves], [200, 0], 'taken, with nothing counted');
      equal(Object.keys((await h.call('GET', 'beta/me', { key: p.key })).body).sort(), ['name', 'nameKind', 'playerId', 'termsVersion'], 'nobody has moved');
      equal((await h.call('POST', 'events', { key: p.key, body: { events: [] } })).status, 200, 'and every copy plays, as before the change');
    },
  },
  {
    name: 'Beta API: joining asks for no name; one is needed to start or join a league or to post, and choosing it isn’t a change (WM, 20 Dec 2026)',
    run: async () => {
      const h = harness();
      const key = h.newKey();
      const joined = await h.call('POST', 'beta/join', { key, body: { termsVersion: BETA_TERMS_VERSION } });
      equal([joined.status, joined.body.name, joined.body.nameKind], [200, '', 'madeup'], 'in, with no name');
      const id = joined.body.playerId as string;
      equal((await h.call('GET', 'beta/me', { key })).body, { playerId: id, name: '', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION }, 'me');
      equal((await h.call('POST', 'beta/join', { key: h.newKey(), body: { nameKind: 'own', termsVersion: BETA_TERMS_VERSION } })).body.error, 'bad_request', 'a kind with no name');
      // Playing needs no name: records of play are kept under the id.
      const round = { at: new Date(h.now).toISOString(), device: 'phone', appVersion: '1', kind: 'round', roundId: 'r1', mode: 'classic', scope: 'world', score: 1, max: 5, questions: 5, seconds: 9 };
      equal((await h.call('POST', 'events', { key, body: { events: [round] } })).body, { stored: 1 }, 'a round');
      equal((await h.call('POST', `daily/world/${DAY}/start`, { key })).status, 200, 'the Daily starts');
      // Anything others would see is refused until there's a name: no blank row in a league or on a board.
      const owner = await h.join();
      const code = (await h.call('POST', 'league', { key: owner.key, body: { name: 'Map Club' } })).body.code as string;
      const refused = async (reply: Promise<Reply>, what: string) => equal([(await reply).status, (await reply).body.error], [409, 'name_needed'], what);
      await refused(h.call('POST', 'league', { key, body: { name: 'Mine' } }), 'starting a league');
      await refused(h.call('POST', 'league/join', { key, body: { code } }), 'joining one');
      await refused(play(h, key, 'world', rightAnswers('world')), 'posting a Daily');
      equal([h.count('SELECT COUNT(*) AS n FROM leagues'), h.count('SELECT COUNT(*) AS n FROM league_members'), h.count('SELECT COUNT(*) AS n FROM daily_scores')], [1, 1, 0], 'nothing was made');
      equal((await h.call('GET', `league/${code}/invite`, { key })).body, { code, name: 'Map Club', members: 1, joined: false }, 'an invitation can still be read');
      // The first name is not a change: no time is kept, and the free change and the day's own are both still to come.
      const kept = () => (h.db.sqlite.prepare('SELECT name, name_kind, name_changed_at AS at FROM players WHERE id = ?').get(id) as { name: string; name_kind: string; at: string | null });
      equal((await h.call('PATCH', 'player', { key, body: { name: 'x', nameKind: 'own' } })).body.error, 'name_rejected', 'the rules for a name are the same');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei', nameKind: 'own' } })).body.name, 'Mei', 'a name');
      equal(kept(), { name: 'Mei', name_kind: 'own', at: null }, 'no change recorded');
      equal((await h.call('POST', 'league/join', { key, body: { code } })).body.players, [{ playerId: owner.id, name: (await h.call('GET', 'beta/me', { key: owner.key })).body.name }, { playerId: id, name: 'Mei' }], 'now in the league, by name');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei 2', nameKind: 'own' } })).status, 200, 'the free change');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei 3', nameKind: 'own' } })).status, 200, 'the day’s change');
      equal((await h.call('PATCH', 'player', { key, body: { name: 'Mei 4', nameKind: 'own' } })).status, 429, 'and no more today');
      // An app loaded before this still sends a name, and is taken as before.
      equal((await h.call('POST', 'beta/join', { key: h.newKey(), body: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } })).body.name, 'Bold Fox 11', 'a name sent on joining');
      equal(shownName({ id, name: '', name_kind: 'madeup', reported: 0 }), standInName(id), 'a row with no name would never be blank');
    },
  },
  {
    name: 'Beta API: records of play: up to 20 validated events stored per request',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const round = { kind: 'round', at: new Date(h.now - 60_000).toISOString(), mode: 'classic', scope: 'world', score: 18000, max: 25000, questions: 5, seconds: 95.5, device: 'phone', appVersion: '0.1.0+abc' };
      const error = { kind: 'error', at: new Date(h.now).toISOString(), message: 'TypeError: x is undefined', screen: '#/learn', device: 'desktop', appVersion: '0.1.0' };
      equal((await h.call('POST', 'events', { key: p.key, body: { events: [round, error] } })).body, { stored: 2 }, 'stored');
      const rows = h.db.sqlite.prepare('SELECT kind, app_version, data FROM events ORDER BY id').all() as Array<{ kind: string; app_version: string; data: string }>;
      equal(rows.map((r) => r.kind), ['round', 'error'], 'kinds');
      equal(JSON.parse(rows[0].data), { mode: 'classic', scope: 'world', score: 18000, max: 25000, questions: 5, seconds: 95.5, device: 'phone' }, 'round data');
      const rejects: Array<[unknown, string]> = [
        [{ events: Array(21).fill(round) }, '21 events'],
        [{ events: [{ ...error, message: 'x'.repeat(301) }] }, 'message over 300'],
        [{ events: [{ ...round, ip: '1.2.3.4' }] }, 'unknown field'],
        [{ events: [{ ...round, device: 'watch' }] }, 'device'],
        [{ events: [{ ...round, at: 'yesterday' }] }, 'time'],
        [{ events: [{ ...round, at: '2020-01-01T00:00:00Z' }] }, 'older than a year'],
        [{ events: [{ ...round, kind: 'click' }] }, 'kind'],
        [{ events: [{ ...round, score: -1 }] }, 'score'],
      ];
      for (const [body, what] of rejects) equal((await h.call('POST', 'events', { key: p.key, body })).status, 400, what);
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 2, 'nothing else stored');
    },
  },
  {
    name: 'Beta API: rounds started, how far they got, and finished: one row while unfinished, none once done, each round stored once',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const at = (minutes: number) => new Date(h.now + minutes * 60_000).toISOString();
      const send = (...events: unknown[]) => h.call('POST', 'events', { key: p.key, body: { events } });
      const start = (roundId: string, minutes = -60) => ({ kind: 'start', at: at(minutes), roundId, mode: 'classic', scope: 'world', questions: 5, device: 'phone', appVersion: '1' });
      const progress = (roundId: string, answered: number, minutes = -50) => ({ kind: 'progress', at: at(minutes), roundId, answered });
      const finish = (roundId: string) => ({ kind: 'round', at: at(-40), roundId, mode: 'classic', scope: 'world', score: 18000, max: 25000, questions: 5, seconds: 95, device: 'phone', appVersion: '1' });
      const open = () => h.db.sqlite.prepare('SELECT round_id, answered, questions, started_at, updated_at FROM unfinished_rounds ORDER BY round_id').all().map((r) => ({ ...r }));
      equal((await send(start('r1'), start('r2'), progress('r1', 1), progress('r1', 3, -45), progress('r1', 2, -46))).body, { stored: 5 }, 'stored');
      equal(open(), [
        { round_id: 'r1', answered: 3, questions: 5, started_at: at(-60), updated_at: at(-45) },
        { round_id: 'r2', answered: 0, questions: 5, started_at: at(-60), updated_at: at(-60) },
      ], 'two unfinished; the count and time only go up');
      await send(start('r1', -5));
      equal([open()[0].started_at, open()[0].answered, open()[0].updated_at], [at(-60), 3, at(-5)], 'taken up again after a reload: its first start and count stand');
      // Finished, and the same batch sent again (its answer was lost): one round, nothing unfinished.
      await send(finish('r1'));
      await send(finish('r1'));
      await send(start('r1', -1), progress('r1', 5, -1));
      equal(open().map((r) => r.round_id), ['r2'], 'only the other one is left');
      equal(h.count("SELECT COUNT(*) AS n FROM events WHERE kind = 'round' AND round_id = 'r1'"), 1, 'stored once');
      // Another tester's round with the same id is their own.
      const other = await h.join();
      await h.call('POST', 'events', { key: other.key, body: { events: [start('r2')] } });
      await h.call('POST', 'events', { key: other.key, body: { events: [finish('r2')] } });
      equal(open().map((r) => r.round_id), ['r2'], 'left alone');
      // A whole batch is checked before any of it is stored.
      const before = h.count('SELECT COUNT(*) AS n FROM unfinished_rounds');
      for (const bad of [{ ...start('r9'), answers: ['Paris'] }, { ...start('r9'), roundId: 'a b' }, { ...start('r9'), questions: -1 }, { ...progress('r9', 1), score: 5 }, { ...progress('r9', 1.5) }, { ...start('r9'), scope: 'mars' }]) {
        equal((await send(start('r8'), bad)).status, 400, JSON.stringify(bad));
      }
      equal(h.count('SELECT COUNT(*) AS n FROM unfinished_rounds'), before, 'nothing stored');
    },
  },
  {
    name: 'Beta API: help pages and the data policy opened by a tester',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const open = (what: string, extra = {}) => ({ kind: 'open', at: new Date(h.now).toISOString(), what, screen: '#/classic/world', device: 'phone', appVersion: '1', ...extra });
      equal((await h.call('POST', 'events', { key: p.key, body: { events: HELP_PAGES.map((what) => open(what)) } })).body, { stored: HELP_PAGES.length }, 'every page');
      await h.call('POST', 'events', { key: p.key, body: { events: [open('policy', { screen: 'welcome', beforeJoining: true })] } });
      equal(h.count('SELECT COUNT(*) AS n FROM opens WHERE player_id = ?', p.id), HELP_PAGES.length + 1, 'stored');
      equal(h.count("SELECT COUNT(*) AS n FROM opens WHERE before_joining = 1 AND what = 'policy' AND screen = 'welcome'"), 1, 'read before joining');
      for (const bad of [open('secrets'), open('classic', { text: 'x' }), open('classic', { beforeJoining: 'yes' })]) {
        equal((await h.call('POST', 'events', { key: p.key, body: { events: [bad] } })).status, 400, JSON.stringify(bad));
      }
    },
  },
  {
    name: 'Beta API: how a game was set up and went, and what came next, all on its one record',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const at = new Date(h.now).toISOString();
      const send = async (key: string, ...events: unknown[]) => (await h.call('POST', 'events', { key, body: { events } })).status;
      const about = { at, mode: 'pinpoint', scope: 'world', questions: 10, device: 'small', appVersion: '1' };
      const unfinished = () => JSON.parse(String(h.db.sqlite.prepare("SELECT data FROM unfinished_rounds WHERE round_id = 'r1'").get()!.data));
      const played = () => JSON.parse(String(h.db.sqlite.prepare("SELECT data FROM events WHERE round_id = 'r1'").get()!.data));

      // Under way: its setup, the kind of question it stands at and the map; then Save and leave.
      await send(p.key, { ...about, kind: 'start', roundId: 'r1', setup: 'medium:europe', asking: 'outline' }, { kind: 'progress', at, roundId: 'r1', answered: 2, asking: 'location', map: 'flat' });
      equal(unfinished(), { setup: 'medium:europe', asking: 'location', map: 'flat' }, 'as it goes: the newest question, and what was known before');
      await send(p.key, { kind: 'progress', at, roundId: 'r1', answered: 2, asking: 'location', map: 'flat', left: 'saved' });
      equal(unfinished().left, 'saved', 'left');
      await send(p.key, { ...about, kind: 'start', roundId: 'r1', setup: 'medium:europe', asking: 'location', back: 1 });
      equal(unfinished(), { setup: 'medium:europe', asking: 'location', map: 'flat', back: 1 }, 'taken up again: not left any more');

      // Finished, with how it went. What was done next goes on the same record, and only on this player's own.
      const finished = { setup: 'medium:europe', map: 'flat', medals: [4, 1, 0], hints: 2, skips: 0, hour: 23, back: 1 };
      const other = await h.join();
      equal(await send(p.key, { ...about, kind: 'round', roundId: 'r1', score: 40, max: 50, seconds: 80, ...finished }), 200, 'finished');
      equal(played(), { mode: 'pinpoint', scope: 'world', score: 40, max: 50, questions: 10, seconds: 80, ...finished, device: 'small' }, 'all of it stored');
      const next = (what: string, roundId = 'r1') => ({ kind: 'next', at, roundId, what });
      await send(other.key, next('learn'));
      await send(p.key, next('shared'), next('again'), next('shared'), next('practised', 'never-played'));
      equal([played().shared, played().again, played().learn, played().practised], [true, true, undefined, undefined], 'shared, then played again');
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 1, 'one record');

      // Every level and region the app can play, each in Pinpoint's words (level:region) and Quick Pick's (the region alone).
      const setups = [realWorld, realChina].flatMap(({ scope, units }) =>
        (['easy', 'medium', 'hard'] as const).flatMap((tier) => regionOptions(scope, units, tier).flatMap(({ id }) => (id === 'all' ? [tier] : [id, `${tier}:${id}`]))),
      );
      check(setups.includes('hard:north-america') && setups.includes('hk-macau-taiwan'), 'regions of more than one word');
      const words = [...new Set([...setups, 'advanced'])];
      for (let i = 0; i < words.length; i += 20) {
        const batch = words.slice(i, i + 20).map((setup, n) => ({ ...about, kind: 'start', roundId: `s-${i + n}`, setup }));
        equal(await send(p.key, ...batch), 200, batch.map((e) => e.setup).join(' '));
      }

      const round = { ...about, kind: 'round', roundId: 'r2', score: 1, max: 2, seconds: 3 };
      for (const bad of [
        { setup: 'medium:FRA' }, { setup: 'medium:' }, { setup: '-' }, { setup: 'easy:-' }, { setup: 'a:b:c' }, { setup: 'north america' }, { setup: '' }, { setup: 7 },
        { map: 'mars' }, { medals: [1, 2] }, { medals: [1, 2, 3, 4] }, { medals: [1, 2, 'x'] }, { medals: 3 }, { hints: -1 }, { hints: 1.5 }, { hour: 24 }, { back: -1 }, { timeZone: 'Europe/London' },
      ]) equal(await send(p.key, { ...round, ...bad }), 400, JSON.stringify(bad));
      for (const bad of [
        { ...about, kind: 'start', roundId: 'r2', asking: 'a capital' }, { ...about, kind: 'start', roundId: 'r2', left: 'saved' },
        { kind: 'progress', at, roundId: 'r2', answered: 1, left: 'closed' }, { kind: 'progress', at, roundId: 'r2', answered: 1, setup: 'easy' },
        next('danced'), next('constructor'), { ...next('again'), roundId: undefined }, { ...next('shared'), to: 'Sam' },
      ]) equal(await send(p.key, bad), 400, JSON.stringify(bad));
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 1, 'nothing else stored');
    },
  },
  {
    name: 'Beta API: a visit is one row, and the newest account of it stands; screens by name, never a place, an address or a country',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const send = async (key: string, ...events: unknown[]) => (await h.call('POST', 'events', { key, body: { events } })).status;
      const settings = { sound: true, miles: false, flat: [], skip: [] };
      const visit = (seconds: number, extra: object = {}) => ({
        kind: 'visit', at: '2026-12-08T11:00:00.000Z', visitId: 'v1', seconds, screens: [['games', seconds]], settings, device: 'phone', appVersion: '1', ...extra,
      });
      const rows = () => h.db.sqlite.prepare('SELECT player_id, visit_id, at, received_at, seconds, data, device, app_version FROM visits ORDER BY id').all().map((r) => ({ ...r }));
      const first = h.now;
      equal(await send(p.key, visit(10)), 200, 'as it begins');
      h.now += 60_000;
      const more = {
        screens: [['games', 10], ['daily', 50]], home: true, via: 'shared', offline: true, language: 'zh', loads: { app: 850, map: 0, globe: 1200 }, problems: { 'globe-slow': 1, 'api-events-rate_limited': 2 },
        settings: { sound: false, miles: true, flat: ['daily', 'classic'], skip: ['nameit'] },
      };
      equal(await send(p.key, visit(60, more)), 200, 'as it goes on');
      h.now += 60_000;
      equal(await send(p.key, visit(30)), 200, 'an older account, arriving late');
      const [stored] = rows();
      equal([rows().length, stored.seconds, stored.at, stored.received_at], [1, 60, '2026-12-08T11:00:00.000Z', new Date(first + 60_000).toISOString()], 'one row: the newest, and when it came');
      equal(JSON.parse(String(stored.data)), { home: true, via: 'shared', offline: true, language: 'zh', screens: more.screens, settings: more.settings, loads: more.loads, problems: more.problems }, 'all of it');
      equal(await send(p.key, visit(60, { appVersion: '2' })), 200, 'the same time again: a problem or a load may be new');
      equal([rows().length, rows()[0].app_version], [1, '2'], 'still one');
      const other = await h.join();
      await send(other.key, visit(5), visit(7, { visitId: 'v2' }));
      equal(rows().map((r) => [r.player_id, r.visit_id, r.seconds]), [[p.id, 'v1', 60], [other.id, 'v1', 5], [other.id, 'v2', 7]], 'another player’s, with the same id, is their own');

      equal(await send(p.key, visit(1, { visitId: 'v3', screens: SCREENS.map((name) => [name, 1]) })), 200, 'every screen');
      equal(await send(p.key, visit(1, { visitId: 'v3', screens: Array(VISIT_SCREENS_MAX).fill(['learn', 1]) })), 200, 'as many as are kept');
      const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`api-${'x'.repeat(i + 1)}`, 1]));
      equal(await send(p.key, visit(1, { visitId: 'v3', problems: many(VISIT_PROBLEMS_MAX) })), 200, 'and problems');
      const before = JSON.stringify(rows());
      for (const bad of [
        { screens: [['learn/world/FRA', 5]] }, { screens: [['#/daily/world/2026-12-08', 5]] }, { screens: [['games']] }, { screens: [['games', 1, 2]] }, { screens: [['games', -1]] }, { screens: 'games' },
        { screens: Array(VISIT_SCREENS_MAX + 1).fill(['learn', 1]) }, { screens: undefined }, { seconds: 86_401 }, { seconds: 1.5 },
        { language: 'en-GB' }, { language: 'English' }, { country: 'GB' }, { via: 'https://example.com/' }, { via: 'search' }, { referrer: 'https://example.com/' }, { home: false }, { offline: 'yes' },
        { settings: undefined }, { settings: { ...settings, theme: 'dark' } }, { settings: { ...settings, sound: 'on' } }, { settings: { ...settings, flat: ['FRA'] } }, { settings: { ...settings, skip: Array(21).fill('daily') } },
        { loads: { daily: 5 } }, { loads: { app: -1 } }, { loads: { app: 'fast' } }, { problems: many(VISIT_PROBLEMS_MAX + 1) }, { problems: { 'Paris 48.85': 1 } }, { problems: { map: 0 } }, { problems: ['map'] },
        { visitId: undefined }, { visitId: 'a b' }, { device: 'watch' }, { at: 'today' },
      ]) equal(await send(p.key, visit(100, bad)), 400, JSON.stringify(bad).slice(0, 80));
      equal(JSON.stringify(rows()), before, 'nothing of them stored');
    },
  },
  {
    name: 'Beta API: a league looked at, Share, Invite, export and import: which and when, and never what for or to whom',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const press = (what: string, extra: object = {}) => ({ kind: 'press', at: new Date(h.now).toISOString(), what, device: 'tablet', appVersion: '1', ...extra });
      const send = async (...events: unknown[]) => (await h.call('POST', 'events', { key: p.key, body: { events } })).status;
      equal(await send(...PRESSES.map((what) => press(what))), 200, 'each');
      equal(
        h.db.sqlite.prepare('SELECT what, screen, before_joining, device FROM opens ORDER BY id').all().map((r) => ({ ...r })),
        PRESSES.map((what) => ({ what, screen: '', before_joining: 0, device: 'tablet' })),
        'what, and nothing about it',
      );
      check(PRESSES.every((what) => !(HELP_PAGES as readonly string[]).includes(what)), 'no press shares its word with a help page');
      for (const bad of [press('rude'), press('policy'), press('league', { league: 'K7QX2M' }), press('share', { to: 'WhatsApp' }), press('export', { file: '{}' }), press('invite', { screen: '#/boards' })]) {
        equal(await send(bad), 400, JSON.stringify(bad));
      }
      equal(await send({ ...press('share'), kind: 'open', screen: '#/' }), 400, 'nor can a press be sent as a page opened');
    },
  },
  {
    name: 'Beta API: where in the code an error was is this app’s own files and lines, and nothing else can get in',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const send = async (extra: object) =>
        (await h.call('POST', 'events', { key: p.key, body: { events: [{ kind: 'error', at: new Date(h.now).toISOString(), message: 'x', screen: '#/', device: 'phone', appVersion: '1', ...extra }] } })).status;
      const known = { where: 'App-Bx_7-1a.js:12:3456 < index-D3kq9.js:4', system: 'android', mode: 'nameit', asking: 'location', offline: true };
      equal(await send(known), 200, 'stored');
      equal(JSON.parse(String(h.db.sqlite.prepare('SELECT data FROM events').get()!.data)), { message: 'x', screen: '#/', ...known, device: 'phone' }, 'all of it');
      for (const bad of [
        { where: 'https://earthquiz.org/assets/App-x1.js:1:2' }, { where: '/assets/App-x1.js:1:2' }, { where: 'App-x1.js' }, { where: 'App-x1.js:1:2 Paris' }, { where: 'notes.txt:1:2' }, { where: `${'a'.repeat(200)}.js:1` },
        { system: 'iPhone 15' }, { mode: 'Quick Pick' }, { asking: 'capital of France' }, { offline: false }, { browser: 'Safari' }, { stack: 'at x' },
      ]) equal(await send(bad), 400, JSON.stringify(bad).slice(0, 80));
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 1, 'nothing else stored');
    },
  },
  {
    name: 'Beta API: an error before joining is one more in its message’s total for the day: no key, no address, and only so many',
    run: async () => {
      const h = harness();
      const met = (body: unknown, ip?: string) => h.call('POST', 'early-error', { body, ip });
      const rows = () => h.db.sqlite.prepare('SELECT day, message, count FROM early_errors ORDER BY day, message').all().map((r) => ({ ...r }));
      equal((await met({ message: 'TypeError: x is undefined' })).body, { counted: true }, 'counted, with no key');
      equal((await met({ message: 'TypeError: x is undefined' })).body, { counted: true }, 'again');
      equal((await met({ message: 'Failed to fetch' })).body, { counted: true }, 'another');
      equal(rows(), [{ day: DAY, message: 'Failed to fetch', count: 1 }, { day: DAY, message: 'TypeError: x is undefined', count: 2 }], 'a day, the message and a number');
      equal(h.count('SELECT COUNT(*) AS n FROM rate_counters'), 0, 'no address kept, not even scrambled');
      for (const bad of [{}, { message: '' }, { message: 'x'.repeat(301) }, { message: 7 }, { message: 'x', screen: '#/' }, { message: 'x', device: 'phone' }]) equal((await met(bad)).status, 400, JSON.stringify(bad).slice(0, 60));
      equal((await h.call('GET', 'early-error')).status, 405, 'POST only');

      // What one day can hold is capped: so many messages, so many times each.
      for (let i = rows().length; i < EARLY_ERRORS_MAX.messages; i += 1) equal((await met({ message: `Error ${i}` }, '203.0.113.9')).body, { counted: true }, `message ${i + 1}`);
      equal((await met({ message: 'One too many' })).body, { counted: false }, 'the day has its messages');
      equal((await met({ message: 'Failed to fetch' })).body, { counted: true }, 'one it knows still counts');
      h.db.sqlite.prepare("UPDATE early_errors SET count = ? WHERE message = 'Failed to fetch'").run(EARLY_ERRORS_MAX.times);
      equal((await met({ message: 'Failed to fetch' })).body, { counted: false }, 'and only so many times');
      equal([rows().length, h.count("SELECT count AS n FROM early_errors WHERE message = 'Failed to fetch'")], [EARLY_ERRORS_MAX.messages, EARLY_ERRORS_MAX.times], 'full');
      h.now += 86_400_000;
      equal((await met({ message: 'One too many' })).body, { counted: true }, 'a new day');
      const error = console.error;
      console.error = () => undefined;
      try {
        h.db.exec('DROP TABLE early_errors;');
        equal(await met({ message: 'x' }).then((r) => [r.status, r.body]), [200, { counted: false }], 'a count that fails is never an error');
      } finally {
        console.error = error;
      }
    },
  },
  {
    name: 'Beta API: daily totals: joined, left, and the data policy read without joining (a number only, capped)',
    run: async () => {
      const h = harness();
      const total = (what: string) => h.count('SELECT COALESCE(SUM(count), 0) AS n FROM daily_counts WHERE day = ? AND what = ?', DAY, what);
      const p = await h.join();
      await h.join();
      await h.call('POST', 'beta/join', { key: p.key, body: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } });
      equal(total('joined'), 2, 'joining again is not another account');
      await h.call('DELETE', 'player', { key: p.key });
      equal([total('joined'), total('left')], [2, 1], 'one left');

      const counters = h.count('SELECT COUNT(*) AS n FROM rate_counters');
      equal((await h.call('POST', 'count/policy')).body, { counted: true }, 'counted, with no key');
      for (let i = 1; i < VISIT_COUNT_MAX.policy; i += 1) await h.call('POST', 'count/policy', { ip: '203.0.113.9' });
      equal((await h.call('POST', 'count/policy')).body, { counted: false }, 'the day is full');
      equal(total('policy'), VISIT_COUNT_MAX.policy, 'capped');
      equal(h.count('SELECT COUNT(*) AS n FROM rate_counters'), counters, 'no address kept, not even scrambled');
      const rows = h.db.sqlite.prepare('SELECT * FROM daily_counts').all();
      equal(Object.keys(rows[0]).sort(), ['count', 'day', 'what'], 'a day, what, and a number');
      h.now += 86_400_000;
      equal((await h.call('POST', 'count/policy')).body, { counted: true }, 'a new day');
      equal((await h.call('GET', 'count/policy')).status, 405, 'POST only');
      for (const what of ['shown', 'shown', 'notnow', 'invite', 'shared', 'shared']) equal((await h.call('POST', `count/${what}`)).body, { counted: true }, what);
      const all = Object.fromEntries(h.db.sqlite.prepare('SELECT what, SUM(count) AS n FROM daily_counts GROUP BY what').all().map((r) => [r.what, r.n]));
      equal([all.shown, all.notnow], [2, 1], 'the join window, and Not now');
      equal([all.invite, all.shared], [1, 2], 'a league’s invitation, and a shared result');
      for (const what of ['joined', 'left', 'constructor', 'other']) equal((await h.call('POST', `count/${what}`)).status, 404, `${what} can't be counted from outside`);
      equal(Number(all.joined), 2, 'joined is unchanged');
      const error = console.error;
      console.error = () => undefined;
      try {
        h.db.exec('DROP TABLE daily_counts;');
        equal(await h.call('POST', 'count/shown').then((r) => [r.status, r.body]), [200, { counted: false }], 'a count that fails is never an error');
      } finally {
        console.error = error;
      }
    },
  },
  {
    name: 'Beta API: the new daily totals keep every total counted before them',
    run: () => {
      const db = new NodeD1();
      const sql = (file: string): string => fs.readFileSync(new URL(`../../migrations/${file}`, import.meta.url), 'utf8');
      db.exec(sql('0001_init.sql'));
      db.exec(sql('0002_counting.sql'));
      db.exec("INSERT INTO daily_counts VALUES ('2026-12-10', 'joined', 5), ('2026-12-10', 'policy', 2), ('2026-12-11', 'left', 1)");
      const before = db.sqlite.prepare('SELECT * FROM daily_counts').all();
      db.exec(sql('0003_visits.sql'));
      equal(db.sqlite.prepare('SELECT * FROM daily_counts').all(), before, 'the same rows');
      // Again for the two of version 3 (0005), which also gives a round under way its details: nothing known of an older one.
      db.exec(sql('0004_own_accounts.sql'));
      db.exec("INSERT INTO daily_counts VALUES ('2026-12-12', 'shown', 9), ('2026-12-12', 'notnow', 4)");
      db.exec("INSERT INTO unfinished_rounds VALUES ('p1', 'r1', 'classic', 'world', 5, 2, '2026-12-12T10:00:00Z', '2026-12-12T10:01:00Z', 'phone', '1')");
      const later = db.sqlite.prepare('SELECT * FROM daily_counts').all();
      const round = db.sqlite.prepare('SELECT * FROM unfinished_rounds').get();
      db.exec(sql('0005_visits_and_games.sql'));
      equal([later.length, db.sqlite.prepare('SELECT * FROM daily_counts').all()], [5, later], 'every total again');
      equal(db.sqlite.prepare('SELECT * FROM unfinished_rounds').get(), { ...round, data: '{}' }, 'and the round under way');
    },
  },
  {
    name: 'Beta API: the places a posted Daily asked are kept, once; counting that fails never stops a player',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const q = await h.join();
      await play(h, p.key, 'world', rightAnswers('world'));
      await play(h, q.key, 'world', answersScoring('world', 2));
      const rows = h.db.sqlite.prepare('SELECT * FROM daily_questions').all() as Array<Record<string, string>>;
      equal([rows.length, rows[0].scope, rows[0].day, rows[0].data_version], [1, 'world', DAY, dataVersion('world')], 'one row per Daily');
      const asked = JSON.parse(rows[0].questions) as Array<{ dimension: string; id: string; name: string }>;
      equal(asked.map((a) => [a.dimension, a.id]), keys().scopes.world.days[DAY].map(([dimension, id]) => [dimension, id]), 'as the Daily asked them');
      check(asked.every((a) => a.name.length > 1 && a.name !== a.id), 'with their names');
      // The counting tables missing (a preview's database, before its migration): joining and posting still work.
      h.db.exec('DROP TABLE daily_counts; DROP TABLE daily_questions;');
      const error = console.error;
      console.error = () => undefined;
      try {
        const late = await h.join();
        equal((await play(h, late.key, 'china', rightAnswers('china'))).status, 200, 'posted');
      } finally {
        console.error = error;
      }
    },
  },
  {
    name: 'Beta API: Daily start token and post: re-scored, timed, ranked; a second post returns the first',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const first = await h.call('POST', `daily/world/${DAY}/start`, { key: p.key });
      h.now += 30_000;
      const again = await h.call('POST', `daily/world/${DAY}/start`, { key: p.key });
      equal(again.body, first.body, 'a second start returns the first');
      equal(first.body.startedAt, new Date(NOON).toISOString(), 'server time');
      h.now += 60_000;
      const answers = rightAnswers('world');
      const posted = await h.call('POST', `daily/world/${DAY}`, { key: p.key, body: { startId: first.body.startId, dataVersion: dataVersion('world'), answers } });
      const expected = scoreDaily(keys().scopes.world, DAY, answers);
      equal(posted.status, 200, `posted ${JSON.stringify(posted.body)}`);
      equal(posted.body, { score: expected.score, max: 25000, perQuestion: expected.perQuestion, rank: 1, of: 1, beatPercent: null }, 'result');
      check(expected.score > 20000, `right answers score high (${expected.score})`);
      const second = await h.call('POST', `daily/world/${DAY}`, { key: p.key, body: { startId: first.body.startId, dataVersion: dataVersion('world'), answers: answersScoring('world', 5) } });
      equal([second.status, second.body.error], [409, 'already_posted'], 'second post');
      equal((second.body.result as Record<string, unknown>).score, expected.score, 'the first result stands');
      const row = h.db.sqlite.prepare('SELECT * FROM daily_scores').get() as Record<string, unknown>;
      equal([row.untimed, row.seconds, row.streak, row.data_version], [0, 90, 0, dataVersion('world')], 'stored row: nothing in the two columns nobody reads');
      equal(JSON.parse(row.answers as string), answers, 'answers stored as sent');
    },
  },
  {
    name: 'Beta API: no time limit (22 Dec 2026): a Daily too fast is still refused; a slow one, one with a long question and one with no start all count, with every answer\'s time kept',
    run: async () => {
      const h = harness();
      const fast = await h.join();
      const tooFast = await play(h, fast.key, 'world', rightAnswers('world', DAY, 1), 5);
      equal([tooFast.status, tooFast.body.error], [400, 'bad_request'], 'under 10 s (server clock)');
      check(String(tooFast.body.message).includes('too quick'), 'message');
      const noStartFast = await h.call('POST', `daily/china/${DAY}`, { key: fast.key, body: { startId: null, dataVersion: dataVersion('china'), answers: rightAnswers('china', DAY, 1) } });
      equal(noStartFast.status, 400, 'under 10 s (device times), no start');
      equal(h.count('SELECT COUNT(*) AS n FROM daily_scores'), 0, 'nothing stored');

      const quick = await h.join();
      equal((await play(h, quick.key, 'world', answersScoring('world', 4), 120)).status, 200, 'two minutes');
      // Three hours from question 1 to the post: 36 times the old limit.
      const slow = await h.join();
      const slowPost = await play(h, slow.key, 'world', rightAnswers('world'), 3 * 3600);
      equal([slowPost.status, slowPost.body.rank, slowPost.body.of], [200, 1, 2], 'three hours: it counts, and takes its place');
      // Twenty minutes on one question: the old limit was 60 seconds.
      const longQuestion = await h.join();
      const answers = rightAnswers('world');
      answers[2] = { ...answers[2], seconds: 1200 };
      equal((await play(h, longQuestion.key, 'world', answers, 1300)).status, 200, 'a question of twenty minutes');
      const stored = h.db.sqlite.prepare('SELECT answers, seconds FROM daily_scores WHERE player_id = ?').get(longQuestion.id) as { answers: string; seconds: number };
      equal([(JSON.parse(stored.answers) as DailyAnswer[]).map((a) => a.seconds), stored.seconds], [[20, 20, 1200, 20, 20], 1300], 'each answer\'s own time is stored as sent, and the server\'s time from start to post');
      // No start: the phone had no connection at question 1. It used to be second-class.
      const noStart = await h.join();
      const unstarted = await h.call('POST', `daily/world/${DAY}`, { key: noStart.key, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world') } });
      equal([unstarted.status, unstarted.body.rank !== null], [200, true], 'no start id: it counts');
      const wrongStart = await h.join();
      equal(
        (await h.call('POST', `daily/world/${DAY}`, { key: wrongStart.key, body: { startId: 'abc', dataVersion: dataVersion('world'), answers: rightAnswers('world') } })).status,
        200,
        'unknown start id: it counts',
      );
      equal(h.count('SELECT COUNT(*) AS n FROM daily_scores'), 5, 'all five stored');
      equal(h.count('SELECT COUNT(*) AS n FROM daily_starts'), 4, 'and every start is still kept (the fast one\'s too)');
    },
  },
  {
    name: 'Beta API: a skipped question in a posted Daily counts 0 and the rest as ever; a Daily can be all skips',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const right = rightAnswers('world');
      const full = scoreDaily(keys().scopes.world, DAY, right);
      for (let i = 0; i < right.length; i += 1) check(full.perQuestion[i] > 0, `question ${i + 1} scores when answered`);
      const posted = await play(h, p.key, 'world', right.map((a, i) => (i === 2 ? { ...a, input: {} } : a)));
      equal(posted.status, 200, `posted ${JSON.stringify(posted.body)}`);
      equal(posted.body.perQuestion, full.perQuestion.map((score, i) => (i === 2 ? 0 : score)), 'each question');
      equal(posted.body.score, full.score - full.perQuestion[2], 'the total');
      const stored = h.db.sqlite.prepare('SELECT answers FROM daily_scores').get() as { answers: string };
      equal(JSON.parse(stored.answers)[2].input, {}, 'kept as skipped');
      const q = await h.join();
      const none = await play(h, q.key, 'china', rightAnswers('china').map((a) => ({ ...a, input: {} })));
      equal([none.status, none.body.score], [200, 0], 'all skipped');
    },
  },
  {
    name: 'Beta API: Daily day, data version and answers are checked (wrong day, 1 hour grace, stale data, bad answers)',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const post = (day: string, body: Record<string, unknown>) => h.call('POST', `daily/world/${day}`, { key: p.key, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world', day), ...body } });
      equal((await post('2026-12-07', {})).body.error, 'wrong_day', 'yesterday');
      equal((await post('2026-12-09', {})).body.error, 'wrong_day', 'tomorrow');
      equal((await h.call('POST', 'daily/world/2026-13-01', { key: p.key, body: {} })).body.error, 'bad_request', 'not a date');
      equal((await h.call('POST', `daily/mars/${DAY}`, { key: p.key, body: {} })).body.error, 'not_found', 'unknown scope');
      equal((await post(DAY, { dataVersion: '0000000000000000' })).body.error, 'stale_data', 'stale data');
      equal((await post(DAY, { answers: rightAnswers('world').slice(0, 4) })).body.error, 'bad_request', 'four answers');
      equal((await post(DAY, { answers: rightAnswers('world').reverse() })).body.error, 'bad_request', 'wrong order');
      const missing = rightAnswers('world').map((a) => (a.dimension === 'capital' ? { ...a, input: { text: '  ' } } : a));
      equal((await post(DAY, { answers: missing })).body.error, 'bad_request', 'empty answer');
      const extra = rightAnswers('world').map((a, i) => (i === 0 ? { ...a, score: 5000 } : a));
      equal((await post(DAY, { answers: extra })).body.error, 'bad_request', 'a client score is not accepted');
      const china = rightAnswers('china').map((a) => (a.dimension === 'chineseName' ? { ...a, input: { pickedId: 'CN-XX' } } : a));
      if (keys().scopes.china.days[DAY].some(([d]) => d === 'chineseName')) {
        equal((await h.call('POST', `daily/china/${DAY}`, { key: p.key, body: { startId: null, dataVersion: dataVersion('china'), answers: china } })).body.error, 'bad_request', 'a pick outside the options');
      }
      equal(h.count('SELECT COUNT(*) AS n FROM daily_scores'), 0, 'nothing stored');
      // Grace: at 00:30 UTC yesterday's Daily can still be posted; at 01:30 it can't.
      h.now = Date.parse('2026-12-09T00:30:00Z');
      equal((await post(DAY, {})).status, 200, 'grace hour');
      const q = await h.join();
      h.now = Date.parse('2026-12-09T01:30:00Z');
      equal((await h.call('POST', `daily/world/${DAY}`, { key: q.key, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world') } })).body.error, 'wrong_day', 'after the grace hour');
    },
  },
  {
    name: 'COR-5: a Daily post with the unit ids it was played with: different ones are refused, not re-scored',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const post = (body: Record<string, unknown>) => h.call('POST', `daily/world/${DAY}`, { key: p.key, body: { startId: null, dataVersion: dataVersion('world'), answers: rightAnswers('world'), ...body } });
      const ids = keys().scopes.world.days[DAY].map(([, id]) => id);
      const older = 'This Daily was played with older data, so it can’t be posted.';
      const moved = await post({ unitIds: [...ids.slice(1), ids[0]] });
      equal([moved.body.error, moved.body.message], ['stale_data', older], 'unit ids differ: refused, and reloading won’t help');
      equal((await post({ dataVersion: '0000000000000000', unitIds: ids })).body.message, older, 'a stored older version');
      equal((await post({ unitIds: ids.slice(0, 4) })).body.error, 'stale_data', 'four unit ids');
      equal((await post({ unitIds: 'FRA' })).body.error, 'bad_request', 'unit ids must be a list');
      equal(h.count('SELECT COUNT(*) AS n FROM daily_scores'), 0, 'nothing stored');
      equal((await post({ unitIds: ids })).status, 200, 'the right unit ids: posted');
    },
  },
  {
    name: 'Beta API: daily boards: top rows, ties, count, "you beat N%", own row, 30 s cache only without a key',
    run: async () => {
      const h = harness();
      const players = [];
      for (const misses of [0, 1, 1, 3, 5]) {
        const p = await h.join();
        const reply = await play(h, p.key, 'world', answersScoring('world', misses));
        players.push({ ...p, score: reply.body.score as number, reply });
      }
      const scores = players.map((p) => p.score);
      check(scores[0] > scores[1] && scores[1] === scores[2] && scores[2] > scores[3] && scores[3] >= scores[4], `scores ${scores}`);
      const last = players[4].reply.body;
      equal([last.of, last.rank], [5, 5], 'last poster sees 5 players');
      equal(players[3].reply.body.beatPercent, 0, 'the 4th poster beat nobody yet');
      const top = await h.call('GET', `board/daily/world/${DAY}`);
      equal(top.headers.get('Cache-Control'), 'public, max-age=30', 'public board cached 30 s');
      equal(top.body.count, 5, 'count');
      equal((top.body.rows as Array<{ rank: number }>).map((r) => r.rank), [1, 2, 2, 4, 5], 'ties share a rank');
      equal(top.body.me, null, 'no key, no me');
      const mine = await h.call('GET', `board/daily/world/${DAY}`, { key: players[3].key });
      equal(mine.headers.get('Cache-Control'), 'private, no-store', 'keyed: not cached');
      equal((mine.body.me as { rank: number; playerId: string }).playerId, players[3].id, 'me');
      // P-01: a key nobody has is answered like no key, cached the same.
      const stranger = await h.call('GET', `board/daily/world/${DAY}`, { key: h.newKey() });
      equal([stranger.headers.get('Cache-Control'), stranger.body.me, stranger.body.count], ['public, max-age=30', null, 5], 'unknown key: public');
      // "You beat N%": others with a lower score / all the others.
      const china = await h.join();
      const chinaPost = await play(h, china.key, 'china', rightAnswers('china'));
      equal([chinaPost.body.rank, chinaPost.body.of, chinaPost.body.beatPercent], [1, 1, null], 'separate board per scope');
      const late = await h.join();
      const latePost = await play(h, late.key, 'world', answersScoring('world', 1));
      equal([latePost.body.rank, latePost.body.of, latePost.body.beatPercent], [2, 6, 40], 'beat 2 of the 5 others');
      equal((await h.call('GET', 'board/daily/world/2026-12-01')).body, { rows: [], me: null, count: 0 }, 'an empty day');
    },
  },
  {
    name: 'Beta API: a board longer than 100 rows: the top 100, the full count, and "me" below them (audit P-01)',
    run: async () => {
      const h = harness();
      const me = await h.join();
      await play(h, me.key, 'world', answersScoring('world', 5));
      const insert = h.db.sqlite.prepare(
        "INSERT INTO players (id, key_hash, name, name_kind, terms_version, terms_accepted_at, created_at, last_seen_day) VALUES (?, ?, 'Amber Heron 27', 'madeup', 1, '2026-12-01', '2026-12-01', '2026-12-01')",
      );
      const score = h.db.sqlite.prepare(
        'INSERT INTO daily_scores (player_id, scope, day, score, max, per_question, answers, data_version, seconds, posted_at, untimed, streak) ' +
          'SELECT ?, scope, day, 20000, max, per_question, answers, data_version, seconds, posted_at, untimed, 1 FROM daily_scores WHERE player_id = ?',
      );
      for (let i = 0; i < 120; i += 1) {
        const id = `p${String(i).padStart(15, '0')}`;
        insert.run(id, `hash${i}`);
        score.run(id, me.id);
      }
      const board = await h.call('GET', `board/daily/world/${DAY}`, { key: me.key });
      equal([(board.body.rows as unknown[]).length, board.body.count], [100, 121], 'top 100 of 121');
      equal((board.body.me as { rank: number }).rank, 121, 'me, last');
      const empty = await h.call('GET', 'board/daily/world/2026-12-01');
      equal([empty.body.count, empty.body.me], [0, null], 'an empty board');
    },
  },
  {
    name: 'Beta API: joining twice at once with one key makes one player (audit C-06)',
    run: async () => {
      const h = harness();
      const key = h.newKey();
      const body = { name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION };
      const [one, two] = await Promise.all([h.call('POST', 'beta/join', { key, body }), h.call('POST', 'beta/join', { key, body })]);
      equal([one.status, two.status], [200, 200], 'both answered');
      equal(one.body.playerId, two.body.playerId, 'the same player');
      equal(h.count('SELECT COUNT(*) AS n FROM players'), 1, 'one row');
    },
  },
  {
    name: 'Beta API: a 200-character answer and a question left open over a day are accepted (audit C-04)',
    run: async () => {
      const h = harness();
      const a = await h.join();
      const typed = rightAnswers('world').findIndex((x) => x.input.text !== undefined);
      check(typed >= 0, 'a typed answer in the Daily');
      const withText = (n: number) => rightAnswers('world').map((x, i) => (i === typed ? { ...x, input: { text: 'x'.repeat(n) } } : x));
      const answers = withText(200).map((x, i) => (i === (typed + 1) % 5 ? { ...x, seconds: 90_000 } : x));
      const posted = await play(h, a.key, 'world', answers);
      equal(posted.status, 200, `posted ${JSON.stringify(posted.body)}`);
      const tooLong = await h.join();
      equal((await play(h, tooLong.key, 'world', withText(201))).body.error, 'bad_request', '201 characters is too many');
    },
  },
  {
    name: 'Beta API: yesterday posted after today, in the hour after midnight, counts in the league\'s week, on its own day (audit C-02)',
    run: async () => {
      const h = harness();
      const a = await h.join();
      h.now = Date.parse('2026-12-08T10:00:00Z');
      await play(h, a.key, 'world', answersScoring('world', 1, '2026-12-08'), 60, '2026-12-08');
      // Just after midnight: today's first, then yesterday's (still open until 01:00).
      h.now = Date.parse('2026-12-10T00:05:00Z');
      await play(h, a.key, 'world', answersScoring('world', 1, '2026-12-10'), 60, '2026-12-10');
      h.now = Date.parse('2026-12-10T00:20:00Z');
      await play(h, a.key, 'world', answersScoring('world', 1, '2026-12-09'), 60, '2026-12-09');
      const league = (await h.call('POST', 'league', { key: a.key, body: { name: 'Map Club' } })).body as League;
      equal([league.day, league.week.world[0].days.map((marks) => marks !== null)], ['2026-12-10', [false, true, true, true, false, false, false]], 'Tuesday, Wednesday and Thursday');
    },
  },
  {
    name: 'Beta API: the public weekly board: points from both Dailies, with their marks',
    run: async () => {
      const h = harness();
      const a = await h.join();
      const b = await h.join();
      let pointsA = 0;
      let marksA = 0;
      const start = Date.parse('2026-12-07T10:00:00Z'); // Monday
      for (let d = 0; d < 3; d += 1) {
        const day = new Date(start + d * 86_400_000).toISOString().slice(0, 10);
        h.now = start + d * 86_400_000;
        for (const [scope, right] of [['world', 1], ['china', 2]] as const) {
          const posted = (await play(h, a.key, scope, answersScoring(scope, right, day), 60, day)).body as { score: number; perQuestion: number[] };
          pointsA += posted.score;
          marksA += marksOfDay(posted.perQuestion);
        }
        if (d !== 1) await play(h, b.key, 'world', rightAnswers('world', day), 60, day);
      }
      const points = await h.call('GET', 'board/week/points', { key: a.key });
      const row = (id: string) => (points.body.rows as Array<{ playerId: string; score: number; marks: number }>).find((r) => r.playerId === id)!;
      equal([row(a.id).score, row(a.id).marks, row(b.id).marks], [pointsA, marksA, 100], 'the week\'s scores, both scopes; two perfect days are 50 marks each');
      equal([points.body.count, (points.body.me as { marks?: number }).marks], [2, marksA], 'two players, and the player\'s own row');
      const dayBoard = await h.call('GET', 'board/daily/world/2026-12-09', { key: a.key });
      equal((dayBoard.body.rows as Array<{ playerId: string; marks?: number }>).find((r) => r.playerId === b.id)!.marks, 50, 'a day\'s row carries its marks');
      equal((await h.call('GET', 'board/week/points?week=2026-11-30')).body.count, 0, 'last week');
      equal((await h.call('GET', 'board/week/points?week=2026-12-08')).body.error, 'bad_request', 'week must be a Monday');
      equal((await h.call('GET', 'board/week/streak')).body.error, 'bad_request', 'no streak board any more');
    },
  },
  {
    name: 'Beta API: a league\'s tables: each answer\'s marks and never the answers; a time only on a perfect day or to settle a tie; the week is the best six days, a table for each Daily',
    run: async () => {
      const h = harness();
      const a = await h.join();
      const b = await h.join();
      const c = await h.join();
      const code = (await h.call('POST', 'league', { key: a.key, body: { name: 'Map Club' } })).body.code as string;
      for (const p of [b, c]) await h.call('POST', 'league/join', { key: p.key, body: { code } });
      const view = async (key = a.key) => (await h.call('GET', `league/${code}`, { key })).body as League;
      const start = Date.parse('2026-12-07T10:00:00Z'); // Monday
      const dayOf = (d: number): string => new Date(start + d * 86_400_000).toISOString().slice(0, 10);

      // Monday: A and B perfect, B the quicker by its answers' own times (its clock from start to post is longer).
      h.now = start;
      await play(h, a.key, 'world', rightAnswers('world', dayOf(0), 20.4), 110, dayOf(0));
      await play(h, b.key, 'world', rightAnswers('world', dayOf(0), 8.3), 900, dayOf(0));
      const cPost = (await play(h, c.key, 'world', answersScoring('world', 2, dayOf(0)), 60, dayOf(0))).body as { score: number; perQuestion: number[] };
      const monday = await view();
      const today = new Map(monday.today.world.map((r) => [r.playerId, r]));
      equal(today.get(a.id), { playerId: a.id, marks: 50, exact: 25_000, answers: [10, 10, 10, 10, 10], seconds: 102 }, 'a perfect day, with its time');
      equal(today.get(b.id)!.seconds, 42, 'the five answers\' own times (41.5 s), in whole seconds');
      equal(today.get(c.id), { playerId: c.id, marks: marksOfDay(cPost.perQuestion), exact: cPost.score, answers: cPost.perQuestion.map((s) => Math.floor(s / 500)) }, 'any other day: marks, and no time');
      equal([monday.day, monday.today.china], [dayOf(0), []], 'the day, and nobody in 中国 yet');
      const total = new Map(monday.week.world.map((r) => [r.playerId, r.seconds ?? null]));
      equal([a, b, c].map((p) => total.get(p.id)), [102, 42, null], 'level for the week: the total time that settles it, and no one else\'s');
      check(!/"input"|"text"|"point"|pickedId|hintUsed/.test(JSON.stringify(monday)), 'never what was answered');

      // Tuesday: B and C level on marks and on the exact score, short of perfect: only they show a time.
      h.now = start + 86_400_000;
      await play(h, a.key, 'world', answersScoring('world', 1, dayOf(1)), 60, dayOf(1));
      for (const p of [b, c]) await play(h, p.key, 'world', answersScoring('world', 3, dayOf(1)), 60, dayOf(1));
      equal((await view()).today.world.map((r) => [r.playerId, r.seconds ?? null]).sort(), [[a.id, null], [b.id, 100], [c.id, 100]].sort(), 'the time that settles a tie');

      // The rest of the week, 中国 on two days of it. A plays all seven; B misses Sunday.
      const marks: number[] = [50];
      for (let d = 2; d < 7; d += 1) {
        h.now = start + d * 86_400_000;
        await play(h, a.key, 'world', answersScoring('world', d === 4 ? 5 : 1, dayOf(d)), 60, dayOf(d));
        if (d < 6) await play(h, b.key, 'world', rightAnswers('world', dayOf(d)), 60, dayOf(d));
        if (d < 4) await play(h, a.key, 'china', rightAnswers('china', dayOf(d)), 60, dayOf(d));
      }
      const sunday = await view();
      const week = sunday.week.world.find((r) => r.playerId === a.id)!;
      const stored = h.db.sqlite.prepare("SELECT per_question, score FROM daily_scores WHERE player_id = ? AND scope = 'world' ORDER BY day").all(a.id) as Array<{ per_question: string; score: number }>;
      const days = stored.map((r) => marksOfDay(JSON.parse(r.per_question) as number[]));
      equal([week.days, days[0]], [days, marks[0]], 'every day\'s marks, Monday first');
      equal(week.dropped, 4, 'Friday, the worst of the seven, falls away');
      equal([week.marks, week.exact], [days.reduce((s, m) => s + m, 0) - days[4], stored.reduce((s, r) => s + r.score, 0) - stored[4].score], 'the other six, added');
      check(sunday.week.world.every((r) => r.seconds === undefined), 'nobody level for the week: no total is sent');
      const b6 = sunday.week.world.find((r) => r.playerId === b.id)!;
      equal([b6.dropped, b6.days[6]], [null, null], 'six days: all count, and Sunday is empty');
      equal(sunday.week.china.map((r) => [r.playerId, r.marks, r.days]), [[a.id, 100, [null, null, 50, 50, null, null, null]]], '中国 has its own week');

      // Two who have played seven perfect days: the slowest of each falls away, and the other six are added.
      const [d1, d2] = [await h.join(), await h.join()];
      for (const p of [d1, d2]) await h.call('POST', 'league/join', { key: p.key, body: { code } });
      const times: Array<[typeof d1, number[]]> = [[d1, [8, 8, 8, 8, 8, 8, 8]], [d2, [9, 9, 9, 12, 9, 9, 4]]];
      for (let d = 0; d < 7; d += 1) {
        h.now = start + 7 * 86_400_000 + d * 86_400_000;
        for (const [p, each] of times) await play(h, p.key, 'world', rightAnswers('world', dayOf(7 + d), each[d]), 120, dayOf(7 + d));
      }
      const second = (await view()).week.world;
      const perfect = [d1, d2].map((p) => second.find((r) => r.playerId === p.id)!);
      equal(perfect.map((r) => [r.marks, r.dropped, r.seconds]), [[300, 6, 240], [300, 3, 245]], 'six days\' time; a quick Sunday counts');

      // A new week starts empty. Another league's players are never in it.
      h.now = start + 14 * 86_400_000;
      equal([(await view()).week.world, (await view()).today.world], [[], []], 'Monday again');
      const outsider = await h.join();
      await play(h, outsider.key, 'world', rightAnswers('world', dayOf(14)), 60, dayOf(14));
      equal((await view()).today.world, [], 'not in the league, not in its table');

      // A player who has only agreed to the older text can't read what a league now shows, and an older copy of
      // EarthQuiz couldn't draw it: it is asked to update. The league is still listed, and can be left.
      h.db.sqlite.prepare('UPDATE players SET terms_version = ? WHERE id = ?').run(BETA_TERMS_VERSION - 1, c.id);
      equal((await h.call('GET', `league/${code}`, { key: c.key })).body.error, 'terms_outdated', 'the older text');
      equal((await h.call('GET', 'leagues/me', { key: c.key })).status, 200, 'still listed');
      equal((await h.call('DELETE', `league/${code}/me`, { key: c.key })).body, { left: true }, 'and can be left');
    },
  },
  {
    name: 'Beta API: the public boards hidden: closed to everyone, with and without a key, while leagues and posting work',
    run: async () => {
      const h = harness(true, null);
      const p = await h.join();
      const code = (await h.call('POST', 'league', { key: p.key, body: { name: 'Map Club' } })).body.code as string;
      const posted = await play(h, p.key, 'world', rightAnswers('world'));
      equal(posted.status, 200, 'posting');
      for (const key of [undefined, p.key]) {
        for (const route of [`board/daily/world/${DAY}`, `board/daily/china/${DAY}`, 'board/week/points', 'board/week/points?week=2026-12-07']) {
          const reply = await h.call('GET', route, { key });
          equal([reply.status, reply.body.error], [404, 'not_found'], `${route} ${key ? 'with' : 'without'} a key`);
          check(!JSON.stringify(reply.body).includes(p.id), `${route}: nobody named`);
        }
      }
      const league = (await h.call('GET', `league/${code}`, { key: p.key })).body as League;
      equal([league.today.world.length, league.week.world.length, league.today.china.length], [1, 1, 0], 'the league’s own tables');
    },
  },
  {
    name: 'Beta API: the public boards reopened: only Dailies and weeks from that Monday on, never scores posted to leagues before it',
    run: async () => {
      const h = harness(true, '2026-12-14');
      const p = await h.join();
      h.now = Date.parse('2026-12-13T12:00:00Z'); // the Sunday before
      await play(h, p.key, 'world', rightAnswers('world', '2026-12-13'), 60, '2026-12-13');
      equal((await h.call('GET', 'board/daily/world/2026-12-13')).status, 404, 'a league-only Daily, that day');
      equal((await h.call('GET', 'board/week/points')).status, 404, 'a league-only week');
      h.now = Date.parse('2026-12-14T12:00:00Z');
      const score = (await play(h, p.key, 'world', rightAnswers('world', '2026-12-14'), 60, '2026-12-14')).body.score;
      equal((await h.call('GET', 'board/daily/world/2026-12-14')).body.count, 1, 'the first public Daily');
      equal((await h.call('GET', 'board/daily/world/2026-12-13')).status, 404, 'the Daily before it, still');
      const points = await h.call('GET', 'board/week/points');
      equal((points.body.rows as Array<{ score: number }>).map((r) => r.score), [score], 'the week’s points: from Monday only');
      equal((await h.call('GET', 'board/week/points?week=2026-12-07')).status, 404, 'the week before, still');
    },
  },
  {
    name: 'Beta API: the public boards open on a Monday or not at all (the weekly boards would be part league-only)',
    run: () => {
      check(PUBLIC_BOARDS_FROM === null || (/^\d{4}-\d{2}-\d{2}$/.test(PUBLIC_BOARDS_FROM) && new Date(`${PUBLIC_BOARDS_FROM}T00:00:00Z`).getUTCDay() === 1), `PUBLIC_BOARDS_FROM ${PUBLIC_BOARDS_FROM}`);
      equal([isPublicDay('2026-12-14', null), isPublicDay('2026-12-13', '2026-12-14'), isPublicDay('2026-12-14', '2026-12-14')], [false, false, true], 'which days are public');
    },
  },
  {
    name: 'Beta API: leagues: create, join by code, its tables for members only, full at 50, at most 10, leave',
    run: async () => {
      const h = harness();
      const owner = await h.join();
      const created = await h.call('POST', 'league', { key: owner.key, body: { name: 'Map Club' } });
      equal(created.status, 200, `create ${JSON.stringify(created.body)}`);
      const code = created.body.code as string;
      check(/^[0-9A-HJKMNP-TV-Z]{6}$/.test(code), `Crockford code ${code}`);
      equal([created.body.name, created.body.members], ['Map Club', 1], 'league');
      const friend = await h.join();
      // An invitation link shows the league's name before joining, to anyone with its code.
      const invitation = (who: string | undefined, c = code) => h.call('GET', `league/${c}/invite`, { key: who });
      equal((await invitation(friend.key)).body, { code, name: 'Map Club', members: 1, joined: false }, 'invited');
      equal((await invitation(owner.key)).body.joined, true, 'already in it');
      equal((await invitation(friend.key, 'ZZZZZZ')).body.error, 'not_found', 'no such invitation');
      equal((await invitation(undefined)).body, { code, name: 'Map Club', members: 1, joined: false }, 'someone new to EarthQuiz');
      equal(h.count('SELECT COUNT(*) AS n FROM league_members'), 1, 'looking joins nothing');
      const typed = `${code.slice(0, 3).toLowerCase()}-${code.slice(3)}`.replace(/0/g, 'o').replace(/1/g, 'l');
      equal(normaliseCode(typed), code, 'codes as typed');
      h.now += 1000; // after the owner: they're listed in the order they joined
      const joined = await h.call('POST', 'league/join', { key: friend.key, body: { code: typed } });
      equal(joined.body.members, 2, 'joined');
      equal((await h.call('POST', 'league/join', { key: friend.key, body: { code } })).body.members, 2, 'joining twice changes nothing');
      await play(h, owner.key, 'world', rightAnswers('world'));
      await h.call('POST', `daily/world/${DAY}`, { key: friend.key, body: { startId: null, dataVersion: dataVersion('world'), answers: answersScoring('world', 2) } });
      const outsider = await h.join();
      await play(h, outsider.key, 'world', rightAnswers('world'));
      const league = await h.call('GET', `league/${code}`, { key: friend.key });
      equal((league.body as League).today.world.map((r) => r.playerId).sort(), [owner.id, friend.id].sort(), 'members only');
      const everyone = (league.body.players as Array<{ playerId: string; name: string }>).map((p) => p.playerId);
      equal(everyone, [owner.id, friend.id], 'everyone in it, in the order they joined');
      equal((await h.call('GET', `league/${code}`, { key: outsider.key })).body.error, 'not_found', 'members only');
      equal((await h.call('GET', 'league/ZZZZZZ', { key: owner.key })).body.error, 'not_found', 'unknown code');
      equal((await h.call('POST', 'league/join', { key: owner.key, body: { code: 'nope' } })).body.error, 'not_found', 'bad code');
      equal((await h.call('GET', 'leagues/me', { key: friend.key })).body, { leagues: [{ code, name: 'Map Club', members: 2 }] }, 'my leagues');
      equal((await h.call('POST', 'league', { key: owner.key, body: { name: 'f u c k' } })).body.error, 'name_rejected', 'league names are checked');

      // A player not seen for 30 days isn't shown or counted (WM, 18 Dec 2026), to anyone but themself; nobody is removed,
      // and they are back the day they are seen again.
      const seen = (id: string, day: string) => h.db.sqlite.prepare('UPDATE players SET last_seen_day = ? WHERE id = ?').run(day, id);
      const shown = async (who: { key: string }) => {
        const view = (await h.call('GET', `league/${code}`, { key: who.key })).body as { members: number; players: Array<{ playerId: string }> };
        return [view.members, view.players.map((p) => p.playerId)];
      };
      const today = new Date(h.now).toISOString().slice(0, 10);
      const daysAgo = (n: number) => new Date(h.now - n * 86_400_000).toISOString().slice(0, 10);
      seen(owner.id, daysAgo(30));
      equal(await shown(friend), [2, [owner.id, friend.id]], 'seen 30 days ago: still shown');
      seen(owner.id, daysAgo(31));
      equal(await shown(friend), [1, [friend.id]], 'not seen for 31 days: off the list and the count');
      equal(await shown(owner), [2, [owner.id, friend.id]], 'but they see themself');
      equal((await h.call('GET', 'leagues/me', { key: friend.key })).body, { leagues: [{ code, name: 'Map Club', members: 1 }] }, 'my leagues counts the same');
      equal((await h.call('GET', 'leagues/me', { key: owner.key })).body, { leagues: [{ code, name: 'Map Club', members: 2 }] }, 'and theirs counts them');
      equal((await invitation(undefined)).body.members, 1, 'so does an invitation');
      equal(h.count('SELECT COUNT(*) AS n FROM league_members'), 2, 'nobody was removed');
      seen(owner.id, today);
      equal(await shown(friend), [2, [owner.id, friend.id]], 'seen again: shown again');

      // Full at 50.
      const leagueId = (h.db.sqlite.prepare('SELECT id FROM leagues WHERE code = ?').get(code) as { id: number }).id;
      for (let i = 0; i < 48; i += 1) h.db.sqlite.prepare("INSERT INTO league_members VALUES (?, ?, '2026-12-08')").run(leagueId, `f${String(i).padStart(15, '0')}`);
      const full = await h.call('POST', 'league/join', { key: outsider.key, body: { code } });
      equal([full.status, full.body.error], [409, 'league_full'], 'full');
      // At most 10 leagues per player (5 creations a day, so over two days).
      const busy = await h.join();
      for (let i = 0; i < 10; i += 1) {
        if (i === 5) h.now += 86_400_000;
        equal((await h.call('POST', 'league', { key: busy.key, body: { name: `League ${i}` } })).status, 200, `league ${i}`);
      }
      h.now += 86_400_000;
      equal((await h.call('POST', 'league', { key: busy.key, body: { name: 'One more' } })).body.error, 'too_many_leagues', 'eleventh');
      // C-06: one short of the limit, two joins at once, and only one gets in.
      const lonelyCode = async () => (await h.call('POST', 'league', { key: (await h.join()).key, body: { name: 'Other' } })).body.code as string;
      const codes = [await lonelyCode(), await lonelyCode()];
      h.db.sqlite.prepare('DELETE FROM league_members WHERE player_id = ? AND league_id = (SELECT MIN(league_id) FROM league_members WHERE player_id = ?)').run(busy.id, busy.id);
      const both = await Promise.all(codes.map((c) => h.call('POST', 'league/join', { key: busy.key, body: { code: c } })));
      equal(both.map((r) => r.status).sort(), [200, 409], 'one in, one refused');
      equal(h.count('SELECT COUNT(*) AS n FROM league_members WHERE player_id = ?', busy.id), 10, 'never more than 10');
      // Leaving; the last member leaving deletes the league.
      equal((await h.call('DELETE', `league/${code}/me`, { key: friend.key })).body, { left: true }, 'left');
      equal((await h.call('GET', 'leagues/me', { key: friend.key })).body, { leagues: [] }, 'no leagues');
      const lonely = (await h.call('POST', 'league', { key: friend.key, body: { name: 'Solo' } })).body.code as string;
      await h.call('DELETE', `league/${lonely}/me`, { key: friend.key });
      equal(h.count('SELECT COUNT(*) AS n FROM leagues WHERE code = ?', lonely), 0, 'empty league deleted');
    },
  },
  {
    name: 'Beta API: a reported own name shows as a made-up stand-in until reviewed',
    run: async () => {
      const h = harness();
      const named = await h.join('Captain Maps', 'own');
      const madeUp = await h.join('Quiet Otter 42');
      const reporter = await h.join();
      await play(h, named.key, 'world', rightAnswers('world'));
      await play(h, madeUp.key, 'world', answersScoring('world', 1));
      const names = async () => ((await h.call('GET', `board/daily/world/${DAY}`)).body.rows as Array<{ name: string }>).map((r) => r.name);
      equal(await names(), ['Captain Maps', 'Quiet Otter 42'], 'before');
      // S-03: your own name can't be reported, and a reporter who hasn't posted a Daily doesn't hide one.
      equal((await h.call('POST', 'report-name', { key: named.key, body: { playerId: named.id } })).body.error, 'bad_request', 'not yourself');
      equal((await h.call('POST', 'report-name', { key: reporter.key, body: { playerId: named.id } })).body, { reported: true }, 'reported by a new account');
      equal(await names(), ['Captain Maps', 'Quiet Otter 42'], 'kept for review, still shown');
      await play(h, reporter.key, 'world', answersScoring('world', 4));
      equal((await h.call('POST', 'report-name', { key: madeUp.key, body: { playerId: named.id } })).body, { reported: true }, 'reported');
      equal((await h.call('POST', 'report-name', { key: reporter.key, body: { playerId: named.id } })).status, 200, 'reporting twice is fine');
      equal((await h.call('POST', 'report-name', { key: reporter.key, body: { playerId: madeUp.id } })).status, 200, 'made-up names can be reported');
      equal((await h.call('POST', 'report-name', { key: reporter.key, body: { playerId: 'ffffffffffffffff' } })).body.error, 'not_found', 'unknown player');
      equal((await names()).slice(0, 2), [standInName(named.id), 'Quiet Otter 42'], 'after: stand-in for the own name only');
      equal(h.count('SELECT COUNT(*) AS n FROM name_reports'), 3, 'reports kept for review');
      equal((await h.call('GET', 'beta/me', { key: named.key })).body.name, 'Captain Maps', 'the player still sees their own name');
      h.db.exec('UPDATE players SET reported = 0'); // WM reviewed it
      equal((await names())[0], 'Captain Maps', 'after review');
    },
  },
  {
    // WM, 24 Dec 2026: a box in Settings (migrations/0007, server/api/feedback.ts).
    name: 'Beta API: feedback is kept as typed under the tester who sent it, and only from one who is in the beta on its current text',
    run: async () => {
      const h = harness();
      const [p, other, third] = [await h.join(), await h.join(), await h.join()];
      const send = (key: string | undefined, body: unknown) => h.call('POST', 'feedback', { key, body });
      const rows = () => h.db.sqlite.prepare('SELECT player_id, at, text, device, app_version FROM feedback ORDER BY id').all();
      const typed = '  The dial is quick once you know it.\r\n\r\n\tOn Pinpoint, small islands are hard to hit: 圣马力诺 \u0007too.\rSo is 🇸🇲.  ';
      equal((await send(p.key, { text: typed, device: 'small', appVersion: '0.7.0' })).body, { sent: true }, 'sent');
      equal(
        rows(),
        [{ player_id: p.id, at: new Date(h.now).toISOString(), text: 'The dial is quick once you know it.\n\n\tOn Pinpoint, small islands are hard to hit: 圣马力诺 too.\nSo is 🇸🇲.', device: 'small', app_version: '0.7.0' }],
        'as typed, less the space at its ends and what can’t be shown; the time is the server’s',
      );
      h.now += 60_000;
      equal((await send(p.key, { text: 'x'.repeat(FEEDBACK_MAX), device: 'phone', appVersion: '1' })).status, 200, 'as long as the box allows');
      equal((await send(other.key, { text: 'Second thoughts.', device: 'desktop', appVersion: '1' })).status, 200, 'another tester');
      equal(rows().map((r) => (r as { player_id: string }).player_id), [p.id, p.id, other.id], 'each under its own tester, the same thing twice is two');
      // Refused, with nothing stored.
      const refused: Array<[body: unknown, why: string]> = [
        [{ text: 'x'.repeat(FEEDBACK_MAX + 1), device: 'phone', appVersion: '1' }, 'too long'],
        [{ text: ' \n\t ', device: 'phone', appVersion: '1' }, 'nothing but space'],
        [{ text: '', device: 'phone', appVersion: '1' }, 'empty'],
        [{ text: '\u200B \u200D\uFEFF\n\u2060', device: 'phone', appVersion: '1' }, 'nothing that shows: zero-width characters'],
        [{ text: 7, device: 'phone', appVersion: '1' }, 'not text'],
        [{ device: 'phone', appVersion: '1' }, 'no text'],
        [{ text: 'Hello', device: 'watch', appVersion: '1' }, 'an unknown device'],
        [{ text: 'Hello', device: 'phone' }, 'no version'],
        [{ text: 'Hello', device: 'phone', appVersion: '1', screen: '#/settings' }, 'a field the request doesn’t have'],
        [{ text: 'Hello', device: 'phone', appVersion: '1', playerId: other.id }, 'someone else’s id'],
      ];
      for (const [body, why] of refused) equal([(await send(third.key, body)).status, rows().length], [400, 3], why);
      equal([(await send(undefined, { text: 'Hello', device: 'phone', appVersion: '1' })).body.error, (await send(h.newKey(), { text: 'Hello', device: 'phone', appVersion: '1' })).body.error], ['unauthorised', 'not_joined'], 'no key, and a key that never joined');
      h.db.exec(`UPDATE players SET terms_version = 0 WHERE id = '${other.id}'`);
      equal((await send(other.key, { text: 'Hello', device: 'phone', appVersion: '1' })).body.error, 'terms_outdated', 'not before the new text is accepted');
      equal(rows().length, 3, 'none of those was kept');
      // A day's limit for one device (a request that is refused counts too); the next day it's open again.
      h.now += 86_400_000;
      const [{ max }] = LIMITS.feedback;
      for (let i = 0; i < max; i += 1) equal((await send(p.key, { text: `Note ${i}`, device: 'phone', appVersion: '1' })).status, 200, `number ${i + 1} of the day`);
      const over = await send(p.key, { text: 'One too many', device: 'phone', appVersion: '1' });
      equal([over.status, over.body.error], [429, 'rate_limited'], 'over the day’s limit');
      equal(h.count('SELECT COUNT(*) AS n FROM feedback WHERE player_id = ?', p.id), 2 + max, 'and not kept');
      h.now += 2 * 3_600_000; // the harness starts at noon: two hours on is the same day
      equal((await send(p.key, { text: 'Two hours later', device: 'phone', appVersion: '1' })).status, 429, 'nor later that day');
      h.now += 86_400_000;
      equal((await send(p.key, { text: 'A new day', device: 'phone', appVersion: '1' })).status, 200, 'the next day');
      equal(h.count('SELECT COUNT(*) AS n FROM players WHERE id = ? AND last_seen_day = ?', p.id, new Date(h.now).toISOString().slice(0, 10)), 1, 'sending it counts as using EarthQuiz that day');
    },
  },
  {
    name: 'Beta API: a mistake reported in a question is kept once for each tester and question, with their note',
    run: async () => {
      const h = harness();
      const [p, other] = [await h.join(), await h.join()];
      const QUESTION = { mode: 'daily', scope: 'world', place: 'FRA', asking: 'population' };
      const send = (key: string | undefined, body: unknown) => h.call('POST', 'report-question', { key, body: { device: 'phone', appVersion: '1', ...(body as object) } });
      const rows = () => h.db.sqlite.prepare('SELECT player_id, mode, scope, place, asking, note, at FROM question_reports ORDER BY at, place, player_id').all() as Array<Record<string, string>>;
      const sentFrom = () => h.db.sqlite.prepare('SELECT device, app_version FROM question_reports ORDER BY at, place, player_id').all();
      const first = new Date(h.now).toISOString();
      equal((await send(p.key, { ...QUESTION, note: '  This is the 2020 figure.\r\nThe UN’s for 2024 is higher. ' })).body, { sent: true }, 'sent');
      equal(rows(), [{ player_id: p.id, ...QUESTION, note: 'This is the 2020 figure.\nThe UN’s for 2024 is higher.', at: first }], 'the game, the map, the place, the kind of question and the note');
      equal(sentFrom(), [{ device: 'phone', app_version: '1' }], 'with the device word and the version it was sent from');
      // The same question again from the same tester: still one row. A report without a note changes nothing in it: not
      // the note, and not its time, by which it is deleted after 12 months.
      h.now += 60_000;
      equal((await send(p.key, { ...QUESTION, device: 'desktop', appVersion: '0.7.1' })).status, 200, 'again, with no note');
      equal(rows(), [{ player_id: p.id, ...QUESTION, note: 'This is the 2020 figure.\nThe UN’s for 2024 is higher.', at: first }], 'one row, as it was: the note and its time');
      equal(sentFrom(), [{ device: 'phone', app_version: '1' }], 'and where it was sent from');
      for (const [nothing, why] of [['   ', 'nothing but space'], ['\u200B\u200D \uFEFF', 'nothing that shows']]) {
        equal((await send(p.key, { ...QUESTION, note: nothing })).status, 200, `a note of ${why} is no note`);
        equal(rows().map((r) => [r.note, r.at]), [['This is the 2020 figure.\nThe UN’s for 2024 is higher.', first]], `${why}: the row is as it was`);
      }
      // With a note, the row is the later report's: its note, its time, where it was sent from.
      h.now += 60_000;
      const later = new Date(h.now).toISOString();
      equal((await send(p.key, { ...QUESTION, note: 'It’s 68 million.', device: 'small', appVersion: '0.7.2' })).status, 200, 'again, with another note');
      equal(rows(), [{ player_id: p.id, ...QUESTION, note: 'It’s 68 million.', at: later }], 'the later note and its time');
      equal(sentFrom(), [{ device: 'small', app_version: '0.7.2' }], 'and where that one was sent from');
      // Another tester, another kind of question, another game, another map: a row each.
      equal((await send(other.key, QUESTION)).status, 200, 'another tester');
      equal((await send(p.key, { ...QUESTION, asking: 'capital' })).status, 200, 'another kind of question');
      equal((await send(p.key, { ...QUESTION, mode: 'classic' })).status, 200, 'another game');
      equal((await send(p.key, { mode: 'characters', scope: 'china', place: 'CN-GD', asking: 'chineseName', note: 'x'.repeat(QUESTION_NOTE_MAX) })).status, 200, 'a place of China, with the longest note');
      equal(rows().length, 5, 'five in all');
      equal(h.count("SELECT COUNT(DISTINCT player_id) AS n FROM question_reports WHERE mode = 'daily' AND place = 'FRA' AND asking = 'population'"), 2, 'two testers reported the one question');
      const refused: Array<[body: object, why: string]> = [
        [{ ...QUESTION, place: 'XXX' }, 'not a place of the quiz'],
        [{ ...QUESTION, place: 'fra' }, 'a place in small letters'],
        [{ ...QUESTION, mode: 'chess' }, 'not a game'],
        [{ ...QUESTION, scope: 'mars' }, 'not a map'],
        [{ ...QUESTION, asking: 'flag' }, 'not a kind of question'],
        [{ ...QUESTION, scope: 'china' }, 'a country, on the map of China'],
        [{ ...QUESTION, place: 'CN-GD' }, 'a province, on the map of the world'],
        [{ ...QUESTION, asking: 'chineseName' }, 'a Chinese name, on the map of the world'],
        [{ ...QUESTION, mode: 'characters', asking: 'location' }, 'Characters, on the map of the world'],
        [{ ...QUESTION, mode: 'bigger' }, 'Size Off, which lists no answers'],
        [{ ...QUESTION, note: 'x'.repeat(QUESTION_NOTE_MAX + 1) }, 'a note too long'],
        [{ ...QUESTION, note: 3 }, 'a note that isn’t text'],
        [{ ...QUESTION, answer: '68 million' }, 'a field the request doesn’t have'],
        [{ ...QUESTION, device: 'watch' }, 'an unknown device'],
        [{ mode: 'daily', scope: 'world', asking: 'population' }, 'no place'],
      ];
      for (const [body, why] of refused) equal([(await send(p.key, body)).status, rows().length], [400, 5], why);
      equal([(await send(undefined, QUESTION)).body.error, (await send(h.newKey(), QUESTION)).body.error], ['unauthorised', 'not_joined'], 'no key, and a key that never joined');
      h.db.exec(`UPDATE players SET terms_version = 0 WHERE id = '${other.id}'`);
      equal((await send(other.key, { ...QUESTION, asking: 'area' })).body.error, 'terms_outdated', 'not before the new text is accepted');
      // A day's limit for one device: over it nothing is kept or changed.
      h.now += 86_400_000;
      const places = ['DEU', 'ESP', 'ITA', 'PRT', 'NLD', 'BEL', 'CHE', 'AUT', 'POL', 'SWE'];
      const [{ max }] = LIMITS.questionReport;
      for (let i = 0; i < max; i += 1) equal((await send(p.key, { ...QUESTION, place: places[i % places.length], asking: ['capital', 'population', 'area', 'location'][Math.floor(i / places.length) % 4] })).status, 200, `number ${i + 1} of the day`);
      const over = await send(p.key, { ...QUESTION, note: 'Changed my mind.' });
      equal([over.status, over.body.error], [429, 'rate_limited'], 'over the day’s limit');
      equal(h.db.sqlite.prepare("SELECT note FROM question_reports WHERE player_id = ? AND mode = 'daily' AND place = 'FRA' AND asking = 'population'").get(p.id), { note: 'It’s 68 million.' }, 'and the note there was stands');
      equal(h.count('SELECT COUNT(*) AS n FROM players WHERE id = ? AND last_seen_day = ?', p.id, new Date(h.now).toISOString().slice(0, 10)), 1, 'reporting one counts as using EarthQuiz that day');
    },
  },
  {
    name: 'Beta API: leaving the beta deletes every row for the player in one go',
    run: async () => {
      const h = harness();
      const p = await h.join('Leaving Soon', 'own');
      const other = await h.join();
      await h.call('POST', 'events', { key: p.key, body: { events: [{ kind: 'error', at: new Date(h.now).toISOString(), message: 'x', screen: '#/', device: 'phone', appVersion: '1' }] } });
      for (const key of [p.key, other.key]) {
        await h.call('POST', 'events', { key, body: { events: [
          { kind: 'start', at: new Date(h.now).toISOString(), roundId: 'r1', mode: 'classic', scope: 'world', questions: 5, device: 'phone', appVersion: '1' },
          { kind: 'open', at: new Date(h.now).toISOString(), what: 'classic', screen: '#/', device: 'phone', appVersion: '1' },
          fullRecords(new Date(h.now).toISOString()).visit,
        ] } });
      }
      await play(h, p.key, 'world', rightAnswers('world'));
      await h.call('POST', `daily/china/${DAY}/start`, { key: p.key });
      const shared = (await h.call('POST', 'league', { key: p.key, body: { name: 'Shared' } })).body.code as string;
      await h.call('POST', 'league/join', { key: other.key, body: { code: shared } });
      const own = (await h.call('POST', 'league', { key: p.key, body: { name: 'Mine' } })).body.code as string;
      await h.call('POST', 'report-name', { key: p.key, body: { playerId: other.id } });
      await h.call('POST', 'report-name', { key: other.key, body: { playerId: p.id } });
      for (const key of [p.key, other.key]) {
        equal((await h.call('POST', 'feedback', { key, body: { text: 'More islands, please.', device: 'phone', appVersion: '1' } })).body, { sent: true }, 'feedback');
        equal((await h.call('POST', 'report-question', { key, body: { mode: 'classic', scope: 'world', place: 'FRA', asking: 'capital', device: 'phone', appVersion: '1' } })).body, { sent: true }, 'a mistake reported');
      }
      await play(h, other.key, 'world', rightAnswers('world'));
      const left = await h.call('DELETE', 'player', { key: p.key });
      equal([left.status, left.body], [200, { deleted: true }], 'deleted');
      for (const [table, column] of [['players', 'id'], ['events', 'player_id'], ['unfinished_rounds', 'player_id'], ['opens', 'player_id'], ['visits', 'player_id'], ['daily_starts', 'player_id'], ['daily_scores', 'player_id'], ['league_members', 'player_id'], ['name_reports', 'player_id'], ['name_reports', 'reporter_id'], ['leagues', 'owner_id']]) {
        equal(h.count(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`, p.id), 0, `${table}.${column}`);
      }
      const keyHash = createHash('sha256').update(p.key).digest('hex');
      equal(h.count('SELECT COUNT(*) AS n FROM rate_counters WHERE key LIKE ?', `%${keyHash}%`), 0, 'rate counters for the key');
      equal(h.count('SELECT COUNT(*) AS n FROM leagues WHERE code = ?', own), 0, 'a league with no one left is deleted');
      equal(h.count('SELECT COUNT(*) AS n FROM leagues WHERE code = ?', shared), 1, "a league with others stays (without an owner)");
      equal(h.count('SELECT COUNT(*) AS n FROM daily_scores'), 1, "the other player's score stays");
      equal(['unfinished_rounds', 'opens', 'visits', 'feedback', 'question_reports'].map((table) => h.count(`SELECT COUNT(*) AS n FROM ${table}`)), [1, 1, 1, 1, 1], "the other player's stay");
      // Every table that holds a player's id is cleared: one added later without it fails here.
      const tables = h.db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>;
      for (const { name } of tables) {
        check(!JSON.stringify(h.db.sqlite.prepare(`SELECT * FROM ${name}`).all()).includes(p.id), `${name} holds nothing of theirs`);
      }
      equal((await h.call('GET', 'beta/me', { key: p.key })).body.error, 'not_joined', 'the key is unknown now');
      equal((await h.call('DELETE', 'player', { key: p.key })).body.error, 'not_joined', 'leaving twice');
    },
  },
  {
    // The page says "If something isn't on this list, EarthQuiz doesn't keep it" (WM, 17 Dec 2026). A new column, or a new
    // field inside one that holds JSON, fails here until the list (src/beta/kept.ts) names it.
    name: 'Beta API: the data policy’s full list names everything the server stores',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const { round, start, progress, error, visit, next } = fullRecords(new Date(h.now).toISOString());
      const records = [round, start, progress, error, visit, ...next];
      equal((await h.call('POST', 'events', { key: p.key, body: { events: records } })).body, { stored: records.length }, 'everything a record can hold');
      equal((await play(h, p.key, 'world', rightAnswers('world'))).status, 200, 'a posted Daily');
      const rows = (sql: string) => h.db.sqlite.prepare(sql).all() as Array<Record<string, string>>;
      const stored = new Set(rows("SELECT t.name || '.' || c.name AS field FROM sqlite_master t JOIN pragma_table_info(t.name) c WHERE t.type = 'table'").map((r) => r.field));
      for (const table of ['events', 'unfinished_rounds', 'visits']) {
        rows(`SELECT data FROM ${table}`).forEach((r) => Object.keys(JSON.parse(r.data)).forEach((field) => stored.add(`${table}.data.${field}`)));
      }
      rows('SELECT data FROM visits').forEach((r) => Object.keys(JSON.parse(r.data).settings).forEach((field) => stored.add(`visits.data.settings.${field}`)));
      rows('SELECT answers FROM daily_scores').forEach((r) =>
        (JSON.parse(r.answers) as object[]).forEach((answer) => Object.keys(answer).forEach((field) => stored.add(`daily_scores.answers.${field}`))),
      );

      /** The list's words, then the fields they stand for. */
      const listed: Array<[words: string, fields: string]> = [
        ['when you opened EarthQuiz and for how long', 'visits.at visits.seconds visits.data'],
        ['whether from the Home Screen or a browser, whether by a league’s invitation, a shared result or another link', 'visits.data.home visits.data.via'],
        ['which screens you opened and for how long, and whether you were online', 'visits.data.screens visits.data.offline'],
        [
          'its name, World or China, its difficulty and any other choice you made, the globe or the flat map, how many questions it had',
          'events.kind events.data events.data.mode events.data.scope events.data.setup events.data.map events.data.questions ' +
            'unfinished_rounds.mode unfinished_rounds.scope unfinished_rounds.data unfinished_rounds.data.setup unfinished_rounds.data.map unfinished_rounds.questions',
        ],
        [
          'your score and the most you could get, how many answers won each medal, hints and skips, how long it took, the hour on your clock, and when it ended',
          'events.data.score events.data.max events.data.medals events.data.hints events.data.skips events.data.seconds events.data.hour events.at',
        ],
        [
          'when you started, the question you stopped at and its kind, whether you saved the game or quit, and when you last played it',
          'unfinished_rounds.started_at unfinished_rounds.answered unfinished_rounds.data.asking unfinished_rounds.data.left unfinished_rounds.updated_at',
        ],
        [
          'Whether you came back to it, and what you did next: played again, practised, shared or opened Learn',
          'unfinished_rounds.data.back events.data.back events.data.again events.data.practised events.data.shared events.data.learn',
        ],
        ['when you start it', 'daily_starts.scope daily_starts.day daily_starts.started_at'],
        ['its date, your answers', 'daily_scores.scope daily_scores.day daily_scores.answers daily_scores.answers.input'],
        ['the type, score and time of each question, any hint you used', 'daily_scores.answers.dimension daily_scores.per_question daily_scores.answers.seconds daily_scores.answers.hintUsed'],
        ['your total score and time, and when it was sent', 'daily_scores.score daily_scores.max daily_scores.seconds daily_scores.posted_at'],
        // Two columns nothing writes to any more but a 0. They go, with these words, in a later migration.
        ['For older ones, also whether you kept to the time limit and how many days in a row you’d posted', 'daily_scores.untimed daily_scores.streak'],
        ['player name, whether EarthQuiz made it up, when it last changed', 'players.name players.name_kind players.name_changed_at'],
        ['when you joined, when you agreed to this page and which version of it, and the last day you used EarthQuiz', 'players.created_at players.terms_accepted_at players.terms_version players.last_seen_day'],
        ['EarthQuiz keeps one word about it: small phone, phone, tablet or computer', 'events.data.device unfinished_rounds.device opens.device visits.device feedback.device question_reports.device'],
        ['the language it asks for, such as English or Chinese', 'visits.data.language'],
        ['with an error only, the kind of system: iPhone or iPad, Android, Mac, Windows or other', 'events.data.system'],
        [
          'sound, kilometres or miles, the map you chose for each game, and the start windows you’ve turned off',
          'visits.data.settings visits.data.settings.sound visits.data.settings.miles visits.data.settings.flat visits.data.settings.skip',
        ],
        ['When you export or import your progress, never the file', 'opens.what opens.at'],
        ['when you look at a league, and when you press Share or Invite', 'opens.what opens.at'],
        ['which ones, and when you joined each', 'league_members.league_id league_members.joined_at'],
        ['For one you start: its name, its code and when you started it', 'leagues.owner_id leagues.name leagues.code leagues.created_at'],
        ['which help page you open, when, and from which screen', 'opens.what opens.at opens.screen'],
        ['The same for this page, even if you read it just before joining', 'opens.before_joining'],
        [
          'the error message, where in EarthQuiz’s code it was, the screen, game and kind of question, whether you were online, and when',
          'events.data.message events.data.where events.data.screen events.data.mode events.data.asking events.data.offline events.at',
        ],
        ['how long EarthQuiz, its maps and the globe took to load, and problems it dealt with by itself', 'visits.data.loads visits.data.problems'],
        ['the message of any error. These are daily totals, with no ID', 'early_errors.day early_errors.message early_errors.count'],
        // `rules`: the version of the scoring the totals were counted under (ANSWER_RULES).
        [
          'the versions of EarthQuiz and its map data',
          'events.app_version unfinished_rounds.app_version opens.app_version visits.app_version daily_scores.data_version answer_totals.rules pick_totals.rules review_totals.rules ' +
            'feedback.app_version question_reports.app_version',
        ],
        ['when each record arrives', 'events.received_at opens.received_at visits.received_at'],
        [
          'ID numbers',
          'players.id events.id events.player_id events.round_id unfinished_rounds.player_id unfinished_rounds.round_id daily_starts.player_id daily_starts.start_id daily_scores.player_id ' +
            'leagues.id league_members.player_id opens.id opens.player_id visits.id visits.player_id visits.visit_id feedback.id feedback.player_id question_reports.player_id',
        ],
        ['a code made from the secret key on your device', 'players.key_hash'],
        ['a mark on EarthQuiz’s own test players', 'players.is_mine'],
        // One copy plays (migrations/0008): which copy of EarthQuiz holds the account is a count, never an ID of the copy.
        [
          'How many times your account has moved from one copy of EarthQuiz to another, when it last did, and whether that copy is an app on a Home Screen',
          'players.moves players.moved_at players.moved_home',
        ],
        ['a code made from your IP address, and how many requests of each kind come from it and from your device, and when', 'rate_counters.key rate_counters.count rate_counters.window_start'],
        // The totals for answers: about no player, and with no player, key or day in them (checked in a test of their own).
        [
          'for each place, in each game (World or China) and difficulty',
          'answer_totals.place answer_totals.mode answer_totals.scope answer_totals.level pick_totals.place pick_totals.mode pick_totals.scope review_totals.place review_totals.scope',
        ],
        ['how many answers there were to each kind of question, how close they were', 'answer_totals.count answer_totals.asking answer_totals.marks pick_totals.asking review_totals.asking'],
        ['whether an estimate was too high or too low, how long they took, hints and skips', 'answer_totals.how answer_totals.took answer_totals.hint'],
        ['which wrong place was picked', 'pick_totals.picked pick_totals.count'],
        ['How often it was remembered in Review, and after how many days', 'review_totals.remembered review_totals.days review_totals.count'],
        // What a tester types (server/api/feedback.ts).
        ['feedback you send', 'feedback.text'],
        [
          'A mistake you report in a question: the game, World or China, the place, the kind of question and your note',
          'question_reports.mode question_reports.scope question_reports.place question_reports.asking question_reports.note',
        ],
        ['When you sent each', 'feedback.at question_reports.at'],
        // About no player: the day's totals (under "Counting visits") and what a Daily asked, the same for everyone.
        ['', 'daily_counts.day daily_counts.what daily_counts.count daily_questions.scope daily_questions.day daily_questions.data_version daily_questions.questions'],
        // Reported names: nothing in the app sends a report yet (checked below).
        ['', 'players.reported name_reports.reporter_id name_reports.player_id name_reports.name name_reports.at'],
      ];
      const named = listed.flatMap(([, fields]) => fields.split(' '));
      equal([...stored].filter((field) => !named.includes(field)), [], 'stored but not on the list: add it to src/beta/kept.ts, then here');
      equal(named.filter((field) => !stored.has(field)), [], 'on the list but not stored any more');
      const list = KEPT.map(([what, items]) => `${what}: ${items}`).join('\n');
      for (const [words] of listed) check(list.includes(words), `the list says "${words}"`);
      const src = new URL('../../src/', import.meta.url);
      const reporting = (fs.readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f) && fs.readFileSync(new URL(f, src), 'utf8').includes('reportName'));
      equal(reporting, [path.join('api', 'client.ts')], 'a screen that reports a name: the list has to say so');
    },
  },
  {
    // Counted, not kept (WM, 23 Dec 2026): migrations/0006, server/api/totals.ts.
    name: 'Totals: each answer of a finished round is counted once for its place, and nothing of it is kept under the player',
    run: async () => {
      const h = harness();
      const [p, other] = [await h.join(), await h.join()];
      const at = new Date(h.now).toISOString();
      const roundOf = (roundId: string | undefined, mode: string, answers: unknown, scope: Scope = 'world') => ({
        kind: 'round', at, ...(roundId ? { roundId } : {}), mode, scope, score: 30, max: 50, questions: 5, seconds: 60, device: 'phone', appVersion: '1', answers,
      });
      const send = (key: string, ...events: unknown[]) => h.call('POST', 'events', { key, body: { events } });
      const ORDER = { answer_totals: 'place, asking, marks', pick_totals: 'place, asking, picked', review_totals: 'place, asking, days, remembered' };
      const totals = (table: keyof typeof ORDER = 'answer_totals') => h.db.sqlite.prepare(`SELECT * FROM ${table} ORDER BY ${ORDER[table]}`).all() as Array<Record<string, string | number>>;
      const answers: AnswerCount[] = [
        { place: 'FRA', asking: 'location', marks: 10, took: 1, level: 'hard' },
        { place: 'FRA', asking: 'location', marks: 10, took: 1, level: 'hard' }, // the same again: one row, two answers
        { place: 'TCD', asking: 'location', marks: 3, took: 4, level: 'hard', hint: true, picked: ['NER', 'NER', 'TCD', 'XXX'] },
        { place: 'DEU', asking: 'population', marks: 6, took: 2, way: 'over' },
        { place: 'DEU', asking: 'area', marks: 0, skip: true, way: 'under' }, // a skip is a skip, whatever else it says
        { place: 'XXX', asking: 'capital', marks: 10 }, // not a place of the quiz: not counted
      ];
      equal((await send(p.key, roundOf('t-1', 'pinpoint', answers))).body, { stored: 1 }, 'a round with its answers');
      const key = (row: Record<string, string | number>) => `${row.mode} ${row.scope} ${row.level}|${row.place} ${row.asking} ${row.marks}|${row.took} ${row.hint} ${row.how}|${row.count}`;
      const counted = [
        'pinpoint world |DEU area 0|-1 0 skip|1',
        'pinpoint world |DEU population 6|2 0 over|1',
        'pinpoint world hard|FRA location 10|1 0 |2',
        'pinpoint world hard|TCD location 3|4 1 |1',
      ];
      equal(totals().map(key), counted, 'a row for each way an answer went');
      check(totals().every((row) => row.rules === ANSWER_RULES), 'under the scoring rules of now');
      equal(totals('pick_totals').map((row) => `${row.mode} ${row.scope} ${row.place} ${row.asking} ${row.picked} ${row.count}`), ['pinpoint world TCD location NER 1'], 'a wrong pick once an answer, if it is a place');
      equal(totals('review_totals'), [], 'nothing for Review from another game');

      // The same round again, as after a lost reply, alone or with others: stored once, counted once.
      equal((await send(p.key, roundOf('t-1', 'pinpoint', answers))).body, { stored: 1 }, 'sent again');
      equal((await send(p.key, roundOf('t-1', 'pinpoint', answers), roundOf('t-1', 'pinpoint', answers))).body, { stored: 2 }, 'and twice in one request');
      equal(totals().map(key), counted, 'the totals are as they were');
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 1, 'one record of the round');
      // Without an id a round can't be told from itself sent again, so its answers aren't counted. Nor those of a game
      // this server doesn't know.
      await send(p.key, roundOf(undefined, 'pinpoint', answers), roundOf('t-2', 'newgame', answers));
      equal(totals().map(key), counted, 'no id, or an unknown game: not counted');
      equal(h.count('SELECT COUNT(*) AS n FROM events'), 3, 'their records are kept all the same');

      // Another player's answers go to the same rows. Review says how long since, and whether it was remembered.
      await send(
        other.key,
        roundOf('t-1', 'pinpoint', [answers[0]]),
        roundOf('t-3', 'review', [{ place: 'CN-BJ', asking: 'chineseName', marks: 10, after: 3, remembered: true }, { place: 'CN-BJ', asking: 'chineseName', marks: 2, after: 3, remembered: false }, { place: 'CN-SH', asking: 'capital', marks: 10 }], 'china'),
      );
      equal(totals().filter((row) => row.place === 'FRA').map(key), ['pinpoint world hard|FRA location 10|1 0 |3'], 'three answers, two players, one row');
      equal(
        totals('review_totals').map((row) => `${row.scope} ${row.place} ${row.asking} ${row.days} ${row.remembered} ${row.count}`),
        ['china CN-BJ chineseName 3 1 1', 'china CN-BJ chineseName 3 0 1'].sort(),
        'Review: by days since, remembered or not',
      );
      equal(totals().filter((row) => row.mode === 'review').length, 3, 'and its answers are counted like any other');

      // Nothing of an answer is with the round or under the player: not in any other table, and no table of totals has
      // a column that could say who or when.
      const everything = (name: string) => JSON.stringify(h.db.sqlite.prepare(`SELECT * FROM ${name}`).all());
      const tables = (h.db.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name);
      for (const name of tables.filter((t) => !t.endsWith('_totals'))) check(!/TCD|NER|"answers"/.test(everything(name)), `${name} holds nothing of the answers`);
      for (const name of tables.filter((t) => t.endsWith('_totals'))) {
        const columns = (h.db.sqlite.prepare(`SELECT name FROM pragma_table_info('${name}')`).all() as Array<{ name: string }>).map((c) => c.name);
        check(!columns.some((c) => /player|key|id$|^at$|day$|time|received|version/.test(c)), `${name} has no column for a player or a time (${columns})`);
        check(![p.id, other.id].some((id) => everything(name).includes(id)), `${name} holds no player`);
      }
      equal(tables.filter((t) => t.endsWith('_totals')).sort(), ['answer_totals', 'pick_totals', 'review_totals'], 'the three tables of totals');

      // Leaving the beta deletes the player, and the totals stay as they are: nothing in them is theirs to take out.
      const before = [totals(), totals('pick_totals'), totals('review_totals')];
      equal((await h.call('DELETE', 'player', { key: p.key })).body, { deleted: true }, 'left');
      equal([totals(), totals('pick_totals'), totals('review_totals')], before, 'the totals after leaving');
      equal(h.count('SELECT COUNT(*) AS n FROM rate_counters WHERE key LIKE ?', `%${createHash('sha256').update(p.key).digest('hex')}%`), 0, 'no counter of theirs is left');
    },
  },
  {
    // A round's record is refused whole if one of its answers isn't as the server expects, so everything the app can
    // send has to pass: every place of both maps, every kind of question, every level of every game.
    name: 'Totals: every place of the quiz can be counted, for every kind of question and at every level a game has',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const at = new Date(h.now).toISOString();
      const send = (roundId: string, scope: Scope, answers: AnswerCount[]) =>
        h.call('POST', 'events', { key: p.key, body: { events: [{ kind: 'round', at, roundId, mode: 'classic', scope, score: 1, max: 50, questions: 5, seconds: 60, device: 'phone', appVersion: '1', answers }] } });
      let places = 0;
      for (const scope of ['world', 'china'] as const) {
        const ids = (JSON.parse(keys().scopes[scope].units) as Array<[string]>).map((unit) => unit[0]);
        check(ids.length > 30, `${scope}: ${ids.length} places`);
        places += ids.length;
        for (let i = 0; i < ids.length; i += ANSWERS_MAX) {
          const reply = await send(`${scope}-${i}`, scope, ids.slice(i, i + ANSWERS_MAX).map((place) => ({ place, asking: 'location', marks: 10 })));
          equal(reply.body, { stored: 1 }, `${scope}, from ${ids[i]}`);
        }
      }
      equal([h.count('SELECT COUNT(DISTINCT place) AS n FROM answer_totals'), h.count('SELECT SUM(count) AS n FROM answer_totals')], [places, places], 'each place counted once');
      const kinds: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
      const characters: CharacterLevel[] = ['easy', 'advanced'];
      const flight: FlightLevel[] = ['easy', 'medium', 'hard'];
      const levels = [...new Set([...TIERS.world, ...TIERS.china, ...CHOICE_LEVELS, ...OUTLINE_LEVELS, ...characters, ...flight])];
      check(levels.length >= 7, `the levels: ${levels}`);
      equal((await send('kinds', 'china', kinds.map((asking) => ({ place: 'CN-BJ', asking, marks: 5, level: 'kinds' })))).body, { stored: 1 }, 'every kind of question');
      equal((await send('levels', 'world', levels.map((level) => ({ place: 'FRA', asking: 'outline', marks: 5, level })))).body, { stored: 1 }, 'every level');
      equal(h.count("SELECT COUNT(*) AS n FROM answer_totals WHERE level = 'kinds'"), kinds.length, 'a row for each kind');
      equal(h.count("SELECT COUNT(*) AS n FROM answer_totals WHERE place = 'FRA' AND asking = 'outline'"), levels.length, 'a row for each level');
    },
  },
  {
    name: 'Totals: answers that aren’t as the app sends them are refused with their round; one device adds at most 2,000 a day',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const at = new Date(h.now).toISOString();
      const roundOf = (roundId: string, answers: unknown) => ({ kind: 'round', at, roundId, mode: 'classic', scope: 'world', score: 30, max: 50, questions: 5, seconds: 60, device: 'phone', appVersion: '1', answers });
      const send = (...events: unknown[]) => h.call('POST', 'events', { key: p.key, body: { events } });
      const good: AnswerCount = { place: 'FRA', asking: 'capital', marks: 10, took: 0 };
      const bad: Array<[what: string, answers: unknown]> = [
        ['not a list', { place: 'FRA' }],
        ['too many', Array(ANSWERS_MAX + 1).fill(good)],
        ['a field nobody counts', [{ ...good, text: 'Paris' }]],
        ['a place that isn’t an id', [{ ...good, place: 'france' }]],
        ['a kind of question nobody asks', [{ ...good, asking: 'flag' }]],
        ['more marks than there are', [{ ...good, marks: 11 }]],
        ['a time, not its band', [{ ...good, took: TIME_EDGES.length + 1 }]],
        ['seconds with a fraction', [{ ...good, took: 1.5 }]],
        ['a level that isn’t a word', [{ ...good, level: 'Hard 1' }]],
        ['hint: false', [{ ...good, hint: false }]],
        ['a way that isn’t over or under', [{ ...good, way: 'near' }]],
        ['too many picks', [{ ...good, picked: Array(PICKS_MAX + 1).fill('ESP') }]],
        ['a pick that isn’t an id', [{ ...good, picked: ['Spain'] }]],
        ['days past the last band', [{ ...good, after: DAY_EDGES.length + 1 }]],
        ['remembered: 1', [{ ...good, remembered: 1 }]],
      ];
      for (const [what, answers] of bad) equal((await send(roundOf('b-1', answers))).body.error, 'bad_request', what);
      equal([h.count('SELECT COUNT(*) AS n FROM events'), h.count('SELECT COUNT(*) AS n FROM answer_totals')], [0, 0], 'nothing stored, nothing counted');
      equal((await send(roundOf('b-1', []))).body, { stored: 1 }, 'a round with no answers is a round');

      // The cap: 2,000 answers a day from one device. Past it a round is still recorded, and its answers aren't counted.
      const cap = LIMITS.answers[0].max;
      equal(cap, 2000, 'the cap');
      const sum = () => h.count('SELECT COALESCE(SUM(count), 0) AS n FROM answer_totals');
      const full = Array(ANSWERS_MAX).fill(good);
      for (let i = 0; i < cap / ANSWERS_MAX; i += 1) equal((await send(roundOf(`c-${i}`, full))).status, 200, `round ${i + 1}`);
      equal(sum(), cap, 'all of them counted, in one row');
      equal(h.count('SELECT COUNT(*) AS n FROM answer_totals'), 1, 'one row');
      equal((await send(roundOf('c-over', [good]))).body, { stored: 1 }, 'one more round is recorded');
      equal(sum(), cap, 'and its answer isn’t counted');
      equal(h.count("SELECT COUNT(*) AS n FROM events WHERE round_id = 'c-over'"), 1, 'the round is there');
      // Sent again later, it is still the round that was stored: its answers stay uncounted, never counted twice.
      h.now += 86_400_000;
      await send(roundOf('c-over', [good]), roundOf('c-next', [good, good]));
      equal(sum(), cap + 2, 'the next day counts again, each round once');

      // A database without the tables of totals, as a pull request's preview has until it is merged: counting fails,
      // says so in the server's log, and the round is recorded all the same.
      for (const table of ['answer_totals', 'pick_totals', 'review_totals']) h.db.sqlite.exec(`DROP TABLE ${table}`);
      const logged: string[] = [];
      const realError = console.error;
      console.error = (...words: unknown[]) => void logged.push(words.join(' '));
      try {
        equal((await send(roundOf('c-preview', [{ ...good, picked: ['ESP'], marks: 0 }]))).body, { stored: 1 }, 'recorded without its totals');
      } finally {
        console.error = realError;
      }
      equal(h.count("SELECT COUNT(*) AS n FROM events WHERE round_id = 'c-preview'"), 1, 'the round is there');
      check(logged.length === 1 && /^Not counted: .*no such table/.test(logged[0]), `one line in the log (${logged})`);
    },
  },
  {
    name: 'SEC-1: events are capped per key per day, counted by event; over a limit, nothing is written, not even the counter',
    run: async () => {
      const h = harness();
      const p = await h.join();
      // Error events: not de-duplicated, so the case a looping client fills the table with.
      const open = { kind: 'error', at: new Date(h.now).toISOString(), message: 'TypeError: x', screen: '#/', device: 'phone', appVersion: '1' };
      const twenty = { events: Array(20).fill(open) };
      const rows = () => h.count('SELECT COUNT(*) AS n FROM events');
      // 5,000 a day: 250 full batches, spread over hours so the per-request hourly limit isn't what stops them.
      for (let i = 0; i < 250; i += 1) {
        if (i % 200 === 0 && i) h.now += 3_600_000;
        equal((await h.call('POST', 'events', { key: p.key, body: twenty })).status, 200, `batch ${i + 1}`);
      }
      equal(rows(), 5000, '5,000 stored');
      const over = await h.call('POST', 'events', { key: p.key, body: { events: [open] } });
      equal([over.status, over.body.error], [429, 'rate_limited'], 'the next event is refused');
      equal(rows(), 5000, 'and not stored');
      const counters = JSON.stringify(h.db.sqlite.prepare('SELECT * FROM rate_counters ORDER BY key').all());
      for (let i = 0; i < 5; i += 1) equal((await h.call('POST', 'events', { key: p.key, body: { events: [open] } })).status, 429, 'still refused');
      equal(JSON.stringify(h.db.sqlite.prepare('SELECT * FROM rate_counters ORDER BY key').all()), counters, 'refused requests write no counter rows');
      // Another key, and the next day, are unaffected.
      const q = await h.join();
      equal((await h.call('POST', 'events', { key: q.key, body: twenty })).status, 200, 'another key');
      h.now += 86_400_000;
      equal((await h.call('POST', 'events', { key: p.key, body: { events: [{ ...open, at: new Date(h.now).toISOString() }] } })).status, 200, 'the next day');
    },
  },
  {
    name: 'Beta API: rate limits per key and per hashed IP (the address is never stored)',
    run: async () => {
      const h = harness();
      const p = await h.join();
      const statuses: number[] = [];
      for (let i = 0; i < 11; i += 1) statuses.push((await h.call('POST', 'daily/world/2026-12-01', { key: p.key, body: {} })).status);
      equal(statuses, [...Array(10).fill(409), 429], '10 posts a minute, then rate_limited (before any other check)');
      h.now += 60_000;
      equal((await h.call('POST', 'daily/world/2026-12-01', { key: p.key, body: {} })).status, 409, 'next minute');
      const ip = '203.0.113.77';
      const joins: number[] = [];
      for (let i = 0; i < 21; i += 1) {
        joins.push((await h.call('POST', 'beta/join', { key: h.newKey(), ip, body: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } })).status);
      }
      equal(joins.slice(-2), [200, 429], '20 joins an hour from one address');
      equal((await h.call('POST', 'beta/join', { key: h.newKey(), ip: '203.0.113.78', body: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } })).status, 200, 'another address');
      const counters = JSON.stringify(h.db.sqlite.prepare('SELECT * FROM rate_counters').all());
      check(!counters.includes('203.0.113') && !counters.includes('198.51.100'), 'no IP address in the counters');
      const id = await ipCounterId(h.env, ip, '2026-12-08');
      check(counters.includes(id), 'counter key is the HMAC');
      check(id !== (await ipCounterId(h.env, ip, '2026-12-09')), 'a new key each day');
      check(id !== (await ipCounterId({ IP_HASH_SECRET: 'other' }, ip, '2026-12-08')), 'depends on the secret');
      // Five league creations a day.
      const creator = await h.join();
      const created: number[] = [];
      for (let i = 0; i < 6; i += 1) created.push((await h.call('POST', 'league', { key: creator.key, body: { name: `L ${i}x` } })).status);
      equal(created, [200, 200, 200, 200, 200, 429], '5 leagues a day');
    },
  },
  {
    name: 'Beta API: routing, methods, health and public/_routes.json',
    run: async () => {
      const h = harness();
      equal((await h.call('GET', 'nope')).status, 404, 'unknown route');
      equal((await h.call('GET', 'league/%E0%A4%A')).status, 404, 'broken URL encoding');
      equal((await h.call('PUT', 'player', { key: h.newKey() })).status, 405, 'wrong method');
      equal((await h.call('GET', 'health')).body, { ok: true, db: 'ok', dailyKeys: { from: '2026-12-01', to: '2026-12-31' } }, 'health');
      // TST-1: health reads one row, so a database whose migrations didn't run answers 503, not ok.
      const reads = h.db.log.length;
      await h.call('GET', 'health');
      equal(h.db.log.length - reads, 1, 'one query');
      const bare = await handleApi(new Request('https://geofusion.pages.dev/api/health'), { DB: new NodeD1() }, { keys: keys() });
      equal(bare.status, 503, 'no tables: 503');
      equal((await h.call('GET', 'beta/me', { headers: { Authorization: 'Bearer x' } })).body.error, 'unauthorised', 'other schemes');
      const routes = JSON.parse(fs.readFileSync(new URL('../../public/_routes.json', import.meta.url), 'utf8'));
      equal(routes, { version: 1, include: ['/api/*'], exclude: [] }, 'Functions run for /api/* only');
    },
  },
  {
    name: 'Beta API: the retention clean-up deletes rows older than 12 months and idle players',
    run: async () => {
      const db = NodeD1.migrated().sqlite;
      const sql = fs.readFileSync(new URL('../retention.sql', import.meta.url), 'utf8');
      const intervals = [...sql.matchAll(/'-(\d+) days'/g)].map((m) => Number(m[1]));
      check(intervals.filter((d) => d > 2).every((d) => d === RETENTION_DAYS), `every long interval is RETENTION_DAYS (${intervals})`);
      const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
      const insertPlayer = db.prepare("INSERT INTO players VALUES (?, ?, 'N', 'own', 1, 'x', 'x', NULL, 0, ?, 0, 0, NULL, 0)");
      insertPlayer.run('idle', 'h1', daysAgo(400).slice(0, 10));
      insertPlayer.run('active', 'h2', daysAgo(1).slice(0, 10));
      const insertEvent = db.prepare("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, 'round', '1', '{}')");
      insertEvent.run('active', daysAgo(370), daysAgo(370));
      insertEvent.run('active', daysAgo(10), daysAgo(10));
      insertEvent.run('idle', daysAgo(10), daysAgo(10));
      const insertScore = db.prepare("INSERT INTO daily_scores VALUES (?, 'world', ?, 1, 25000, '[]', '[]', 'v', 60, 'x', 0, 1)");
      insertScore.run('active', daysAgo(366).slice(0, 10));
      insertScore.run('active', daysAgo(3).slice(0, 10));
      db.prepare("INSERT INTO daily_starts VALUES ('active', 'world', ?, 's1', 0)").run(daysAgo(5).slice(0, 10));
      db.prepare("INSERT INTO daily_starts VALUES ('active', 'china', ?, 's2', 0)").run(daysAgo(0).slice(0, 10));
      const insertUnfinished = db.prepare("INSERT INTO unfinished_rounds VALUES (?, ?, 'classic', 'world', 5, 1, ?, ?, 'phone', '1', '{}')");
      insertUnfinished.run('active', 'old', daysAgo(370), daysAgo(370));
      insertUnfinished.run('active', 'new', daysAgo(9), daysAgo(9));
      insertUnfinished.run('idle', 'new', daysAgo(9), daysAgo(9));
      const insertOpen = db.prepare("INSERT INTO opens (player_id, at, received_at, what, screen, device, app_version) VALUES (?, ?, ?, 'classic', '#/', 'phone', '1')");
      insertOpen.run('active', daysAgo(370), daysAgo(370));
      insertOpen.run('active', daysAgo(9), daysAgo(9));
      insertOpen.run('idle', daysAgo(9), daysAgo(9));
      const insertVisit = db.prepare("INSERT INTO visits (player_id, visit_id, at, received_at, seconds, data, device, app_version) VALUES (?, ?, ?, ?, 60, '{}', 'phone', '1')");
      insertVisit.run('active', 'old', daysAgo(370), daysAgo(370));
      insertVisit.run('active', 'new', daysAgo(9), daysAgo(9));
      insertVisit.run('idle', 'new', daysAgo(9), daysAgo(9));
      const insertFeedback = db.prepare("INSERT INTO feedback (player_id, at, text, device, app_version) VALUES (?, ?, 'x', 'phone', '1')");
      const insertMistake = db.prepare("INSERT INTO question_reports VALUES (?, 'classic', 'world', ?, 'capital', '', ?, 'phone', '1')");
      for (const [who, n, place] of [['active', 370, 'FRA'], ['active', 9, 'DEU'], ['idle', 9, 'FRA']] as const) {
        insertFeedback.run(who, daysAgo(n));
        insertMistake.run(who, place, daysAgo(n));
      }
      for (const n of [370, 9]) {
        db.prepare("INSERT INTO early_errors VALUES (?, 'Failed to fetch', 1)").run(daysAgo(n).slice(0, 10));
        db.prepare("INSERT INTO daily_questions VALUES ('world', ?, 'v', '[]')").run(daysAgo(n).slice(0, 10));
        db.prepare("INSERT INTO daily_counts VALUES (?, 'joined', 1)").run(daysAgo(n).slice(0, 10));
      }
      // The totals for answers have no day in them and belong to no player: the clean-up never touches them.
      db.prepare("INSERT INTO answer_totals VALUES (1, 'classic', 'world', '', 'FRA', 'capital', 10, 0, 0, '', 7)").run();
      db.prepare("INSERT INTO pick_totals VALUES (1, 'classic', 'world', 'FRA', 'capital', 'ESP', 2)").run();
      db.prepare("INSERT INTO review_totals VALUES (1, 'world', 'FRA', 'capital', 3, 1, 4)").run();
      db.prepare("INSERT INTO rate_counters VALUES ('a', ?, 1)").run(daysAgo(3).slice(0, 13));
      db.prepare("INSERT INTO rate_counters VALUES ('b', ?, 1)").run(daysAgo(0).slice(0, 13));
      db.prepare("INSERT INTO leagues (code, name, owner_id, created_at) VALUES ('AAAAAA', 'L', 'idle', 'x')").run();
      db.prepare("INSERT INTO league_members VALUES (1, 'idle', 'x')").run();
      db.exec(sql);
      db.exec(sql); // idempotent
      const n = (q: string) => Number((db.prepare(q).get() as { n: number }).n);
      equal(n("SELECT COUNT(*) AS n FROM players WHERE id = 'idle'"), 0, 'idle player deleted');
      equal(n("SELECT COUNT(*) AS n FROM events WHERE player_id = 'idle'"), 0, "idle player's events deleted");
      equal(n('SELECT COUNT(*) AS n FROM events'), 1, 'old event deleted, recent kept');
      equal(n('SELECT COUNT(*) AS n FROM daily_scores'), 1, 'old score deleted');
      equal(n('SELECT COUNT(*) AS n FROM daily_starts'), 1, 'old start token deleted');
      equal(n('SELECT COUNT(*) AS n FROM rate_counters'), 1, 'old counter deleted');
      equal(n('SELECT COUNT(*) AS n FROM leagues'), 0, 'empty league deleted');
      for (const table of ['unfinished_rounds', 'opens', 'visits', 'daily_questions', 'daily_counts', 'early_errors', 'feedback', 'question_reports']) equal(n(`SELECT COUNT(*) AS n FROM ${table}`), 1, `${table}: only the recent one, of a player still here`);
      equal(['answer_totals', 'pick_totals', 'review_totals'].map((table) => n(`SELECT SUM(count) AS n FROM ${table}`)), [7, 2, 4], 'the totals for answers are left as they are');
      check(!/_totals/.test(sql.replace(/^--.*$/gm, '')), 'no statement of the clean-up names a table of totals');
    },
  },
  {
    name: 'Beta API: wrangler.toml is written only when both D1 ids are set',
    run: async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'geofusion-wrangler-'));
      const out = path.join(dir, 'wrangler.toml');
      const script = new URL('../write-wrangler-config.mjs', import.meta.url).pathname;
      const run = (env: Record<string, string>) => execFileSync(process.execPath, [script], { env: { ...process.env, D1_PRODUCTION_ID: '', D1_STAGING_ID: '', ...env, WRANGLER_CONFIG_OUT: out }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      const prod = '11111111-2222-3333-4444-555555555555';
      const staging = '66666666-7777-8888-9999-000000000000';
      try {
        run({});
        check(!fs.existsSync(out), 'no ids: no file');
        run({ D1_PRODUCTION_ID: prod });
        check(!fs.existsSync(out), 'one id: no file');
        run({ D1_PRODUCTION_ID: prod, D1_STAGING_ID: staging });
        const text = fs.readFileSync(out, 'utf8');
        check(text.includes('pages_build_output_dir = "./dist"') && text.includes('name = "geofusion"'), 'Pages config');
        const [top, preview] = text.split('[[env.preview.d1_databases]]');
        check(top.includes(`database_id = "${prod}"`) && top.includes('database_name = "geofusion"'), 'production database at the top level');
        check(preview.includes(`database_id = "${staging}"`) && preview.includes('database_name = "geofusion-staging"'), 'staging for previews');
        check(!text.includes('${'), 'no placeholders left');
        run({});
        check(!fs.existsSync(out), 'ids removed: stale file removed');
        let failed = false;
        try {
          run({ D1_PRODUCTION_ID: 'not-an-id', D1_STAGING_ID: staging });
        } catch {
          failed = true;
        }
        check(failed && !fs.existsSync(out), 'a bad id stops the deploy');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
  },
];
