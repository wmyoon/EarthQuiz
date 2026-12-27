// Typed calls to EarthQuiz's own beta API (same origin, /api/*; the contract is in ./contract.ts).
// Every call but join, me, claim, count, earlyError and leagueInvitation is made only for a tester who has joined the beta;
// the screens check that first.
// Failures become an ApiError: the server's own code and plain-English message, or `offline` when the
// request never got an answer.
import type {
  ApiError as ApiErrorBody,
  ApiErrorCode,
  Board,
  ClaimRequest,
  ClaimResponse,
  DailyPostRequest,
  DailyPostResponse,
  EarlyErrorRequest,
  EventsRequest,
  FeedbackRequest,
  JoinRequest,
  JoinResponse,
  League,
  LeagueInvitation,
  LeagueSummary,
  LeaveResponse,
  Me,
  MeResponse,
  NameKind,
  QuestionReportRequest,
  Scope,
  StartResponse,
  VisitCount,
} from './contract';
import { APP_OUTDATED_MESSAGE, DAILY_DRAW, DRAW_HEADER, MOVE_HEADER } from './contract';
import { movedFrom, moveHeld, noteMoved } from '../beta/moved';
import { noteProblem } from '../beta/noticed';
import { isOutdatedRefusal, noteOutdated } from '../beta/outdated';

export const OFFLINE_MESSAGE = 'Couldn’t reach EarthQuiz. Check your connection and try again.';
/** The site's own sign-in has run out (staging and previews only: Cloudflare Access). */
export const SIGNED_OUT_MESSAGE = 'Couldn’t reach EarthQuiz. Reload the page and try again.';
const FALLBACK_MESSAGE = 'Something went wrong on EarthQuiz’s side. Try again later.';

/** A failed API call. `code` is the server's, or `offline` when there was no answer at all. */
export class ApiError extends Error {
  readonly code: ApiErrorCode | 'offline';
  readonly status: number;
  /** The whole error answer, for codes that carry more (409 already_posted carries `result`). */
  readonly body: unknown;
  constructor(code: ApiErrorCode | 'offline', status: number, message: string, body: unknown = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.body = body;
  }
}

export const isApiError = (error: unknown): error is ApiError => error instanceof ApiError;

/** The message to show for any failure: the server's own words, or a plain fallback. */
export const errorMessage = (error: unknown): string => (isApiError(error) ? error.message : FALLBACK_MESSAGE);

// ---- The device key ----------------------------------------------------------------------------

/** Bytes as base64url, no padding (RFC 4648 §5). */
export const base64url = (bytes: Uint8Array): string => {
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** A new device key: 32 random bytes (256 bits) as base64url, 43 characters. */
export const makeDeviceKey = (): string => {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
};

// ---- Requests ----------------------------------------------------------------------------------

type Options = { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; key?: string | null; body?: unknown; keepalive?: boolean };

const KNOWN_CODES = new Set<string>([
  'bad_request', 'unauthorised', 'not_joined', 'terms_outdated', 'app_outdated', 'moved', 'wrong_day', 'stale_data', 'already_posted',
  'name_rejected', 'name_needed', 'rate_limited', 'not_found', 'league_full', 'too_many_leagues', 'server_error',
]);

/** The answers that mean something is wrong. The rest are ordinary (a name refused, a league that is full). */
const FAULTS = new Set<string>(['bad_request', 'rate_limited', 'wrong_day', 'stale_data', 'server_error']);

const request = async <T>(path: string, { method = 'GET', key, body, keepalive }: Options = {}): Promise<T> => {
  // The rules of the Daily's draw this copy plays by: the same number from every copy of a version, so it says
  // nothing about who is asking. The server may answer a copy that is behind with `app_outdated`.
  const headers: Record<string, string> = { Accept: 'application/json', [DRAW_HEADER]: String(DAILY_DRAW) };
  if (key) headers.Authorization = `Device ${key}`;
  // One copy plays (beta/moved.ts): the count of its account's moves that this copy holds, with its own key only.
  const held = moveHeld(key);
  if (held) headers[MOVE_HEADER] = String(held);
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      keepalive, // still sent if the tab is leaving
      cache: 'no-store',
      redirect: 'manual', // the API never redirects; Cloudflare Access does, to its sign-in page
    });
  } catch {
    throw new ApiError('offline', 0, OFFLINE_MESSAGE);
  }
  if (response.type === 'opaqueredirect') throw new ApiError('offline', 0, SIGNED_OUT_MESSAGE);
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // An empty or non-JSON answer (e.g. an HTML error page from the platform).
  }
  if (!response.ok) {
    const error = data as Partial<ApiErrorBody> | null;
    const code = error && typeof error.error === 'string' && KNOWN_CODES.has(error.error) ? (error.error as ApiErrorCode) : 'server_error';
    const message = error && typeof error.message === 'string' && error.message ? error.message : FALLBACK_MESSAGE;
    // This copy is too old for the server: one sentence says so wherever the failure shows, and ui/OutdatedNote
    // offers Update. (The server's own words for a changed text ask for a step this copy can't offer.)
    if (isOutdatedRefusal(code, key)) {
      noteOutdated();
      throw new ApiError(code, response.status, APP_OUTDATED_MESSAGE, data);
    }
    // The account is now played in another copy: this one says where (screens/Moved.tsx), from the next draw.
    if (code === 'moved') noteMoved(key, movedFrom((data as { moved?: unknown } | null)?.moved) ?? { at: '', home: false });
    if (FAULTS.has(code)) noteProblem(`api-${path.split('/')[2]}-${code}`);
    throw new ApiError(code, response.status, message, data);
  }
  return data as T;
};

