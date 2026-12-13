// The beta API (src/api/contract.ts), as one handler for every /api/* request. Mounted by
// functions/api/[[path]].ts; tested end to end in Node by scripts/tests/api.test.ts.
import {
  BETA_TERMS_VERSION,
  DAILY_MAX_SECONDS,
  DAILY_MIN_SECONDS,
  HELP_PAGES,
  isPublicDay,
  LEAGUE_MAX_MEMBERS,
  LEAGUES_PER_PLAYER,
  PUBLIC_BOARDS_FROM,
  QUESTION_MAX_SECONDS,
  RETENTION_DAYS,
  type DailyAnswer,
  type DailyPostResponse,
  type League,
  type LeagueInvitation,
  type LeagueSummary,
  type Me,
  type NameKind,
  type Scope,
  VISIT_COUNT_MAX,
  type VisitCount,
} from '../src/api/contract';
import type { QuizDimension } from '../src/types';
import { dailyQuestions, scoreDaily, type AnswerKeys } from './answerKeys';
import { dailyBoard, weekBoard } from './boards';
import { ApiFailure, errorResponse, fail, json, readJson } from './http';
import { checkCustomName, checkPlayerName, LEAGUE_NAME_MAX, shownName } from './names';
import { checkLimits, type LimitName } from './rateLimit';
import { addDays, DAY_MS, mondayOf, openDays, utcDay } from './time';
import type { D1Database, D1PreparedStatement, Env } from './types';
import { boolean, integer, isDay, number, object, oneOf, onlyKeys, string } from './validate';

/** `publicBoardsFrom`: the tests' own PUBLIC_BOARDS_FROM. */
export type Deps = { keys: AnswerKeys; now?: () => number; publicBoardsFrom?: string | null };

type PlayerRow = {
  id: string;
  key_hash: string;
  name: string;
  name_kind: NameKind;
  terms_version: number;
  name_changed_at: string | null;
  reported: number;
  last_seen_day: string;
};

type Ctx = {
  request: Request;
  db: D1Database;
  env: Env & { DB: D1Database };
  deps: Deps;
  now: number;
  ip: string;
};

const SCOPES: readonly Scope[] = ['world', 'china'];
const DIMENSIONS: readonly QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const NOT_OPEN = "The beta isn't open yet.";

// ---- Keys and players ----------------------------------------------------------------------------

const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const hex = (buffer: ArrayBuffer): string => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const sha256Hex = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

const randomHex = (bytes: number): string => hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer as ArrayBuffer);

/** The device key from `Authorization: Device <key>`, or null when there is no such header. */
const deviceKey = (request: Request): string | null => {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Device (\S+)$/.exec(header.trim());
  if (!match || !KEY_PATTERN.test(match[1])) return fail('unauthorised', 'The device key is not valid.');
  return match[1];
};

const keyHashOf = async (ctx: Ctx): Promise<string> => {
  const key = deviceKey(ctx.request);
  return key ? sha256Hex(key) : fail('unauthorised', 'This needs a device key.');
};

const findPlayer = (db: D1Database, keyHash: string): Promise<PlayerRow | null> =>
  db.prepare('SELECT * FROM players WHERE key_hash = ?').bind(keyHash).first<PlayerRow>();

/** The player behind the request's key; with `terms`, also requires the current welcome text. */
const playerOf = async (ctx: Ctx, terms = true): Promise<PlayerRow & { keyHash: string }> => {
  const keyHash = await keyHashOf(ctx);
  const player = await findPlayer(ctx.db, keyHash);
  if (!player) return fail('not_joined', "You're not in the beta.");
  if (terms && player.terms_version < BETA_TERMS_VERSION) fail('terms_outdated', 'What the beta records has changed. Please accept the new text first.');
  return { ...player, keyHash };
};

const meOf = (player: Pick<PlayerRow, 'id' | 'name' | 'name_kind' | 'terms_version'>): Me => ({
  playerId: player.id,
  name: player.name,
  nameKind: player.name_kind,
  termsVersion: player.terms_version,
});

const limit = (ctx: Ctx, name: LimitName, keyHash?: string): Promise<void> => checkLimits(ctx.env, name, { keyHash, ip: ctx.ip }, ctx.now);

const iso = (ms: number): string => new Date(ms).toISOString();

/** Marks the player active today (at most one write a day); idle players are deleted after 12 months. */
const touch = (ctx: Ctx, playerId: string) =>
  ctx.db.prepare('UPDATE players SET last_seen_day = ?1 WHERE id = ?2 AND last_seen_day <> ?1').bind(utcDay(ctx.now), playerId);

