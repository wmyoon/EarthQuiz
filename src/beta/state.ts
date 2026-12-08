// The closed beta on this device (docs/LEADERBOARD-PLAN.md): whether the tester has joined, declined or
// not been asked, and the one-tap reset that follows Leave the beta. Nothing here talks to the server.
import { useEffect, useState } from 'react';
import { BETA_TERMS_VERSION } from '../api/contract';
import { BetaState, loadBeta, onBetaChange } from '../store/progress';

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

/** The text's version and date, shown on the detail page. */
export const TERMS_DATE = '8 December 2026';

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

/** Set (after the wipe) for the next load only: the welcome says that leaving worked. */
export const LEFT_FLAG = 'geofusion-left-beta';

/** After the server has deleted everything: wipe this device and start again from a fresh first launch. */
export const resetDeviceAfterLeaving = (): void => {
  wipeAppStorage();
  try {
    sessionStorage.setItem(LEFT_FLAG, '1');
  } catch {
    // the note just won't show
  }
  window.location.replace(`${window.location.pathname}${window.location.search}#/`);
  window.location.reload();
};

/** The flag, read (and removed) once per page load: true on the load right after leaving. */
let leftMemo: boolean | null = null;
export const leftBetaOnThisLoad = (): boolean => (leftMemo ??= takeLeftFlag());

const takeLeftFlag = (): boolean => {
  try {
    const left = sessionStorage.getItem(LEFT_FLAG) === '1';
    sessionStorage.removeItem(LEFT_FLAG);
    return left;
  } catch {
    return false;
  }
};
