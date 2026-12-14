// The beta API: records of play (rounds started, answered and finished, opens, errors).
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { HELP_PAGES, RETENTION_DAYS } from '../../src/api/contract';
import { fail, json, readJson } from '../http';
import { DAY_MS } from '../time';
import { type D1PreparedStatement } from '../types';
import { boolean, integer, number, object, oneOf, onlyKeys, string } from '../validate';
import { SCOPES, playerOf, limit, iso, touch, type Ctx } from './context';

// ---- Records of play -----------------------------------------------------------------------------

export const DEVICES = ['phone', 'tablet', 'desktop'] as const;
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

/** Checks one event and returns the statements that store it for a player. */
export const parseEvent = (ctx: Ctx, value: unknown): ((playerId: string) => D1PreparedStatement[]) => {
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
  await ctx.db.batch([...parsed.flatMap((store) => store(player.id)), touch(ctx, player.id)]);
  return json({ stored: parsed.length });
};