/** One more in today's total of `what` (daily_counts): a plain number, with nothing about anyone. */
const countToday = (ctx: Ctx, what: 'joined' | 'left' | VisitCount, max = 1_000_000) =>
  ctx.db
    .prepare('INSERT INTO daily_counts (day, what, count) VALUES (?1, ?2, 1) ON CONFLICT (day, what) DO UPDATE SET count = count + 1 WHERE count < ?3')
    .bind(utcDay(ctx.now), what, max);

/** Counting never gets in a player's way: if it fails, what they were doing still goes ahead. */
const bestEffort = async (statement: D1PreparedStatement): Promise<void> => {
  try {
    await statement.run();
  } catch (error) {
    console.error('Not counted:', error);
  }
};

const termsVersionOf = (value: unknown): number => {
  const version = integer(value, 'termsVersion', 0, 1000);
  if (version < BETA_TERMS_VERSION) fail('terms_outdated', 'What the beta records has changed. Please reload EarthQuiz.');
  if (version > BETA_TERMS_VERSION) fail('bad_request', 'Unknown version of the welcome text.');
  return version;
};

// ---- Beta membership -----------------------------------------------------------------------------

const join = async (ctx: Ctx): Promise<Response> => {
  const keyHash = await keyHashOf(ctx);
  await limit(ctx, 'join');
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name', 'nameKind', 'termsVersion'], 'the request');
  const termsVersion = termsVersionOf(body.termsVersion);
  const { name, kind } = checkPlayerName(string(body.name, 'name', 100), oneOf(body.nameKind, ['madeup', 'own'] as const, 'nameKind'));
  const existing = await findPlayer(ctx.db, keyHash);
  // Joining twice with the same key (a retry after a lost answer) returns the same player.
  if (existing) return json(meOf(existing));
  const now = iso(ctx.now);
  const id = randomHex(8);
  await ctx.db
    .prepare(
      'INSERT INTO players (id, key_hash, name, name_kind, terms_version, terms_accepted_at, created_at, last_seen_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(id, keyHash, name, kind, termsVersion, now, now, utcDay(ctx.now))
    .run();
  await bestEffort(countToday(ctx, 'joined'));
  return json(meOf({ id, name, name_kind: kind, terms_version: termsVersion }));
};

const me = async (ctx: Ctx): Promise<Response> => json(meOf(await playerOf(ctx, false)));

const accept = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['termsVersion'], 'the request');
  const termsVersion = termsVersionOf(body.termsVersion);
  await ctx.db.batch([
    ctx.db.prepare('UPDATE players SET terms_version = ?, terms_accepted_at = ? WHERE id = ?').bind(termsVersion, iso(ctx.now), player.id),
    touch(ctx, player.id),
  ]);
  return json(meOf({ ...player, terms_version: termsVersion }));
};

const rename = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name', 'nameKind'], 'the request');
  const { name, kind } = checkPlayerName(string(body.name, 'name', 100), oneOf(body.nameKind, ['madeup', 'own'] as const, 'nameKind'));
  if (name === player.name && kind === player.name_kind) return json(meOf(player));
  if (player.name_changed_at && player.name_changed_at.slice(0, 10) === utcDay(ctx.now)) {
    fail('rate_limited', 'You can change your name once a day. Try again tomorrow.');
  }
  // A made-up name needs no review; a new own name of a reported player stays hidden until reviewed.
  await ctx.db
    .prepare('UPDATE players SET name = ?, name_kind = ?, name_changed_at = ?, reported = CASE WHEN ? = \'madeup\' THEN 0 ELSE reported END WHERE id = ?')
    .bind(name, kind, iso(ctx.now), kind, player.id)
    .run();
  return json(meOf({ ...player, name, name_kind: kind }));
};

/** Leave the beta: everything for this player, in one transaction. */
const leave = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const id = player.id;
  const db = ctx.db;
  await db.batch([
    // Leagues this player is the last member of go too.
    db
      .prepare(
        'DELETE FROM leagues WHERE id IN (SELECT league_id FROM league_members WHERE player_id = ?1) ' +
          'AND (SELECT COUNT(*) FROM league_members m WHERE m.league_id = leagues.id) = 1',
      )
      .bind(id),
    db.prepare('UPDATE leagues SET owner_id = NULL WHERE owner_id = ?').bind(id),
    db.prepare('DELETE FROM league_members WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM events WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM unfinished_rounds WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM opens WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM daily_starts WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM daily_scores WHERE player_id = ?').bind(id),
    db.prepare('DELETE FROM name_reports WHERE player_id = ?1 OR reporter_id = ?1').bind(id),
    // instr, not LIKE: D1 caps LIKE patterns at 50 characters.
    db.prepare('DELETE FROM rate_counters WHERE instr(key, ?) > 0').bind(`:k:${player.keyHash}`),
    db.prepare('DELETE FROM players WHERE id = ?').bind(id),
  ]);
  // That someone left, not who: a plain total for the day.
  await bestEffort(countToday(ctx, 'left'));
  return json({ deleted: true });
};

