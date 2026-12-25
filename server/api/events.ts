// The beta API: records of play (visits, rounds started, answered and finished, opens and presses, errors).
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import {
  DEVICE_CLASSES, EARLY_ERRORS_MAX, HELP_PAGES, LOADS, NEXT_STEPS, PRESSES, RETENTION_DAYS, SCREENS, SYSTEMS, VISIT_PROBLEMS_MAX, VISIT_SCREENS_MAX, WAYS_IN,
} from '../../src/api/contract';
import { fail, json, readJson } from '../http';
import { DAY_MS, utcDay } from '../time';
import { type D1PreparedStatement } from '../types';
import { boolean, integer, number, object, oneOf, onlyKeys, string } from '../validate';
import { SCOPES, playerOf, limit, iso, touch, type Ctx } from './context';
import { answersOf, countAnswers, type RoundAnswers } from './totals';

// ---- Records of play -----------------------------------------------------------------------------

export const DEVICES = DEVICE_CLASSES;
export const MAX_EVENTS = 20;

export const eventTime = (value: unknown, now: number): string => {
  const at = string(value, 'at', 40);
  const ms = Date.parse(at);
  if (!Number.isFinite(ms) || ms > now + DAY_MS || ms < now - RETENTION_DAYS * DAY_MS) fail('bad_request', 'An event has a time that is not valid.');
  return new Date(ms).toISOString();
};

export const appVersionOf = (value: unknown): string => {
  const version = string(value, 'appVersion', 40, 1);
  return /^[\w.+-]+$/.test(version) ? version : fail('bad_request', 'appVersion is not valid.');
};

export const roundIdOf = (value: unknown): string => {
  const id = string(value, 'roundId', 40, 1);
  return /^[\w-]+$/.test(id) ? id : fail('bad_request', 'roundId is not valid.');
};

export const modeOf = (value: unknown): string => {
  const mode = string(value, 'mode', 20, 1);
  return /^[a-z]+$/.test(mode) ? mode : fail('bad_request', 'mode is not valid.');
};

/** A field that needn't be there: checked if it is, and left out of what's stored if it isn't. */
const optional = <T>(value: unknown, read: (value: unknown) => T): T | undefined => (value === undefined ? undefined : read(value));
const count = (what: string, max = 10_000) => (value: unknown): number => integer(value, what, 0, max);
const word = (what: string, pattern: RegExp) => (value: unknown): string => {
  const text = string(value, what, 60, 1);
  return pattern.test(text) ? text : fail('bad_request', `${what} is not valid.`);
};
/** A level, a region, or both: 'easy', 'north-america', 'medium:north-america' (engine/pinpoint.ts regionOf). */
const setupOf = word('setup', /^[a-z]+(-[a-z]+)*(:[a-z]+(-[a-z]+)*)?$/);
const askingOf = word('asking', /^[a-zA-Z]{1,20}$/);
const mapOf = (value: unknown) => oneOf(value, ['globe', 'flat'] as const, 'map');
const trueOnly = (what: string) => (value: unknown): true => (value === true ? true : fail('bad_request', `${what} must be true.`));
const listOf = <T>(value: unknown, what: string, max: number, read: (value: unknown) => T): T[] =>
  Array.isArray(value) && value.length <= max ? value.map(read) : fail('bad_request', `${what} must be a list of at most ${max}.`);
const medalsOf = (value: unknown): number[] => {
  const medals = listOf(value, 'medals', 3, count('medals'));
  return medals.length === 3 ? medals : fail('bad_request', 'medals must be three numbers.');
};
/** Where in the code an error was: this app's own file names, lines and columns, and nothing else can get in. */
const whereOf = (value: unknown): string => {
  const where = string(value, 'where', 200, 1);
  return /^[\w.-]+\.(js|mjs|ts|tsx):\d+(:\d+)?( < [\w.-]+\.(js|mjs|ts|tsx):\d+(:\d+)?)*$/.test(where) ? where : fail('bad_request', 'where is not valid.');
};
/** As JSON, which leaves out the fields that weren't sent. */
const known = (data: Record<string, unknown>): string => JSON.stringify(data);

