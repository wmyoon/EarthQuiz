// The beta API's shared parts: the request context, keys and players, and small helpers.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import {
  APP_OUTDATED_MESSAGE, BETA_TERMS_VERSION, DRAW_HEADER, drawNeededOn, MOVE_HEADER, MOVED_MESSAGE, type Me, type Moved, type NameKind, type Scope, type VisitCount,
} from '../../src/api/contract';
import { type QuizDimension } from '../../src/types';
import { type AnswerKeys } from '../answerKeys';
import { fail } from '../http';
import { checkLimits, type LimitName } from '../rateLimit';
import { utcDay } from '../time';
import { type D1Database, type D1PreparedStatement, type Env } from '../types';
import { integer } from '../validate';

/** `publicBoardsFrom`: the tests' own PUBLIC_BOARDS_FROM. `draw`: the draw they ask of a copy, whatever the day. */
export type Deps = { keys: AnswerKeys; now?: () => number; publicBoardsFrom?: string | null; draw?: number };

export type PlayerRow = {
  id: string;
  key_hash: string;
  /** '' until one is chosen (WM, 20 Dec 2026: not on joining, but when a league is started or joined). */
  name: string;
  name_kind: NameKind;
  terms_version: number;
  /** When it last changed; the first change, which is free, has a note after the time (membership.ts). */
  name_changed_at: string | null;
  reported: number;
  last_seen_day: string;
  /**
   * How many times the account has moved to another copy of EarthQuiz, when it last did, and whether into an app on a
   * Home Screen (migrations/0008). Absent on a preview that is ahead of its database: then no copy is ever behind.
   */
  moves?: number;
  moved_at?: string | null;
  moved_home?: number;
};

export type Ctx = {
  request: Request;
  db: D1Database;
  env: Env & { DB: D1Database };
  deps: Deps;
  now: number;
  ip: string;
};

export const SCOPES: readonly Scope[] = ['world', 'china'];
export const DIMENSIONS: readonly QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
export const NOT_OPEN = "The beta isn't open yet.";

// ---- Keys and players ----------------------------------------------------------------------------

export const KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const hex = (buffer: ArrayBuffer): string => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