/**
 * Someone not in the beta opened the data policy, saw the join window, or chose Not now (WM, 10 Dec 2026):
 * one more in the day's total. No key, and deliberately no rate limit by address, as that would keep a
 * scrambled address for someone who hasn't joined; the day's total just stops at VISIT_COUNT_MAX.
 */
const countVisit = async (ctx: Ctx, what: string): Promise<Response> => {
  if (!Object.hasOwn(VISIT_COUNT_MAX, what)) fail('not_found', 'No such API route.');
  const kind = what as VisitCount;
  try {
    const { meta } = await countToday(ctx, kind, VISIT_COUNT_MAX[kind]).run();
    return json({ counted: meta.changes > 0 });
  } catch (error) {
    // Nobody is shown an error over a count (a preview can be ahead of its database).
    console.error('Not counted:', error);
    return json({ counted: false });
  }
};

// ---- Records of play -----------------------------------------------------------------------------

const DEVICES = ['phone', 'tablet', 'desktop'] as const;
const MAX_EVENTS = 20;

const eventTime = (value: unknown, now: number): string => {
  const at = string(value, 'at', 40);
  const ms = Date.parse(at);
  if (!Number.isFinite(ms) || ms > now + DAY_MS || ms < now - RETENTION_DAYS * DAY_MS) fail('bad_request', 'An event has a time that is not valid.');
  return new Date(ms).toISOString();
};

const appVersionOf = (value: unknown): string => {
  const version = string(value, 'appVersion', 40, 1);
  return /^[\w.+-]+$/.test(version) ? version : fail('bad_request', 'appVersion is not valid.');
};

const roundIdOf = (value: unknown): string => {
  const id = string(value, 'roundId', 40, 1);
  return /^[\w-]+$/.test(id) ? id : fail('bad_request', 'roundId is not valid.');
};

const modeOf = (value: unknown): string => {
  const mode = string(value, 'mode', 20, 1);
  return /^[a-z]+$/.test(mode) ? mode : fail('bad_request', 'mode is not valid.');
};

/** Checks one event and returns the statements that store it for a player. */
const parseEvent = (ctx: Ctx, value: unknown): ((playerId: string) => D1PreparedStatement[]) => {
  const { db, now } = ctx;
  const received = iso(now);
  const event = object(value, 'An event');
  const kind = oneOf(event.kind, ['round', 'error', 'start', 'progress', 'open'] as const, 'kind');

  if (kind === 'round') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'mode', 'scope', 'score', 'max', 'questions', 'seconds', 'device', 'appVersion'], 'a round event');
    const roundId = event.roundId === undefined ? null : roundIdOf(event.roundId);
    const data = {
      mode: modeOf(event.mode),
      scope: oneOf(event.scope, SCOPES, 'scope'),
      score: integer(event.score, 'score', 0, 10_000_000),
      max: integer(event.max, 'max', 0, 10_000_000),
      questions: integer(event.questions, 'questions', 0, 10_000),
      seconds: number(event.seconds, 'seconds', 0, 86_400),
      device: oneOf(event.device, DEVICES, 'device'),
    };
    const at = eventTime(event.at, now);
    const appVersion = appVersionOf(event.appVersion);
    return (playerId) => [
      // The same round sent again (a retry after a lost answer) is stored once.
      db
        .prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
        .bind(playerId, at, received, kind, appVersion, JSON.stringify(data), roundId),
      ...(roundId ? [db.prepare('DELETE FROM unfinished_rounds WHERE player_id = ? AND round_id = ?').bind(playerId, roundId)] : []),
    ];
  }

  if (kind === 'start') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'mode', 'scope', 'questions', 'device', 'appVersion'], 'a start event');
    const at = eventTime(event.at, now);
    const roundId = roundIdOf(event.roundId);
    const mode = modeOf(event.mode);
    const scope = oneOf(event.scope, SCOPES, 'scope');
    const questions = integer(event.questions, 'questions', 0, 10_000);
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    return (playerId) => [
      // Taken up again: the first start stands, and the round isn't left alone any more. Already finished
      // (in another tab, say): nothing.
      db
        .prepare(
          'INSERT INTO unfinished_rounds (player_id, round_id, mode, scope, questions, answered, started_at, updated_at, device, app_version) ' +
            'SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?6, ?7, ?8 WHERE NOT EXISTS (SELECT 1 FROM events WHERE player_id = ?1 AND round_id = ?2) ' +
            'ON CONFLICT (player_id, round_id) DO UPDATE SET updated_at = MAX(updated_at, excluded.updated_at)',
        )
        .bind(playerId, roundId, mode, scope, questions, at, device, appVersion),
    ];
  }

  if (kind === 'progress') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'answered'], 'a progress event');
    const at = eventTime(event.at, now);
    const roundId = roundIdOf(event.roundId);
    const answered = integer(event.answered, 'answered', 0, 10_000);
    return (playerId) => [
      db
        .prepare('UPDATE unfinished_rounds SET answered = MAX(answered, ?1), updated_at = MAX(updated_at, ?2) WHERE player_id = ?3 AND round_id = ?4')
        .bind(answered, at, playerId, roundId),
    ];
  }

  if (kind === 'open') {
    onlyKeys(event, ['kind', 'at', 'what', 'screen', 'beforeJoining', 'device', 'appVersion'], 'an open event');
    const at = eventTime(event.at, now);
    const what = oneOf(event.what, HELP_PAGES, 'what');
    const screen = string(event.screen, 'screen', 100);
    const before = event.beforeJoining === undefined ? false : boolean(event.beforeJoining, 'beforeJoining');
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    return (playerId) => [
      db
        .prepare('INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(playerId, at, received, what, screen, before ? 1 : 0, device, appVersion),
    ];
  }

  onlyKeys(event, ['kind', 'at', 'message', 'screen', 'device', 'appVersion'], 'an error event');
  const data = {
    message: string(event.message, 'message', 300),
    screen: string(event.screen, 'screen', 100),
    device: oneOf(event.device, DEVICES, 'device'),
  };
  const at = eventTime(event.at, now);
  const appVersion = appVersionOf(event.appVersion);
  return (playerId) => [
    db
      .prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(playerId, at, received, kind, appVersion, JSON.stringify(data)),
  ];
};