/** What a visit's `data` holds (VisitEvent). */
const visitData = (event: Record<string, unknown>): string => {
  const settings = object(event.settings, 'settings');
  onlyKeys(settings, ['sound', 'miles', 'flat', 'skip'], 'settings');
  const loads = optional(event.loads, (value) => {
    const given = object(value, 'loads');
    onlyKeys(given, LOADS, 'loads');
    return Object.fromEntries(Object.entries(given).map(([what, ms]) => [what, integer(ms, what, 0, 3_600_000)]));
  });
  const problems = optional(event.problems, (value) => {
    const given = Object.entries(object(value, 'problems'));
    if (given.length > VISIT_PROBLEMS_MAX) fail('bad_request', 'Too many problems.');
    return Object.fromEntries(given.map(([what, n]) => [word('A problem', /^[a-z][a-z_:-]*$/)(what), integer(n, what, 1, 100_000)]));
  });
  const name = word('A game', /^[a-z]+$/);
  return known({
    home: optional(event.home, trueOnly('home')),
    via: optional(event.via, (value) => oneOf(value, WAYS_IN, 'via')),
    offline: optional(event.offline, trueOnly('offline')),
    language: optional(event.language, word('language', /^[a-z]{2,3}$/)),
    screens: listOf(event.screens, 'screens', VISIT_SCREENS_MAX, (value) => {
      const pair = Array.isArray(value) && value.length === 2 ? (value as unknown[]) : fail('bad_request', 'A screen must be a name and its seconds.');
      return [oneOf(pair[0], SCREENS, 'A screen'), integer(pair[1], 'seconds', 0, 86_400)];
    }),
    settings: {
      sound: boolean(settings.sound, 'sound'),
      miles: boolean(settings.miles, 'miles'),
      flat: listOf(settings.flat, 'flat', 20, name),
      skip: listOf(settings.skip, 'skip', 20, name),
    },
    loads,
    problems,
  });
};

/**
 * The statements that store an event for a player. A finished round also has its `answers`, for the totals: they are in
 * none of its statements. Its first statement answers with a row only when the round is stored for the first time.
 */
type Checked = { store: (playerId: string) => D1PreparedStatement[]; answers?: RoundAnswers };

