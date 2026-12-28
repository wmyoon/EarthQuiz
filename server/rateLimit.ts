// Rate limits with a D1 counter table (Workers Free has no rate-limiting binding for Pages).
//
// Counters are kept per device-key hash and per hashed IP address. The IP address itself is never
// stored or logged: the counter key is HMAC-SHA-256(IP_HASH_SECRET, day + IP), truncated, so a stored
// counter can't be turned back into an address without the secret (which lives only in the Pages
// project's secrets, never in D1), and the same address gets an unrelated key the next day. Without
// the secret, a random key made when the isolate starts is used instead: still never reversible, but
// then each isolate counts separately (looser limits) until the secret is set.
// Counters older than a day are deleted by the daily clean-up (scripts/retention.sql).
import type { Env } from './types';
import { fail } from './http';

type Per = 'minute' | 'hour' | 'day';
export type Limit = { who: 'key' | 'ip'; max: number; per: Per };

/** Limits from the plan ("Rate limits and abuse"), plus a few for routes it doesn't list. */
export const LIMITS = {
  post: [
    { who: 'key', max: 10, per: 'minute' },
    { who: 'key', max: 50, per: 'day' },
    { who: 'ip', max: 100, per: 'hour' },
  ],
  start: [
    { who: 'key', max: 10, per: 'minute' },
    { who: 'key', max: 50, per: 'day' },
    { who: 'ip', max: 100, per: 'hour' },
  ],
  join: [{ who: 'ip', max: 20, per: 'hour' }],
  // Taking an account into a copy (api/membership.ts, claim): an import, or Play here. A handful in a lifetime.
  claim: [{ who: 'key', max: 20, per: 'day' }],
  events: [
    // A round sends its start, how far it has got (at most every 10 s) and its end.
    { who: 'key', max: 240, per: 'hour' },
    { who: 'ip', max: 1000, per: 'hour' },
  ],
  // Events stored, counted one by one (SEC-1, 14 Dec 2026): a round sends its start, at most one progress per
  // answer and its end, so a very busy day is about 1,000. Without it one key could store 115,000 rows a day.
  eventRows: [{ who: 'key', max: 5000, per: 'day' }],
  // Answers added to the totals, counted one by one (api/totals.ts). A day of nothing but play is some hundreds; past
  // this, a device's answers are quietly not counted, so that no one device can swamp a total.
  answers: [{ who: 'key', max: 2000, per: 'day' }],
  leagueCreate: [{ who: 'key', max: 5, per: 'day' }],
  leagueJoin: [{ who: 'key', max: 20, per: 'day' }],
  leagueInvite: [{ who: 'ip', max: 60, per: 'hour' }],
  report: [{ who: 'key', max: 20, per: 'day' }],
  // What a tester writes (api/feedback.ts): a long day of either is a handful.
  feedback: [{ who: 'key', max: 10, per: 'day' }],
  questionReport: [{ who: 'key', max: 40, per: 'day' }],
  // A public board asked with a key isn't cached (it holds "me"), so it is counted: generous for an app
  // reopened all day, not for a script (audit P-01, 13 Dec 2026). Without a key the 30 s cache answers.
  boardKeyed: [{ who: 'ip', max: 600, per: 'hour' }],
} satisfies Record<string, Limit[]>;

export type LimitName = keyof typeof LIMITS;

/** The counter's window, as sortable text: 2026-12-08T14:05, 2026-12-08T14 or 2026-12-08. */
export const windowStart = (nowMs: number, per: Per): string => {
  const iso = new Date(nowMs).toISOString();
  return per === 'minute' ? iso.slice(0, 16) : per === 'hour' ? iso.slice(0, 13) : iso.slice(0, 10);
};

const hex = (buffer: ArrayBuffer): string => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');

let isolateSecret: string | null = null;
const secretOf = (env: Env): string => {
  if (env.IP_HASH_SECRET) return env.IP_HASH_SECRET;
  if (!isolateSecret) isolateSecret = hex(crypto.getRandomValues(new Uint8Array(32)).buffer as ArrayBuffer);
  return isolateSecret;
};

/** The IP part of a counter key: HMAC of the day and the address, 128 bits. Exported for the tests. */
export const ipCounterId = async (env: Env, ip: string, day: string): Promise<string> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${day}|${ip}`))).slice(0, 32);
};

/**
 * Counts this request (or `weight` items, e.g. events) against each limit (one D1 batch: one row write per
 * limit) and throws rate_limited when any is over. Called before any scoring or other work. A counter already
 * over its limit is left alone, so refused requests write nothing (SEC-1, 14 Dec 2026): no row comes back.
 */
export const checkLimits = async (
  env: Env & { DB: NonNullable<Env['DB']> },
  name: LimitName,
  who: { keyHash?: string; ip: string },
  nowMs: number,
  weight = 1,
): Promise<void> => {
  const limits: Limit[] = LIMITS[name];
  const ipId = limits.some((l) => l.who === 'ip') ? await ipCounterId(env, who.ip, windowStart(nowMs, 'day')) : '';
  const statements = limits.map((limit) =>
    env.DB.prepare(
      'INSERT INTO rate_counters (key, window_start, count) VALUES (?1, ?2, ?3) ' +
        'ON CONFLICT (key, window_start) DO UPDATE SET count = count + ?3 WHERE rate_counters.count <= ?4 RETURNING count',
    ).bind(`${name}:${limit.per}:${limit.who === 'key' ? `k:${who.keyHash}` : `ip:${ipId}`}`, windowStart(nowMs, limit.per), weight, limit.max),
  );
  const results = await env.DB.batch<{ count: number }>(statements);
  results.forEach((result, i) => {
    const count = result.results[0]?.count;
    if (count === undefined || count > limits[i].max) {
      fail('rate_limited', limits[i].per === 'minute' ? 'Too many requests. Please wait a minute.' : 'Too many requests. Please try again later.');
    }
  });
};