const events = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'events', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['events'], 'the request');
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) fail('bad_request', `Send a list of at most ${MAX_EVENTS} events.`);
  // All are checked before any is stored, and they are stored in the order they happened.
  const parsed = (body.events as unknown[]).map((event) => parseEvent(ctx, event));
  await ctx.db.batch([...parsed.flatMap((store) => store(player.id)), touch(ctx, player.id)]);
  return json({ stored: parsed.length });
};

// ---- The Daily -----------------------------------------------------------------------------------

const openDay = (ctx: Ctx, day: string): void => {
  if (!openDays(ctx.now).includes(day)) fail('wrong_day', "That Daily isn't open any more. Today's is ready.");
};

const start = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'start', player.keyHash);
  openDay(ctx, day);
  // A second start for the same Daily keeps the first, so reloading doesn't reset the clock.
  const [, row] = await ctx.db.batch<{ start_id: string; started_at: number }>([
    ctx.db
      .prepare('INSERT INTO daily_starts (player_id, scope, day, start_id, started_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (player_id, scope, day) DO NOTHING')
      .bind(player.id, scope, day, randomHex(16), ctx.now),
    ctx.db.prepare('SELECT start_id, started_at FROM daily_starts WHERE player_id = ? AND scope = ? AND day = ?').bind(player.id, scope, day),
  ]);
  const started = row.results[0];
  return json({ startId: started.start_id, startedAt: iso(started.started_at) });
};

const parseAnswer = (value: unknown, index: number): DailyAnswer => {
  const what = `Answer ${index + 1}`;
  const answer = object(value, what);
  onlyKeys(answer, ['dimension', 'input', 'hintUsed', 'seconds'], what.toLowerCase());
  const input = object(answer.input, `${what}'s input`);
  onlyKeys(input, ['text', 'number', 'point', 'pickedId'], `${what.toLowerCase()}'s input`);
  const parsed: DailyAnswer['input'] = {};
  if (input.text !== undefined) parsed.text = string(input.text, `${what}'s text`, 100);
  if (input.number !== undefined) parsed.number = number(input.number, `${what}'s number`, -1e15, 1e15);
  if (input.pickedId !== undefined) {
    parsed.pickedId = string(input.pickedId, `${what}'s pick`, 16, 1);
  }
  if (input.point !== undefined) {
    const point = input.point;
    if (!Array.isArray(point) || point.length !== 2) fail('bad_request', `${what}'s point must be [lng, lat].`);
    parsed.point = [number((point as unknown[])[0], `${what}'s longitude`, -540, 540), number((point as unknown[])[1], `${what}'s latitude`, -90, 90)];
  }
  return {
    dimension: oneOf(answer.dimension, DIMENSIONS, `${what}'s dimension`),
    input: parsed,
    hintUsed: boolean(answer.hintUsed, `${what}'s hintUsed`),
    seconds: number(answer.seconds, `${what}'s seconds`, 0, 86_400),
  };
};

