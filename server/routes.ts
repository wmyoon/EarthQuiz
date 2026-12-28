// The beta API (src/api/contract.ts), as one handler for every /api/* request. Mounted by
// functions/api/[[path]].ts; tested end to end in Node by scripts/tests/api.test.ts.
// The routes themselves are in server/api/, one file per topic (audit A-01, 13 Dec 2026).
import { normaliseCode } from '../src/api/codes';
import { type Scope } from '../src/api/contract';
import { ApiFailure, errorResponse, fail, json } from './http';
import { type D1Database, type Env } from './types';
import { isDay } from './validate';
import { SCOPES, NOT_OPEN, type Deps, type Ctx } from './api/context';
import { join, me, claim, accept, rename, leave, countVisit } from './api/membership';
import { earlyError, events } from './api/events';
import { start, post } from './api/daily';
import { dailyBoardRoute, weekBoardRoute } from './api/boards';
import { createLeague, joinLeague, inviteRoute, leaveLeague, myLeagues, leagueRoute } from './api/leagues';
import { reportName } from './api/reports';
import { reportQuestion, sendFeedback } from './api/feedback';

export { normaliseCode };
export { sha256Hex, type Deps } from './api/context';

// ---- Routing -------------------------------------------------------------------------------------

const scopeOf = (value: string): Scope => (SCOPES as readonly string[]).includes(value) ? (value as Scope) : fail('not_found', 'Unknown scope.');
const dayOf = (value: string): string => (isDay(value) ? value : fail('bad_request', 'The day must be YYYY-MM-DD.'));

type Route = { method: string; pattern: string[]; run: (ctx: Ctx, params: string[]) => Promise<Response> };

/**
 * Reads one row (TST-1, 14 Dec 2026), so a missing binding or tables the migrations didn't make answer 503
 * here rather than to a tester. Called after each production deploy and by the clean-up's answer-key check.
 */
const health = async (ctx: Ctx): Promise<Response> => {
  await ctx.db.prepare('SELECT id FROM players LIMIT 1').first();
  return json({ ok: true, db: 'ok', dailyKeys: { from: ctx.deps.keys.from, to: ctx.deps.keys.to } });
};

// `:` marks a path parameter.
const ROUTES: Route[] = [
  { method: 'GET', pattern: ['health'], run: health },
  { method: 'POST', pattern: ['beta', 'join'], run: join },
  { method: 'GET', pattern: ['beta', 'me'], run: me },
  { method: 'POST', pattern: ['beta', 'claim'], run: claim },
  { method: 'POST', pattern: ['beta', 'accept'], run: accept },
  { method: 'PATCH', pattern: ['player'], run: rename },
  { method: 'DELETE', pattern: ['player'], run: leave },
  { method: 'POST', pattern: ['events'], run: events },
  { method: 'POST', pattern: ['count', ':'], run: (ctx, [what]) => countVisit(ctx, what) },
  { method: 'POST', pattern: ['early-error'], run: earlyError },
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
  { method: 'POST', pattern: ['feedback'], run: sendFeedback },
  { method: 'POST', pattern: ['report-question'], run: reportQuestion },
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