/** Checks one event and returns the statements that store it for a player. */
export const parseEvent = (ctx: Ctx, value: unknown): Checked => {
  const { db, now } = ctx;
  const received = iso(now);
  const event = object(value, 'An event');
  const kind = oneOf(event.kind, ['round', 'error', 'start', 'progress', 'open', 'next', 'visit', 'press'] as const, 'kind');

  if (kind === 'round') {
    onlyKeys(
      event,
      ['kind', 'at', 'roundId', 'mode', 'scope', 'score', 'max', 'questions', 'seconds', 'setup', 'map', 'medals', 'hints', 'skips', 'hour', 'back', 'answers', 'device', 'appVersion'],
      'a round event',
    );
    const roundId = event.roundId === undefined ? null : roundIdOf(event.roundId);
    const data = {
      mode: modeOf(event.mode),
      scope: oneOf(event.scope, SCOPES, 'scope'),
      score: integer(event.score, 'score', 0, 10_000_000),
      max: integer(event.max, 'max', 0, 10_000_000),
      questions: integer(event.questions, 'questions', 0, 10_000),
      seconds: number(event.seconds, 'seconds', 0, 86_400),
      setup: optional(event.setup, setupOf),
      map: optional(event.map, mapOf),
      medals: optional(event.medals, medalsOf),
      hints: optional(event.hints, count('hints')),
      skips: optional(event.skips, count('skips')),
      hour: optional(event.hour, count('hour', 23)),
      back: optional(event.back, count('back')),
      device: oneOf(event.device, DEVICES, 'device'),
    };
    // For the totals only (api/totals.ts): never part of `data`, which is what's kept of the round under the player.
    const answers = optional(event.answers, answersOf);
    const at = eventTime(event.at, now);
    const appVersion = appVersionOf(event.appVersion);
    return {
      store: (playerId) => [
        // The same round sent again (a retry after a lost answer) is stored once: only then does a row come back.
        db
          .prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING RETURNING id')
          .bind(playerId, at, received, kind, appVersion, JSON.stringify(data), roundId),
        ...(roundId ? [db.prepare('DELETE FROM unfinished_rounds WHERE player_id = ? AND round_id = ?').bind(playerId, roundId)] : []),
      ],
      // Only a round with an id is stored once, so only its answers can be counted once.
      ...(answers?.length && roundId ? { answers: { mode: data.mode, scope: data.scope, answers } } : {}),
    };
  }

  if (kind === 'start') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'mode', 'scope', 'questions', 'setup', 'asking', 'back', 'device', 'appVersion'], 'a start event');
    const at = eventTime(event.at, now);
    const roundId = roundIdOf(event.roundId);
    const mode = modeOf(event.mode);
    const scope = oneOf(event.scope, SCOPES, 'scope');
    const questions = integer(event.questions, 'questions', 0, 10_000);
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    const data = known({ setup: optional(event.setup, setupOf), asking: optional(event.asking, askingOf), back: optional(event.back, count('back')) });
    return { store: (playerId) => [
      // Taken up again: the first start stands, and the round isn't left alone any more. Already finished
      // (in another tab, say): nothing.
      db
        .prepare(
          'INSERT INTO unfinished_rounds (player_id, round_id, mode, scope, questions, answered, started_at, updated_at, device, app_version, data) ' +
            'SELECT ?1, ?2, ?3, ?4, ?5, 0, ?6, ?6, ?7, ?8, ?9 WHERE NOT EXISTS (SELECT 1 FROM events WHERE player_id = ?1 AND round_id = ?2) ' +
            'ON CONFLICT (player_id, round_id) DO UPDATE SET updated_at = MAX(updated_at, excluded.updated_at), ' +
            "data = json_remove(json_patch(data, excluded.data), '$.left')",
        )
        .bind(playerId, roundId, mode, scope, questions, at, device, appVersion, data),
    ] };
  }

  if (kind === 'progress') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'answered', 'asking', 'map', 'left'], 'a progress event');
    const at = eventTime(event.at, now);
    const roundId = roundIdOf(event.roundId);
    const answered = integer(event.answered, 'answered', 0, 10_000);
    const data = known({
      asking: optional(event.asking, askingOf),
      map: optional(event.map, mapOf),
      left: optional(event.left, (value) => oneOf(value, ['saved', 'quit'] as const, 'left')),
    });
    return { store: (playerId) => [
      db
        .prepare('UPDATE unfinished_rounds SET answered = MAX(answered, ?1), updated_at = MAX(updated_at, ?2), data = json_patch(data, ?5) WHERE player_id = ?3 AND round_id = ?4')
        .bind(answered, at, playerId, roundId, data),
    ] };
  }

  // What was done straight after a round goes on the round's own record. Sent twice, it says the same.
  if (kind === 'next') {
    onlyKeys(event, ['kind', 'at', 'roundId', 'what'], 'a next event');
    eventTime(event.at, now);
    const roundId = roundIdOf(event.roundId);
    const what = oneOf(event.what, NEXT_STEPS, 'what');
    return { store: (playerId) => [
      db.prepare('UPDATE events SET data = json_patch(data, ?1) WHERE player_id = ?2 AND round_id = ?3').bind(JSON.stringify({ [what]: true }), playerId, roundId),
    ] };
  }

  if (kind === 'visit') {
    onlyKeys(event, ['kind', 'at', 'visitId', 'seconds', 'home', 'via', 'offline', 'language', 'screens', 'settings', 'loads', 'problems', 'device', 'appVersion'], 'a visit event');
    const at = eventTime(event.at, now);
    const visitId = roundIdOf(event.visitId);
    const seconds = integer(event.seconds, 'seconds', 0, 86_400);
    const data = visitData(event);
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    return { store: (playerId) => [
      // One row a visit: the newest account of it stands, whichever order they arrive in.
      db
        .prepare(
          'INSERT INTO visits (player_id, visit_id, at, received_at, seconds, data, device, app_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ' +
            'ON CONFLICT (player_id, visit_id) DO UPDATE SET received_at = excluded.received_at, seconds = excluded.seconds, data = excluded.data, ' +
            'device = excluded.device, app_version = excluded.app_version WHERE excluded.seconds >= visits.seconds',
        )
        .bind(playerId, visitId, at, received, seconds, data, device, appVersion),
    ] };
  }

  if (kind === 'press') {
    onlyKeys(event, ['kind', 'at', 'what', 'device', 'appVersion'], 'a press event');
    const at = eventTime(event.at, now);
    const what = oneOf(event.what, PRESSES, 'what');
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    return { store: (playerId) => [
      db
        .prepare("INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, ?, ?, ?, '', 0, ?, ?)")
        .bind(playerId, at, received, what, device, appVersion),
    ] };
  }

  if (kind === 'open') {
    onlyKeys(event, ['kind', 'at', 'what', 'screen', 'beforeJoining', 'device', 'appVersion'], 'an open event');
    const at = eventTime(event.at, now);
    const what = oneOf(event.what, HELP_PAGES, 'what');
    const screen = string(event.screen, 'screen', 100);
    const before = event.beforeJoining === undefined ? false : boolean(event.beforeJoining, 'beforeJoining');
    const device = oneOf(event.device, DEVICES, 'device');
    const appVersion = appVersionOf(event.appVersion);
    return { store: (playerId) => [
      db
        .prepare('INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(playerId, at, received, what, screen, before ? 1 : 0, device, appVersion),
    ] };
  }

  onlyKeys(event, ['kind', 'at', 'message', 'screen', 'where', 'system', 'mode', 'asking', 'offline', 'device', 'appVersion'], 'an error event');
  const data = {
    message: string(event.message, 'message', 300),
    screen: string(event.screen, 'screen', 100),
    where: optional(event.where, whereOf),
    system: optional(event.system, (value) => oneOf(value, SYSTEMS, 'system')),
    mode: optional(event.mode, modeOf),
    asking: optional(event.asking, askingOf),
    offline: optional(event.offline, trueOnly('offline')),
    device: oneOf(event.device, DEVICES, 'device'),
  };
  const at = eventTime(event.at, now);
  const appVersion = appVersionOf(event.appVersion);
  return { store: (playerId) => [
    db
      .prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(playerId, at, received, kind, appVersion, JSON.stringify(data)),
  ] };
};