export const sha256Hex = async (text: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

export const randomHex = (bytes: number): string => hex(crypto.getRandomValues(new Uint8Array(bytes)).buffer as ArrayBuffer);

/** The device key from `Authorization: Device <key>`, or null when there is no such header. */
export const deviceKey = (request: Request): string | null => {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = /^Device (\S+)$/.exec(header.trim());
  if (!match || !KEY_PATTERN.test(match[1])) return fail('unauthorised', 'The device key is not valid.');
  return match[1];
};

export const keyHashOf = async (ctx: Ctx): Promise<string> => {
  const key = deviceKey(ctx.request);
  return key ? sha256Hex(key) : fail('unauthorised', 'This needs a device key.');
};

export const findPlayer = (db: D1Database, keyHash: string): Promise<PlayerRow | null> =>
  db.prepare('SELECT * FROM players WHERE key_hash = ?').bind(keyHash).first<PlayerRow>();

/**
 * The rules of the Daily's draw that the app making the request plays by (DAILY_DRAW, as that copy has it). A copy
 * from before the number was sent plays by the first; so does one that sends anything but a whole number from 1 up.
 */
export const drawOf = (request: Request): number => {
  const sent = Number(request.headers.get(DRAW_HEADER) ?? '');
  return Number.isInteger(sent) && sent >= 1 ? sent : 1;
};

/** The count of the account's moves that the copy making the request holds (MOVE_HEADER). None sent: 0, as on joining. */
export const moveOf = (request: Request): number => {
  const sent = Number(request.headers.get(MOVE_HEADER) ?? '');
  return Number.isInteger(sent) && sent >= 0 ? sent : 0;
};

/** Where the account went, if the copy making the request is behind; null for the copy that holds it. */
export const movedOf = (request: Request, player: Pick<PlayerRow, 'moves' | 'moved_at' | 'moved_home'>): Moved | null =>
  moveOf(request) < (player.moves ?? 0) ? { at: player.moved_at ?? '', home: player.moved_home === 1 } : null;

/** One copy plays: nothing is taken from a copy the account has moved away from, and it is told where the account went. */
export const refuseMoved = (ctx: Ctx, player: Pick<PlayerRow, 'moves' | 'moved_at' | 'moved_home'>): void => {
  const moved = movedOf(ctx.request, player);
  if (moved) fail('moved', MOVED_MESSAGE, { moved });
};

/**
 * The player behind the request's key; with `terms`, also requires the current welcome text, a copy of the app
 * that plays by the draw of the day (the second from its set day, `drawNeededOn`), and the copy that holds the account
 * (one copy plays; `whenMoved` 'allowed' for the little a copy left behind may still do). (Without: what a tester can
 * always do, such as reading the new text and leaving.)
 */
export const playerOf = async (ctx: Ctx, terms = true, whenMoved: 'refused' | 'allowed' = 'refused'): Promise<PlayerRow & { keyHash: string }> => {
  const keyHash = await keyHashOf(ctx);
  const player = await findPlayer(ctx.db, keyHash);
  if (!player) return fail('not_joined', "You're not in the beta.");
  if (terms && drawOf(ctx.request) < (ctx.deps.draw ?? drawNeededOn(utcDay(ctx.now)))) fail('app_outdated', APP_OUTDATED_MESSAGE);
  if (terms && whenMoved === 'refused') refuseMoved(ctx, player);
  if (terms && player.terms_version < BETA_TERMS_VERSION) fail('terms_outdated', 'What the beta records has changed. Please accept the new text first.');
  return { ...player, keyHash };
};

/**
 * Others are about to see this player, in a league or on a board: they need a name first (WM, 20 Dec 2026). The app asks
 * for one in the same window, so this is only met by a request it didn't make.
 */
export const needName = (player: Pick<PlayerRow, 'name'>): void => {
  if (!player.name) fail('name_needed', 'Choose a player name first.');
};

export const meOf = (player: Pick<PlayerRow, 'id' | 'name' | 'name_kind' | 'terms_version'>): Me => ({
  playerId: player.id,
  name: player.name,
  nameKind: player.name_kind,
  termsVersion: player.terms_version,
});

export const limit = (ctx: Ctx, name: LimitName, keyHash?: string, weight = 1): Promise<void> =>
  checkLimits(ctx.env, name, { keyHash, ip: ctx.ip }, ctx.now, weight);

export const iso = (ms: number): string => new Date(ms).toISOString();

/** Marks the player active today (at most one write a day); idle players are deleted after 12 months. */
export const touch = (ctx: Ctx, playerId: string) =>
  ctx.db.prepare('UPDATE players SET last_seen_day = ?1 WHERE id = ?2 AND last_seen_day <> ?1').bind(utcDay(ctx.now), playerId);

/** One more in today's total of `what` (daily_counts): a plain number, with nothing about anyone. */
export const countToday = (ctx: Ctx, what: 'joined' | 'left' | VisitCount, max = 1_000_000) =>
  ctx.db
    .prepare('INSERT INTO daily_counts (day, what, count) VALUES (?1, ?2, 1) ON CONFLICT (day, what) DO UPDATE SET count = count + 1 WHERE count < ?3')
    .bind(utcDay(ctx.now), what, max);

/** Counting never gets in a player's way: if it fails, what they were doing still goes ahead. */
export const bestEffort = async (statement: D1PreparedStatement): Promise<void> => {
  try {
    await statement.run();
  } catch (error) {
    console.error('Not counted:', error);
  }
};

export const termsVersionOf = (value: unknown): number => {
  const version = integer(value, 'termsVersion', 0, 1000);
  if (version < BETA_TERMS_VERSION) fail('terms_outdated', 'What the beta records has changed. Please reload EarthQuiz.');
  if (version > BETA_TERMS_VERSION) fail('bad_request', 'Unknown version of the welcome text.');
  return version;
};