const resultOf = async (ctx: Ctx, playerId: string, scope: Scope, day: string): Promise<DailyPostResponse> => {
  const own = await ctx.db
    .prepare('SELECT score, max, per_question, untimed FROM daily_scores WHERE player_id = ? AND scope = ? AND day = ?')
    .bind(playerId, scope, day)
    .first<{ score: number; max: number; per_question: string; untimed: number }>();
  if (!own) return fail('not_found', 'No post for that Daily.');
  const counts = await ctx.db
    .prepare('SELECT COUNT(*) AS total, SUM(score > ?1) AS above, SUM(score < ?1) AS below FROM daily_scores WHERE scope = ?2 AND day = ?3 AND untimed = 0')
    .bind(own.score, scope, day)
    .first<{ total: number; above: number | null; below: number | null }>();
  const total = Number(counts?.total ?? 0);
  const untimed = Boolean(own.untimed);
  return {
    score: own.score,
    max: own.max,
    perQuestion: JSON.parse(own.per_question) as number[],
    untimed,
    rank: untimed ? null : Number(counts?.above ?? 0) + 1,
    of: total,
    // "You beat N% today": the share of the other timed players with a lower score.
    beatPercent: untimed || total < 2 ? null : Math.round((100 * Number(counts?.below ?? 0)) / (total - 1)),
  };
};

const post = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'post', player.keyHash);
  openDay(ctx, day);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['startId', 'dataVersion', 'answers'], 'the request');
  const startId = body.startId === null ? null : string(body.startId, 'startId', 64, 1);
  const dataVersion = string(body.dataVersion, 'dataVersion', 64);
  if (!Array.isArray(body.answers) || body.answers.length > 10) fail('bad_request', 'answers must be a list.');
  const answers = (body.answers as unknown[]).map(parseAnswer);

  const keys = ctx.deps.keys.scopes[scope];
  if (dataVersion !== keys.dataVersion) fail('stale_data', 'EarthQuiz has new data. Please reload the page and try again.');
  const posted = await ctx.db.prepare('SELECT 1 AS posted FROM daily_scores WHERE player_id = ? AND scope = ? AND day = ?').bind(player.id, scope, day).first();
  if (posted) fail('already_posted', "You've already posted this Daily.", { result: await resultOf(ctx, player.id, scope, day) });

  // Re-scored with the app's own scoring code; the client's total is never used.
  const scored = scoreDaily(keys, day, answers);

  // The start token: the server's own clock from question 1 to the post.
  const started = startId
    ? await ctx.db
        .prepare('SELECT started_at FROM daily_starts WHERE player_id = ? AND scope = ? AND day = ? AND start_id = ?')
        .bind(player.id, scope, day, startId)
        .first<{ started_at: number }>()
    : null;
  const elapsed = started ? (ctx.now - started.started_at) / 1000 : null;
  const deviceSeconds = answers.reduce((sum, a) => sum + a.seconds, 0);
  if ((elapsed !== null && elapsed < DAILY_MIN_SECONDS) || deviceSeconds < DAILY_MIN_SECONDS) {
    fail('bad_request', `That was too quick to count: under ${DAILY_MIN_SECONDS} seconds for the whole Daily.`);
  }
  const untimed = elapsed === null || elapsed > DAILY_MAX_SECONDS || answers.some((a) => a.seconds > QUESTION_MAX_SECONDS);

  // Streak: consecutive days with a post, any scope. Another post today keeps today's streak.
  const prior = await ctx.db
    .prepare('SELECT MAX(CASE WHEN day = ?2 THEN streak END) AS previous, MAX(CASE WHEN day = ?3 THEN streak END) AS same FROM daily_scores WHERE player_id = ?1 AND day IN (?2, ?3)')
    .bind(player.id, addDays(day, -1), day)
    .first<{ previous: number | null; same: number | null }>();
  const streak = prior?.same ?? (prior?.previous ? prior.previous + 1 : 1);

  const [inserted] = await ctx.db.batch([
    ctx.db
      .prepare(
        'INSERT INTO daily_scores (player_id, scope, day, score, max, per_question, answers, data_version, seconds, posted_at, untimed, streak) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (player_id, scope, day) DO NOTHING',
      )
      .bind(
        player.id,
        scope,
        day,
        scored.score,
        scored.max,
        JSON.stringify(scored.perQuestion),
        JSON.stringify(answers),
        dataVersion,
        elapsed,
        iso(ctx.now),
        untimed ? 1 : 0,
        streak,
      ),
    // Yesterday's Daily, posted in the first hour after midnight once today's already has been: today's posts were
    // counted without it, so they carry on from this one (audit C-02, 13 Dec 2026). No rows unless that happened.
    ctx.db.prepare('UPDATE daily_scores SET streak = ? WHERE player_id = ? AND day = ?').bind(streak + 1, player.id, addDays(day, 1)),
    touch(ctx, player.id),
  ]);
  // Which places this Daily asked, once per Daily, so its answers can be read later.
  await bestEffort(
    ctx.db
      .prepare('INSERT INTO daily_questions (scope, day, data_version, questions) VALUES (?, ?, ?, ?) ON CONFLICT (scope, day) DO NOTHING')
      .bind(scope, day, dataVersion, JSON.stringify(dailyQuestions(keys, day))),
  );
  if (!inserted.meta.changes) fail('already_posted', "You've already posted this Daily.", { result: await resultOf(ctx, player.id, scope, day) });
  return json(await resultOf(ctx, player.id, scope, day));
};

