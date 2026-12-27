// JSON responses, the error shape from src/api/contract.ts, and request-body reading with a size cap.
import type { ApiError, ApiErrorCode } from '../src/api/contract';

/** Request bodies are capped at 4 KB (plan: "Rate limits and abuse"). */
export const MAX_BODY_BYTES = 4096;

const STATUS: Record<ApiErrorCode, number> = {
  bad_request: 400,
  unauthorised: 401,
  not_joined: 401,
  terms_outdated: 403,
  app_outdated: 403,
  moved: 409,
  wrong_day: 409,
  stale_data: 409,
  already_posted: 409,
  name_rejected: 422,
  name_needed: 409,
  rate_limited: 429,
  not_found: 404,
  league_full: 409,
  too_many_leagues: 409,
  server_error: 500,
};

/** Thrown by handlers; turned into `{ error, message }` with the code's status. */
export class ApiFailure extends Error {
  constructor(
    readonly code: ApiErrorCode,
    message: string,
    readonly status = STATUS[code],
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const fail = (code: ApiErrorCode, message: string, extra?: Record<string, unknown>): never => {
  throw new ApiFailure(code, message, STATUS[code], extra);
};

const NO_STORE = 'private, no-store';

export const json = (body: unknown, status = 200, cacheControl = NO_STORE): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });

export const errorResponse = (failure: ApiFailure): Response =>
  json({ ...failure.extra, error: failure.code, message: failure.message } satisfies ApiError, failure.status);

/** The body as parsed JSON: at most MAX_BODY_BYTES, and an object (every request type is one). */
export const readJson = async (request: Request): Promise<Record<string, unknown>> => {
  const declared = Number(request.headers.get('Content-Length') ?? '0');
  if (declared > MAX_BODY_BYTES) fail('bad_request', 'The request is too large.');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > MAX_BODY_BYTES) fail('bad_request', 'The request is too large.');
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('bad_request', 'The request is not valid JSON.');
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('bad_request', 'The request must be a JSON object.');
  return value as Record<string, unknown>;
};
