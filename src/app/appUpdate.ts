// A new version of EarthQuiz: noticing that it has been stored on the device, and switching to it when the player
// presses Update on Games or Home (screens/UpdateNotice.tsx; WM, 16 Dec 2026). The worker itself: serviceWorker.ts.
//
// - Looking: a tab left open never looks by itself, so it does when the player comes back to it or opens Games or Home.
// - Ready: only once every file of the new version is stored, so switching needs no connection.
// - Switching: the waiting worker takes over every EarthQuiz tab at once and deletes the old version's files. So it
//   never starts while a round is under way in another tab, and the other tabs then reload at their next safe screen.
// - Ignored: a version already stored when the player left, or when the page was refreshed, is switched to without a
//   tap as they come back (WM, 16 Dec 2026), on the same screen. Not during a round, and not if they pressed Later.
// - What's new: public/whats-new.json, one line. Shown only if it differs from this version's own line.
// - Needed: the server has refused this copy as too old (beta/outdated.ts). Update, on the note that says so
//   (ui/OutdatedNote.tsx), fetches the new version first if it isn't stored yet (`updateNeeded`).
import { useSyncExternalStore } from 'react';
import { noteProblem } from '../beta/noticed';
import { isOffline } from '../ui/Recovery';
import { parseHash } from './router';

/** 'none': nothing to show. 'busy': another tab has a round under way. 'stuck': the new version didn't take over. */
export type UpdateState = 'none' | 'ready' | 'updating' | 'busy' | 'stuck';

const LOOK_EVERY_MS = 60_000;
/** Coming back sooner than this isn't coming back: a glance at another app shouldn't reload the page. */
const AWAY_MS = 60_000;
/** "Later" puts the notice away until the player comes back to EarthQuiz at least this long after. */
const LATER_MS = 60 * 60_000;
const TAKE_OVER_MS = 8_000;
/** The longest wait for a version that had still to be fetched when Update was pressed (`updateNeeded`). */
const FETCH_MS = 90_000;
/** A switch takes a fraction of this. If the new version is still waiting by then, Chrome is asked again (`nudge`). */
const NUDGE_MS = 1_000;
const ROUND_LOCK = 'earthquiz-round';
const LATER_KEY = 'geofusion-update-later';
const NEWS = '/whats-new.json';

let registration: ServiceWorkerRegistration | null = null;
let state: UpdateState = 'none';
let news = '';
/** When Later was pressed in this tab; kept over a refresh. */
let putAwayAt: number | null = null;
/** When the player left, if the new version was on offer by then. */
let leftAt: number | null = null;
let lookedAt = 0;
/** Another version is in charge of this tab, whose own files are gone: it reloads at the next safe screen. */
let outdated = false;
let asked = false;
let stuckTimer = 0;
let nudgeTimer = 0;
/** Update was pressed before the new version was stored: it takes over as soon as it is. */
let fetching = false;
const listeners = new Set<() => void>();

const set = (next: UpdateState): void => {
  if (next === 'stuck' && state !== 'stuck') noteProblem('update-stuck');
  state = next;
  listeners.forEach((tell) => tell());
};

