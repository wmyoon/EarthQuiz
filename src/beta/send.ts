// A league member's Daily goes to their leagues by itself (WM, 22 Dec 2026; agreed to on joining or starting a league,
// or in version 3 of the beta text). It is sent as the last answer is given, and if that fails, the next time EarthQuiz
// is opened, shown again or back online. Someone who joins a league after playing has that day's sent then.
//
// Someone in no league sends nothing: which leagues a player is in is asked first, every time. What was last heard is
// kept on the device only so that a result can say "not sent yet" with no connection, and never to someone it isn't true of.
import { useSyncExternalStore } from 'react';
import { isPublicDay, type LeagueSummary } from '../api/contract';
import { api, errorMessage, isApiError } from '../api/client';
import { type DailyRecord, loadBeta, loadDaily, loadStore, markDailyUnsent, onBetaChange, saveBeta } from '../store/progress';
import { canPost, dayClosed, postableDay, postDaily } from './daily';
import { activeBeta } from './state';

/** `none`: nothing to say about this Daily. `late`: its day closed before it could be sent. `failed`: the server's own words. */
export type SendStatus = { state: 'none' | 'sending' | 'sent' | 'waiting' | 'late' } | { state: 'failed'; message: string };

const keyOf = (record: Pick<DailyRecord, 'scope' | 'day'>): string => `${record.scope}:${record.day}`;

/** What happened to each Daily sent, or not, since the page was opened. */
const outcomes = new Map<string, SendStatus>();
/** Dailies the server has refused for good: not tried again until the page is next opened. */
const refused = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;
const changed = (): void => {
  version += 1;
  listeners.forEach((tell) => tell());
};
const say = (record: DailyRecord, status: SendStatus): void => {
  outcomes.set(keyOf(record), status);
  changed();
};

/** The request for the player's leagues that is under way, if one is. */
let asking: { key: string; request: Promise<{ leagues: LeagueSummary[] }> } | null = null;

/** The player's leagues, from the server. Whether there are any is remembered (see above). */
export const loadMyLeagues = async (): Promise<{ leagues: LeagueSummary[] }> => {
  const asked = activeBeta();
  if (!asked) return { leagues: [] };
  // Asked twice at once, as a result's row and the sending both do: one request, for both.
  if (asking?.key !== asked.key) {
    const request = api.myLeagues(asked.key);
    const own = { key: asked.key, request };
    asking = own;
    const over = (): void => {
      if (asking === own) asking = null;
    };
    request.then(over, over);
  }
  const answer = await asking!.request;
  const beta = loadBeta();
  const inLeague = answer.leagues.length > 0;
  if (beta?.key === asked.key && Boolean(beta.inLeague) !== inLeague) saveBeta({ ...beta, inLeague: inLeague || undefined });
  return answer;
};

/** A league just started or joined, by the server's answer. */
export const noteInLeague = (): void => {
  const beta = activeBeta();
  if (beta && !beta.inLeague) saveBeta({ ...beta, inLeague: true });
};

const isLate = (record: DailyRecord): boolean =>
  !postableDay(record.day) &&
  // It was waiting to go when its day closed; or it was begun in time and finished after. (Not a past Daily picked on
  // Results' calendar, played long after its day, nor one from before the player was in a league.)
  (Boolean(record.unsent) || (Boolean(record.startId) && Date.parse(record.completedAt) >= dayClosed(record.day)));

/** What the result says about a Daily and the player's leagues. The record as it is saved, not as the page first read it. */
export const sendStatus = (record: Pick<DailyRecord, 'scope' | 'day'>): SendStatus => {
  const saved = loadDaily(record.scope, record.day);
  if (!saved || !activeBeta()) return { state: 'none' };
  if (saved.post) return { state: 'sent' };
  if (isLate(saved)) return { state: 'late' };
  return outcomes.get(keyOf(saved)) ?? { state: 'none' };
};

const sendOne = async (record: DailyRecord): Promise<void> => {
  say(record, { state: 'sending' });
  try {
    await postDaily(record);
    say(record, { state: 'sent' });
  } catch (error) {
    if (isApiError(error) && error.code === 'offline') return wait(record);
    if (isApiError(error) && error.code === 'wrong_day') {
      markDailyUnsent(record.scope, record.day);
      refused.add(keyOf(record));
      return say(record, { state: 'late' });
    }
    // The server is busy or broken: worth another try. Anything else is about this Daily, and won't change.
    if (!isApiError(error) || (error.code !== 'server_error' && error.code !== 'rate_limited')) refused.add(keyOf(record));
    say(record, { state: 'failed', message: errorMessage(error) });
  }
};

const wait = (record: DailyRecord): void => {
  markDailyUnsent(record.scope, record.day);
  say(record, { state: 'waiting' });
};

/** Finished, still open on the server, and not sent. Never one that would go on a public board: that takes a press. */
const unsent = (): DailyRecord[] =>
  Object.values(loadStore().dailies ?? {}).filter((record) => !record.post && canPost(record) && !isPublicDay(record.day) && !refused.has(keyOf(record)));

let sending: Promise<void> | null = null;

/** Sends what is waiting, if the player is in a league. Never throws; the result page says how it went. */
export const sendDailies = (): Promise<void> => {
  if (sending) return sending;
  if (!activeBeta() || !unsent().length) return Promise.resolve();
  const member = Boolean(loadBeta()?.inLeague);
  if (member) unsent().forEach((record) => say(record, { state: 'sending' }));
  sending = (async () => {
    try {
      const { leagues } = await loadMyLeagues();
      if (!leagues.length) unsent().forEach((record) => say(record, { state: 'none' }));
      else for (const record of unsent()) await sendOne(record);
    } catch (error) {
      if (!member) return;
      const offline = isApiError(error) && error.code === 'offline';
      unsent().forEach((record) => (offline ? wait(record) : say(record, { state: 'failed', message: errorMessage(error) })));
    }
  })().finally(() => {
    sending = null;
  });
  return sending;
};

/** Try again, pressed on the result: whatever the server said last time. */
export const sendAgain = (): Promise<void> => {
  refused.clear();
  return sendDailies();
};

const subscribe = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
/** Draws the component again whenever a Daily's sending has moved on. */
export const useSendStatus = (record: Pick<DailyRecord, 'scope' | 'day'>): SendStatus => {
  useSyncExternalStore(subscribe, () => version);
  return sendStatus(record);
};

let installed = false;
/** Once per page: sends what is waiting now, whenever the page is shown again or back online, and on agreeing to the text. */
export const installSending = (): void => {
  if (installed) return;
  installed = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') void sendDailies();
  });
  window.addEventListener('online', () => void sendDailies());
  let agreed = activeBeta()?.key;
  onBetaChange(() => {
    const now = activeBeta()?.key;
    // Just agreed, here: a tester from before may be in a league, and their next Daily may have no connection.
    if (now && now !== agreed) void loadMyLeagues().catch(() => {});
    agreed = now;
    void sendDailies();
  });
  void sendDailies();
};

/** For the unit tests, which share one page's worth of state. */
export const forgetSending = (): void => {
  outcomes.clear();
  refused.clear();
  asking = null;
};
