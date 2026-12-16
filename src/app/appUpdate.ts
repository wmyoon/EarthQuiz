// A new version of EarthQuiz: noticing that it has been stored on the device, and switching to it when the player
// presses Update on Play (screens/UpdateNotice.tsx; WM, 16 Dec 2026). The worker itself: serviceWorker.ts.
//
// - Looking: a tab left open never looks by itself, so it does when the player comes back to it or opens Play.
// - Ready: only once every file of the new version is stored, so switching needs no connection.
// - Switching: the waiting worker takes over every EarthQuiz tab at once and deletes the old version's files. So it
//   never starts while a round is under way in another tab, and the other tabs then reload at their next safe screen.
import { useSyncExternalStore } from 'react';
import { isOffline } from '../ui/Recovery';
import { parseHash } from './router';

/** 'none': nothing to show. 'busy': another tab has a round under way. 'stuck': the new version didn't take over. */
export type UpdateState = 'none' | 'ready' | 'updating' | 'busy' | 'stuck';

const LOOK_EVERY_MS = 60_000;
/** "Later" puts the notice away until the player comes back to EarthQuiz at least this long after. */
const LATER_MS = 60 * 60_000;
const TAKE_OVER_MS = 8_000;
const ROUND_LOCK = 'earthquiz-round';

let registration: ServiceWorkerRegistration | null = null;
let state: UpdateState = 'none';
let putAwayAt: number | null = null;
let lookedAt = 0;
/** Another version is in charge of this tab, whose own files are gone: it reloads at the next safe screen. */
let outdated = false;
const listeners = new Set<() => void>();

const set = (next: UpdateState): void => {
  state = next;
  listeners.forEach((tell) => tell());
};

/** Screens with nothing to lose in a reload: no round, no result just earned, nothing being typed. */
export const isSafeToReload = (hash: string, inRound: boolean, typing: boolean): boolean =>
  !inRound && !typing && ['home', 'learn', 'passport', 'results'].includes(parseHash(hash).name);

const reloadIfSafe = (): void => {
  const field = document.activeElement;
  const typing = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
  if (outdated && isSafeToReload(window.location.hash, Boolean(document.documentElement.dataset.inRound), typing)) window.location.reload();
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
    if (state === 'none' && (worker.state === 'installed' || worker.state === 'activated')) set('ready');
  };
  worker.addEventListener('statechange', check);
  check();
};

/** Called once the worker is registered. */
export const watchForUpdates = (found: ServiceWorkerRegistration): void => {
  registration = found;
  lookedAt = Date.now(); // registering has just looked
  follow(found.waiting);
  follow(found.installing);
  found.addEventListener('updatefound', () => follow(found.installing));
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    outdated = true;
    reloadIfSafe();
  });
  // Not at once: the screen being left puts its round away first.
  window.addEventListener('hashchange', () => window.setTimeout(reloadIfSafe));
  const back = (): void => {
    if (document.visibilityState !== 'visible') return;
    if (putAwayAt !== null && Date.now() - putAwayAt >= LATER_MS) {
      putAwayAt = null;
      set(state);
    }
    lookForUpdate();
  };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', back);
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

export const updateNow = async (): Promise<void> => {
  if (state === 'updating') return;
  set('updating');
  if (await roundElsewhere()) {
    set('busy');
    return;
  }
  const waiting = registration?.waiting;
  if (!waiting) {
    window.location.reload(); // already in charge (a first visit, or another tab pressed Update)
    return;
  }
  window.setTimeout(() => set('stuck'), TAKE_OVER_MS);
  waiting.postMessage({ type: 'SKIP_WAITING' }); // answered by `controllerchange`, which reloads
};

export const updateLater = (): void => {
  putAwayAt = Date.now();
  set(state === 'updating' ? state : 'ready');
};

const subscribe = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
const shown = (): UpdateState => (putAwayAt === null ? state : 'none');
export const useUpdateState = (): UpdateState => useSyncExternalStore(subscribe, shown);