export const events = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['events'], 'the request');
  if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) fail('bad_request', `Send a list of at most ${MAX_EVENTS} events.`);
  // All are checked before any is stored, and they are stored in the order they happened.
  const parsed = (body.events as unknown[]).map((event) => parseEvent(ctx, event));
  // Counted by event, not by request (SEC-1, 14 Dec 2026), and first: over the day's cap, nothing at all is
  // written, not even the request counters. The body is at most 4 KB, so checking it first costs little.
  if (parsed.length) await limit(ctx, 'eventRows', player.keyHash, parsed.length);
  await limit(ctx, 'events', player.keyHash);
  const statements = parsed.map(({ store }) => store(player.id));
  const results = await ctx.db.batch([...statements.flat(), touch(ctx, player.id)]);
  // The totals, once the records are in: the answers of each round stored for the first time (its first statement
  // answered with a row), so a round that arrives twice adds to them once.
  const fresh: RoundAnswers[] = [];
  let at = 0;
  parsed.forEach(({ answers }, i) => {
    if (answers && results[at]?.results.length) fresh.push(answers);
    at += statements[i].length;
  });
  if (fresh.length) await countAnswers(ctx, player.keyHash, fresh);
  return json({ stored: parsed.length });
};

/**
 * An error met by someone not in the beta: its message only, one more in that message's total for the day. No key, and no
 * limit by address, for the reason countVisit gives (api/membership.ts): what a day can hold is capped instead.
 */
export const earlyError = async (ctx: Ctx): Promise<Response> => {
  const body = await readJson(ctx.request);
  onlyKeys(body, ['message'], 'the request');
  const message = string(body.message, 'message', 300, 1);
  try {
    const { meta } = await ctx.db
      .prepare(
        'INSERT INTO early_errors (day, message, count) SELECT ?1, ?2, 1 ' +
          'WHERE (SELECT COUNT(*) FROM early_errors WHERE day = ?1) < ?3 OR EXISTS (SELECT 1 FROM early_errors WHERE day = ?1 AND message = ?2) ' +
          'ON CONFLICT (day, message) DO UPDATE SET count = count + 1 WHERE count < ?4',
      )
      .bind(utcDay(ctx.now), message, EARLY_ERRORS_MAX.messages, EARLY_ERRORS_MAX.times)
      .run();
    return json({ counted: meta.changes > 0 });
  } catch (error) {
    // Nobody is shown an error over a count (a preview can be ahead of its database).
    console.error('Not counted:', error);
    return json({ counted: false });
  }
};
