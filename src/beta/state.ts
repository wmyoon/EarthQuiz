// The closed beta on this device (docs/LEADERBOARD-PLAN.md): whether the tester has joined, declined or
// not been asked, and the one-tap reset that follows Leave the beta. Nothing here talks to the server.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BETA_TERMS_VERSION } from '../api/contract';
import { BetaState, loadBeta, onBetaChange, stopSaving } from '../store/progress';

/**
 * `unasked`: show the join prompt. `outdated`: joined on an older text, ask again (nothing is sent
 * meanwhile). `pending`: joined by opening a link, but the server hasn't been reached yet.
 */
export type BetaStatus = 'unasked' | 'declined' | 'pending' | 'joined' | 'outdated';

export const betaStatus = (beta: BetaState | undefined, current = BETA_TERMS_VERSION): BetaStatus => {
  if (beta?.key && beta.playerId) return (beta.termsVersion ?? 0) < current ? 'outdated' : 'joined';
  if (beta?.joinedVia === 'deeplink') return 'pending';
  return beta?.declined ? 'declined' : 'unasked';
};

/** A joined tester on the current text: the only case in which anything is sent. */
export type ActiveBeta = BetaState & { key: string; playerId: string };

export const activeBeta = (beta: BetaState | undefined = loadBeta()): ActiveBeta | null =>
  betaStatus(beta) === 'joined' ? (beta as ActiveBeta) : null;

/** The beta state, kept current when it changes in this tab or another. */
export const useBeta = (): BetaState | undefined => {
  const [beta, setBeta] = useState(loadBeta);
  useEffect(() => {
    const refresh = (): void => setBeta(loadBeta());
    const off = onBetaChange(refresh);
    window.addEventListener('storage', refresh);
    return () => {
      off();
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return beta;
};

/** The texts' "what changed" lists, by version: shown first when a tester is asked again. */
export const TERMS_CHANGES: Record<number, string[]> = {
  1: ['The first version: rounds you finish, Daily posts, your player name, errors and your type of device.'],
};

export const changesSince = (accepted: number, current = BETA_TERMS_VERSION): string[] =>
  Object.entries(TERMS_CHANGES)
    .filter(([version]) => Number(version) > accepted && Number(version) <= current)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([, lines]) => lines);

/** Asked again about a changed text, and chose Not now: not again in this visit (sessionStorage). */
export const LATER_KEY = 'geofusion-beta-later';

/** When the data policy was last changed, shown on its page. (BETA_TERMS_VERSION goes up, and testers are asked again, only when what's recorded changes.) */
export const TERMS_DATE = '10 December 2026';

// ---- Leaving: everything on this device goes -----------------------------------------------------

/** Every key the app has ever written: geofusion-v3 and the other geofusion* keys, and the old geo-fusion-* ones. */
const isAppKey = (key: string): boolean => /^geo-?fusion/i.test(key);

/** Removes every key of the app from localStorage and sessionStorage. Returns how many were removed. */
export const wipeAppStorage = (stores: Storage[] = [localStorage, sessionStorage]): number => {
  let removed = 0;
  for (const store of stores) {
    try {
      const keys: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && isAppKey(key)) keys.push(key);
      }
      keys.forEach((key) => store.removeItem(key));
      removed += keys.length;
    } catch {
      // storage unavailable: nothing to remove
    }
  }
  return removed;
};

// WM, 8 Dec 2026: leaving doesn't let play continue. Once the server has deleted everything, the app
// stops saving, the screens close, this device's storage is wiped, and a final screen is all that's left
// (Root). Its state is in memory only, so a later visit starts like any first visit.
let left = false;
const leftListeners = new Set<() => void>();

/**
 * The one thing kept after leaving (WM, 8 Dec 2026): a note that this device left, so a shared link
 * opened later asks first instead of joining silently. Just '1': no date, no id. Removed on joining.
 */
export const LEFT_MARKER = 'geofusion-left-beta';

export const hasLeftMarker = (): boolean => {
  try {
    return localStorage.getItem(LEFT_MARKER) === '1';
  } catch {
    return false;
  }
};

export const clearLeftMarker = (): void => {
  try {
    localStorage.removeItem(LEFT_MARKER);
  } catch {
    // nothing to clear
  }
};

/** Every geofusion* key goes, then only the marker is written. */
export const wipeAfterLeaving = (): void => {
  wipeAppStorage();
  try {
    localStorage.setItem(LEFT_MARKER, '1');
  } catch {
    // storage unavailable: a later link may join silently
  }
};

/** After the server has deleted everything: stop saving and show the final screen (which wipes the device). */
export const finishLeaving = (): void => {
  stopSaving();
  left = true;
  leftListeners.forEach((listener) => listener());
};

/** True once this page has left the beta. */
export const useLeftBeta = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      leftListeners.add(listener);
      return () => leftListeners.delete(listener);
    },
    () => left,
  );