/** A screen with nothing to lose in a reload: no round, no result just earned, no window open, nothing being typed. */
const isSafe = (): boolean => {
  const fields = [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')];
  return (
    !document.documentElement.dataset.inRound &&
    ['home', 'front', 'learn', 'passport', 'results'].includes(parseHash(window.location.hash).name) &&
    !document.querySelector('dialog[open]') &&
    !fields.some((field) => field === document.activeElement || (!['checkbox', 'radio'].includes(field.type) && field.value))
  );
};

const reloadIfSafe = (): void => {
  if (outdated && (asked || isSafe())) window.location.reload();
};

const lineFrom = async (url: string): Promise<string> => {
  const { line } = (await (await fetch(url, { cache: 'no-store' })).json()) as { line?: unknown };
  return typeof line === 'string' ? line : '';
};

/** The new version's line. The address with ?latest isn't in the offline copy, so it comes from the server. */
const loadNews = async (): Promise<void> => {
  try {
    const [own, latest] = await Promise.all([lineFrom(NEWS), lineFrom(`${NEWS}?latest`)]);
    news = latest === own ? '' : latest;
    set(state);
  } catch {
    // No connection: the notice does without.
  }
};

const ready = (): void => {
  if (fetching) {
    // Asked for already (`updateNeeded`), and now stored.
    fetching = false;
    window.clearTimeout(stuckTimer);
    takeOver();
    return;
  }
  if (state !== 'none') return;
  set('ready');
  void loadNews();
};

/** Asks the server whether there is a new version, at most once a minute and never during a round. */
export const lookForUpdate = (): void => {
  if (!registration || state !== 'none' || isOffline() || document.documentElement.dataset.inRound) return;
  if (Date.now() - lookedAt < LOOK_EVERY_MS) return;
  lookedAt = Date.now();
  registration.update().catch(() => undefined); // no connection after all: next time
};

const follow = (worker: ServiceWorker | null): void => {
  // The first copy ever stored is this same version.
  if (!worker || !registration?.active || worker === registration.active) return;
  const check = (): void => {
    // On a first visit the worker isn't in charge of the page, so the new one doesn't wait: it's active at once.
    if (worker.state === 'installed' || worker.state === 'activated') ready();
  };
  worker.addEventListener('statechange', check);
  check();
};

/** Called once the worker is registered. */
export const watchForUpdates = (found: ServiceWorkerRegistration): void => {
  registration = found;
  lookedAt = Date.now(); // registering has just looked
  try {
    putAwayAt = Number(sessionStorage.getItem(LATER_KEY)) || null;
  } catch {
    // storage off: Later lasts until the next refresh
  }
  const stored = Boolean(found.waiting);
  follow(found.waiting);
  follow(found.installing);
  found.addEventListener('updatefound', () => follow(found.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    outdated = true;
    window.clearTimeout(stuckTimer);
    window.clearInterval(nudgeTimer);
    reloadIfSafe();
  });
  // Not at once: the screen being left puts its round away first.
  window.addEventListener('hashchange', () => window.setTimeout(reloadIfSafe));
  const back = (): void => {
    if (document.visibilityState !== 'visible') {
      leftAt ??= state !== 'none' && putAwayAt === null ? Date.now() : null;
      return;
    }
    const away = leftAt === null ? 0 : Date.now() - leftAt;
    leftAt = null;
    if (putAwayAt !== null && Date.now() - putAwayAt >= LATER_MS) putAway(null);
    if (away >= AWAY_MS) void switchUnasked();
    lookForUpdate();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
  if (putAwayAt !== null) back(); // Later may have run out by now
  else if (stored) void switchUnasked();
};

/** Marks a round as under way for the other tabs, until the returned function is called or the tab goes. */
export const holdRound = (): (() => void) => {
  let release = (): void => undefined;
  const over = new Promise<void>((resolve) => (release = resolve));
  // Older browsers have no locks: there, the other tab recovers by reloading (ui/Recovery.tsx).
  navigator.locks?.request(ROUND_LOCK, { mode: 'shared' }, () => over).catch(() => undefined);
  return release;
};

const roundElsewhere = async (): Promise<boolean> => {
  try {
    const { held } = await navigator.locks.query();
    return Boolean(held?.some((lock) => lock.name === ROUND_LOCK));
  } catch {
    return false;
  }
};

/**
 * Chrome (159 at least) can lose a switch it has begun. It asks the old worker to stop, and if the page asks that
 * worker for a file while it is stopping (Home still loading its globe, say), the worker starts again and forgets it
 * was to stop. The new version then waits until the old worker has had nothing to do for 30 s, or for 5 minutes
 * while DevTools is open. Chrome asks again whenever a page of the app opens, so one of the app's files is opened in
 * a hidden frame. In other browsers it is just a frame that loads and goes.
 */
const nudge = (): void => {
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = NEWS; // in the stored copy, so it opens with no connection, and it loads nothing else
  frame.addEventListener('load', () => frame.remove());
  document.body.append(frame);
};

const takeOver = (): void => {
  set('updating');
  const waiting = registration?.waiting;
  if (!waiting) {
    window.location.reload(); // already in charge (a first visit, or another tab pressed Update)
    return;
  }
  stuckTimer = window.setTimeout(() => {
    window.clearInterval(nudgeTimer);
    // Nobody asked for this one, so there's nothing to explain: the notice stays.
    set(asked ? 'stuck' : 'ready');
    asked = false;
  }, TAKE_OVER_MS);
  nudgeTimer = window.setInterval(() => {
    if (waiting.state === 'installed') nudge(); // not taking over yet
  }, NUDGE_MS);
  waiting.postMessage({ type: 'SKIP_WAITING' }); // answered by `controllerchange`, which reloads
};

/** Update was pressed. */
export const updateNow = async (): Promise<void> => {
  if (state === 'updating') return;
  if (await roundElsewhere()) {
    set('busy');
    return;
  }
  asked = true;
  takeOver();
};

/**
 * Update, pressed on the note that says this copy is too old for the server. Unlike UpdateNotice, the note can
 * come before the new version is stored, or even looked for (a tab left open): it is fetched first, then takes over
 * as any other does.
 */
export const updateNeeded = async (): Promise<void> => {
  if (state === 'updating') return;
  if (await roundElsewhere()) {
    set('busy');
    return;
  }
  asked = true;
  const found = registration;
  if (!found || found.waiting) {
    // Stored and waiting; or no stored copy at all (a preview, private browsing), where the page comes from the server.
    takeOver();
    return;
  }
  set('updating');
  fetching = true;
  const gaveUp = (): void => {
    if (!fetching) return;
    fetching = false;
    asked = false;
    window.clearTimeout(stuckTimer);
    set('stuck');
  };
  stuckTimer = window.setTimeout(gaveUp, FETCH_MS);
  found.update().then(() => {
    // Nothing newer to fetch: the newest is in charge already and this page predates it, so loading it again is enough.
    if (fetching && !found.installing && !found.waiting) window.location.reload();
  }, gaveUp);
};

const switchUnasked = async (): Promise<void> => {
  if (state === 'none' || state === 'updating' || !isSafe() || (await roundElsewhere())) return;
  if (isSafe()) takeOver(); // they may have started a game meanwhile
};

const putAway = (at: number | null): void => {
  putAwayAt = at;
  try {
    if (at === null) sessionStorage.removeItem(LATER_KEY);
    else sessionStorage.setItem(LATER_KEY, String(at));
  } catch {
    // storage off
  }
  set(state);
};

export const updateLater = (): void => {
  if (state !== 'updating') state = 'ready';
  putAway(Date.now());
};

const subscribe = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
const shown = (): UpdateState => (putAwayAt === null ? state : 'none');
export const useUpdateState = (): UpdateState => useSyncExternalStore(subscribe, shown);
/** The same, whether or not Later was pressed on the notice: for the note that this copy is too old. */
export const useUpdateProgress = (): UpdateState => useSyncExternalStore(subscribe, () => state);
/** What's new, in one line; '' if there's nothing to say. */
export const useWhatsNew = (): string => useSyncExternalStore(subscribe, () => news);
