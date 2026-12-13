// The beta API: the public Daily and weekly boards.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { isPublicDay, PUBLIC_BOARDS_FROM, type Scope } from '../../src/api/contract';
import { dailyBoard, weekBoard } from '../boards';
import { fail, json } from '../http';
import { mondayOf, utcDay } from '../time';
import { isDay, oneOf } from '../validate';
import { sha256Hex, deviceKey, findPlayer, limit, type Ctx } from './context';

// ---- Boards --------------------------------------------------------------------------------------

/** The player for an optional key on a public GET: unknown keys just get no "me" row. */
export const optionalPlayerId = async (ctx: Ctx): Promise<string | null> => {
  const key = deviceKey(ctx.request);
  if (!key) return null;
  const player = await findPlayer(ctx.db, await sha256Hex(key));
  return player?.id ?? null;
};

/** A public board's "me": with a key, the request is counted, since it can't be answered from the cache. */
export const boardViewer = async (ctx: Ctx): Promise<string | null> => {
  if (deviceKey(ctx.request)) await limit(ctx, 'boardKeyed');
  return optionalPlayerId(ctx);
};

/**
 * Public boards are cached for 30 s, except when the answer holds "me" (a known key). An unknown key gets the
 * same answer as no key, so it is cached the same (audit P-01, 13 Dec 2026).
 */
export const boardResponse = (body: unknown, viewer: string | null): Response => {
  const response = json(body, 200, viewer ? 'private, no-store' : 'public, max-age=30');
  response.headers.set('Vary', 'Authorization');
  return response;
};

/** Scores from before the public boards opened were posted to leagues only: never public. `day`: a Daily's, or a week's Monday. */
export const publicOnly = (ctx: Ctx, day: string): void => {
  const { publicBoardsFrom = PUBLIC_BOARDS_FROM } = ctx.deps;
  if (!isPublicDay(day, publicBoardsFrom)) fail('not_found', 'There’s no public leaderboard at the moment. Your leagues are still here.');
};

export const dailyBoardRoute = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  publicOnly(ctx, day);
  const viewer = await boardViewer(ctx);
  return boardResponse(await dailyBoard(ctx.db, scope, day, viewer), viewer);
};

export const weekBoardRoute = async (ctx: Ctx, kind: string): Promise<Response> => {
  const boardKind = oneOf(kind, ['points', 'streak'] as const, 'The board');
  const today = utcDay(ctx.now);
  const week = new URL(ctx.request.url).searchParams.get('week') ?? mondayOf(today);
  if (!isDay(week) || mondayOf(week) !== week) fail('bad_request', 'week must be a Monday, YYYY-MM-DD.');
  publicOnly(ctx, week);
  const viewer = await boardViewer(ctx);
  return boardResponse(await weekBoard(ctx.db, boardKind, week, today, viewer), viewer);
};