const scopeDay = (scope: Scope, day: string): string => `${encodeURIComponent(scope)}/${encodeURIComponent(day)}`;

export const api = {
  join: (key: string, body: JoinRequest) => request<JoinResponse>('/api/beta/join', { method: 'POST', key, body }),
  me: (key: string) => request<MeResponse>('/api/beta/me', { key }),
  /** This copy takes the account `key` (one copy plays). `home`: this copy is an app on a Home Screen. */
  claim: (key: string, home: boolean) => request<ClaimResponse>('/api/beta/claim', { method: 'POST', key, body: { home } satisfies ClaimRequest }),
  accept: (key: string, termsVersion: number) => request<Me>('/api/beta/accept', { method: 'POST', key, body: { termsVersion } }),
  rename: (key: string, name: string, nameKind: NameKind) => request<Me>('/api/player', { method: 'PATCH', key, body: { name, nameKind } }),
  leave: (key: string) => request<LeaveResponse>('/api/player', { method: 'DELETE', key }),
  events: (key: string, body: EventsRequest, keepalive = false) => request<{ stored: number }>('/api/events', { method: 'POST', key, body, keepalive }),
  /** Something done by someone not in the beta: one more in the day's total. No key, nothing about them. */
  count: (what: VisitCount) => request<{ counted: boolean }>(`/api/count/${what}`, { method: 'POST', keepalive: true }),
  /** An error met by someone not in the beta: one more in its message's total for the day. No key, nothing about them. */
  earlyError: (message: string) => request<{ counted: boolean }>('/api/early-error', { method: 'POST', body: { message } satisfies EarlyErrorRequest, keepalive: true }),
  dailyStart: (key: string, scope: Scope, day: string) => request<StartResponse>(`/api/daily/${scopeDay(scope, day)}/start`, { method: 'POST', key }),
  dailyPost: (key: string, scope: Scope, day: string, body: DailyPostRequest) =>
    request<DailyPostResponse>(`/api/daily/${scopeDay(scope, day)}`, { method: 'POST', key, body }),
  dailyBoard: (scope: Scope, day: string, key?: string | null) => request<Board>(`/api/board/daily/${scopeDay(scope, day)}`, { key }),
  weekBoard: (week: string, key?: string | null) => request<Board>(`/api/board/week/points?week=${encodeURIComponent(week)}`, { key }),
  createLeague: (key: string, name: string) => request<League>('/api/league', { method: 'POST', key, body: { name } }),
  joinLeague: (key: string, code: string) => request<League>('/api/league/join', { method: 'POST', key, body: { code } }),
  leaveLeague: (key: string, code: string) => request<{ left: true }>(`/api/league/${encodeURIComponent(code)}/me`, { method: 'DELETE', key }),
  myLeagues: (key: string) => request<{ leagues: LeagueSummary[] }>('/api/leagues/me', { key }),
  league: (key: string, code: string) => request<League>(`/api/league/${encodeURIComponent(code)}`, { key }),
  /** What an invite link is to. No key (nothing about whoever opened it) before they've joined. */
  leagueInvitation: (key: string | null, code: string) => request<LeagueInvitation>(`/api/league/${encodeURIComponent(code)}/invite`, { key }),
  reportName: (key: string, playerId: string) => request<{ reported: true }>('/api/report-name', { method: 'POST', key, body: { playerId } }),
  feedback: (key: string, body: FeedbackRequest) => request<{ sent: true }>('/api/feedback', { method: 'POST', key, body }),
  reportQuestion: (key: string, body: QuestionReportRequest) => request<{ sent: true }>('/api/report-question', { method: 'POST', key, body }),
};