// ---- Boards --------------------------------------------------------------------------------------

/** The player for an optional key on a public GET: unknown keys just get no "me" row. */
const optionalPlayerId = async (ctx: Ctx): Promise<string | null> => {
  const key = deviceKey(ctx.request);
  if (!key) return null;
  const player = await findPlayer(ctx.db, await sha256Hex(key));
  return player?.id ?? null;
};

/** Public boards are cached for 30 s, except when a key was sent (the answer then holds "me"). */
const boardResponse = (ctx: Ctx, body: unknown): Response => {
  const response = json(body, 200, ctx.request.headers.has('Authorization') ? 'private, no-store' : 'public, max-age=30');
  response.headers.set('Vary', 'Authorization');
  return response;
};

/** Scores from before the public boards opened were posted to leagues only: never public. `day`: a Daily's, or a week's Monday. */
const publicOnly = (ctx: Ctx, day: string): void => {
  const { publicBoardsFrom = PUBLIC_BOARDS_FROM } = ctx.deps;
  if (!isPublicDay(day, publicBoardsFrom)) fail('not_found', 'There’s no public leaderboard at the moment. Your leagues are still here.');
};

const dailyBoardRoute = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  publicOnly(ctx, day);
  return boardResponse(ctx, await dailyBoard(ctx.db, scope, day, await optionalPlayerId(ctx)));
};

const weekBoardRoute = async (ctx: Ctx, kind: string): Promise<Response> => {
  const boardKind = oneOf(kind, ['points', 'streak'] as const, 'The board');
  const today = utcDay(ctx.now);
  const week = new URL(ctx.request.url).searchParams.get('week') ?? mondayOf(today);
  if (!isDay(week) || mondayOf(week) !== week) fail('bad_request', 'week must be a Monday, YYYY-MM-DD.');
  publicOnly(ctx, week);
  return boardResponse(ctx, await weekBoard(ctx.db, boardKind, week, today, await optionalPlayerId(ctx)));
};

// ---- Leagues -------------------------------------------------------------------------------------

// Crockford's base 32: no I, L, O or U, so a code read aloud or copied by hand is unambiguous.
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const newCode = (): string => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => CODE_ALPHABET[b & 31]).join('');

/** A code as typed: case, spaces and dashes ignored; O read as 0, I and L as 1. */
export const normaliseCode = (raw: string): string =>
  raw.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');

const codeOf = (raw: unknown): string => {
  const code = normaliseCode(string(raw, 'code', 20));
  return /^[0-9A-HJKMNP-TV-Z]{6}$/.test(code) ? code : fail('not_found', 'No league has that code.');
};

type LeagueRow = { id: number; code: string; name: string; members: number };

const findLeague = (ctx: Ctx, code: string): Promise<LeagueRow | null> =>
  ctx.db
    .prepare('SELECT id, code, name, (SELECT COUNT(*) FROM league_members m WHERE m.league_id = leagues.id) AS members FROM leagues WHERE code = ?')
    .bind(code)
    .first<LeagueRow>();

const isMember = async (ctx: Ctx, leagueId: number, playerId: string): Promise<boolean> =>
  Boolean(await ctx.db.prepare('SELECT 1 AS yes FROM league_members WHERE league_id = ? AND player_id = ?').bind(leagueId, playerId).first());

const leagueCount = async (ctx: Ctx, playerId: string): Promise<number> =>
  Number((await ctx.db.prepare('SELECT COUNT(*) AS n FROM league_members WHERE player_id = ?').bind(playerId).first<{ n: number }>())?.n ?? 0);

const leagueView = async (ctx: Ctx, league: LeagueRow, playerId: string): Promise<League> => {
  const today = openDays(ctx.now)[0];
  const monday = mondayOf(today);
  const players = await ctx.db
    .prepare(
      'SELECT p.id, p.name, p.name_kind, p.reported FROM league_members m JOIN players p ON p.id = m.player_id ' +
        'WHERE m.league_id = ? ORDER BY m.joined_at, p.id',
    )
    .bind(league.id)
    .all<{ id: string; name: string; name_kind: string; reported: number }>();
  const [world, china, points, streak] = await Promise.all([
    dailyBoard(ctx.db, 'world', today, playerId, league.id),
    dailyBoard(ctx.db, 'china', today, playerId, league.id),
    weekBoard(ctx.db, 'points', monday, today, playerId, league.id),
    weekBoard(ctx.db, 'streak', monday, today, playerId, league.id),
  ]);
  return { code: league.code, name: league.name, members: league.members, players: players.results.map((p) => ({ playerId: p.id, name: shownName(p) })), daily: { world, china }, week: { points, streak } };
};

const createLeague = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'leagueCreate', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['name'], 'the request');
  const name = checkCustomName(string(body.name, 'name', 100), LEAGUE_NAME_MAX);
  if ((await leagueCount(ctx, player.id)) >= LEAGUES_PER_PLAYER) fail('too_many_leagues', `You can be in at most ${LEAGUES_PER_PLAYER} leagues.`);
  const now = iso(ctx.now);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = newCode();
    if (await findLeague(ctx, code)) continue;
    await ctx.db.batch([
      ctx.db.prepare('INSERT INTO leagues (code, name, owner_id, created_at) VALUES (?, ?, ?, ?)').bind(code, name, player.id, now),
      ctx.db.prepare('INSERT INTO league_members (league_id, player_id, joined_at) SELECT id, ?, ? FROM leagues WHERE code = ?').bind(player.id, now, code),
    ]);
    const league = await findLeague(ctx, code);
    if (league) return json(await leagueView(ctx, league, player.id));
  }
  return fail('server_error', "Couldn't make a league code. Please try again.");
};

const joinLeague = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'leagueJoin', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['code'], 'the request');
  const league = (await findLeague(ctx, codeOf(body.code))) ?? fail('not_found', 'No league has that code.');
  if (!(await isMember(ctx, league.id, player.id))) {
    if ((await leagueCount(ctx, player.id)) >= LEAGUES_PER_PLAYER) fail('too_many_leagues', `You can be in at most ${LEAGUES_PER_PLAYER} leagues.`);
    const added = await ctx.db
      .prepare('INSERT INTO league_members (league_id, player_id, joined_at) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM league_members WHERE league_id = ?1) < ?4')
      .bind(league.id, player.id, iso(ctx.now), LEAGUE_MAX_MEMBERS)
      .run();
    if (!added.meta.changes) fail('league_full', `That league is full (${LEAGUE_MAX_MEMBERS} players).`);
  }
  return json(await leagueView(ctx, (await findLeague(ctx, league.code))!, player.id));
};

/**
 * An invite link: the league's name, for anyone with its code. Asked before joining the beta too (WM, 11 Dec 2026:
 * the invitation says which league), with no key and nothing about whoever asks.
 */
const inviteRoute = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  await limit(ctx, 'leagueInvite');
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  const playerId = await optionalPlayerId(ctx);
  const joined = playerId !== null && (await isMember(ctx, league.id, playerId));
  const invitation: LeagueInvitation = { code: league.code, name: league.name, members: Number(league.members), joined };
  return json(invitation);
};

const leaveLeague = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  await ctx.db.batch([
    ctx.db.prepare('DELETE FROM league_members WHERE league_id = ? AND player_id = ?').bind(league.id, player.id),
    ctx.db.prepare('DELETE FROM leagues WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM league_members WHERE league_id = ?1)').bind(league.id),
  ]);
  return json({ left: true });
};

const myLeagues = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const rows = await ctx.db
    .prepare(
      'SELECT l.code, l.name, (SELECT COUNT(*) FROM league_members x WHERE x.league_id = l.id) AS members ' +
        'FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE m.player_id = ? ORDER BY m.joined_at, l.code',
    )
    .bind(player.id)
    .all<LeagueSummary>();
  return json({ leagues: rows.results.map((r) => ({ code: r.code, name: r.name, members: Number(r.members) })) });
};

const leagueRoute = async (ctx: Ctx, rawCode: string): Promise<Response> => {
  const player = await playerOf(ctx, false);
  const league = (await findLeague(ctx, codeOf(rawCode))) ?? fail('not_found', 'No league has that code.');
  if (!(await isMember(ctx, league.id, player.id))) fail('not_found', "You're not in that league.");
  return json(await leagueView(ctx, league, player.id));
};

// ---- Reports -------------------------------------------------------------------------------------

const reportName = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'report', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['playerId'], 'the request');
  const target = string(body.playerId, 'playerId', 16);
  if (!/^[0-9a-f]{16}$/.test(target)) fail('not_found', 'No player has that id.');
  const reported = await ctx.db.prepare('SELECT id, name FROM players WHERE id = ?').bind(target).first<{ id: string; name: string }>();
  if (!reported) fail('not_found', 'No player has that id.');
  // Shown as a made-up name until WM reviews it (README: "Reviewing reported names").
  await ctx.db.batch([
    ctx.db
      .prepare('INSERT INTO name_reports (reporter_id, player_id, name, at) VALUES (?, ?, ?, ?) ON CONFLICT (reporter_id, player_id) DO NOTHING')
      .bind(player.id, target, reported!.name, iso(ctx.now)),
    ctx.db.prepare("UPDATE players SET reported = 1 WHERE id = ? AND name_kind = 'own'").bind(target),
  ]);
  return json({ reported: true });
};

// ---- Routing -------------------------------------------------------------------------------------

const scopeOf = (value: string): Scope => (SCOPES as readonly string[]).includes(value) ? (value as Scope) : fail('not_found', 'Unknown scope.');
const dayOf = (value: string): string => (isDay(value) ? value : fail('bad_request', 'The day must be YYYY-MM-DD.'));

type Route = { method: string; pattern: string[]; run: (ctx: Ctx, params: string[]) => Promise<Response> };

// `:` marks a path parameter.
const ROUTES: Route[] = [
  { method: 'GET', pattern: ['health'], run: async (ctx) => json({ ok: true, dailyKeys: { from: ctx.deps.keys.from, to: ctx.deps.keys.to } }) },
  { method: 'POST', pattern: ['beta', 'join'], run: join },
  { method: 'GET', pattern: ['beta', 'me'], run: me },
  { method: 'POST', pattern: ['beta', 'accept'], run: accept },
  { method: 'PATCH', pattern: ['player'], run: rename },
  { method: 'DELETE', pattern: ['player'], run: leave },
  { method: 'POST', pattern: ['events'], run: events },
  { method: 'POST', pattern: ['count', ':'], run: (ctx, [what]) => countVisit(ctx, what) },
  { method: 'POST', pattern: ['daily', ':', ':', 'start'], run: (ctx, [scope, day]) => start(ctx, scopeOf(scope), dayOf(day)) },
  { method: 'POST', pattern: ['daily', ':', ':'], run: (ctx, [scope, day]) => post(ctx, scopeOf(scope), dayOf(day)) },
  { method: 'GET', pattern: ['board', 'daily', ':', ':'], run: (ctx, [scope, day]) => dailyBoardRoute(ctx, scopeOf(scope), dayOf(day)) },
  { method: 'GET', pattern: ['board', 'week', ':'], run: (ctx, [kind]) => weekBoardRoute(ctx, kind) },
  { method: 'POST', pattern: ['league'], run: createLeague },
  { method: 'POST', pattern: ['league', 'join'], run: joinLeague },
  { method: 'GET', pattern: ['league', ':', 'invite'], run: (ctx, [code]) => inviteRoute(ctx, code) },
  { method: 'DELETE', pattern: ['league', ':', 'me'], run: (ctx, [code]) => leaveLeague(ctx, code) },
  { method: 'GET', pattern: ['leagues', 'me'], run: myLeagues },
  { method: 'GET', pattern: ['league', ':'], run: (ctx, [code]) => leagueRoute(ctx, code) },
  { method: 'POST', pattern: ['report-name'], run: reportName },
];

const match = (pattern: string[], parts: string[]): string[] | null => {
  if (pattern.length !== parts.length) return null;
  const params: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    if (pattern[i] === ':') params.push(parts[i]);
    else if (pattern[i] !== parts[i]) return null;
  }
  return params;
};

/** Every /api/* request. Errors always come back as `{ error, message }` (contract). */
export const handleApi = async (request: Request, env: Env, deps: Deps): Promise<Response> => {
  try {
    if (!env.DB) return errorResponse(new ApiFailure('server_error', NOT_OPEN, 503));
    const url = new URL(request.url);
    let parts: string[];
    try {
      parts = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '').split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      return errorResponse(new ApiFailure('not_found', 'No such API route.'));
    }
    const candidates = ROUTES.map((route) => ({ route, params: match(route.pattern, parts) })).filter((c) => c.params);
    if (candidates.length === 0) return errorResponse(new ApiFailure('not_found', 'No such API route.'));
    const chosen = candidates.find((c) => c.route.method === request.method);
    if (!chosen) return errorResponse(new ApiFailure('bad_request', 'Method not allowed.', 405));
    const ctx: Ctx = {
      request,
      db: env.DB,
      env: env as Env & { DB: D1Database },
      deps,
      now: deps.now?.() ?? Date.now(),
      // Used only to derive a rate-limit counter key (server/rateLimit.ts); never stored or logged.
      ip: request.headers.get('CF-Connecting-IP') ?? 'unknown',
    };
    return await chosen.route.run(ctx, chosen.params!);
  } catch (error) {
    if (error instanceof ApiFailure) return errorResponse(error);
    const message = error instanceof Error ? error.message : String(error);
    // The databases exist but the migrations haven't run yet.
    if (/no such table/i.test(message)) return errorResponse(new ApiFailure('server_error', NOT_OPEN, 503));
    console.error('api error:', message.slice(0, 200));
    return errorResponse(new ApiFailure('server_error', 'Something went wrong. Please try again.'));
  }
};

