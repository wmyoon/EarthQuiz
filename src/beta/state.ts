// The beta on this device: whether the tester has joined or
// not been asked, and the one-tap reset that follows Leave the beta. Nothing here talks to the server.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { BETA_TERMS_VERSION } from '../api/contract';
import { BetaState, loadBeta, onBetaChange, stopSaving } from '../store/progress';

/**
 * `unasked`: show the join prompt. `outdated`: joined on an older text, ask again (nothing is sent
 * meanwhile).
 */
export type BetaStatus = 'unasked' | 'joined' | 'outdated';

export const betaStatus = (beta: BetaState | undefined, current = BETA_TERMS_VERSION): BetaStatus => {
  if (beta?.key && beta.playerId) return (beta.termsVersion ?? 0) < current ? 'outdated' : 'joined';
  return 'unasked';
};

/**
 * A joined tester on the current text, in the copy of EarthQuiz that holds their account: the only case in which
 * anything is sent. Not a copy the account has moved away from (beta/moved.ts), which shows where to play and no more.
 */
export type ActiveBeta = BetaState & { key: string; playerId: string };

export const activeBeta = (beta: BetaState | undefined = loadBeta()): ActiveBeta | null =>
  betaStatus(beta) === 'joined' && !beta?.moved ? (beta as ActiveBeta) : null;

/** The beta state, kept current when it changes in this tab or another. */
export const useBeta = (): BetaState | undefined => {
  const [beta, setBeta] = useState(loadBeta);
  useEffect(() => {
    const refresh = (): void => setBeta(loadBeta());
    const off = onBetaChange(refresh);
    window.addEventListener('storage', refresh);
    refresh(); // it may have changed between the first render and now (the server refusing the key, say)
    return () => {
      off();
      window.removeEventListener('storage', refresh);
    };
  }, []);
  return beta;
};

/**
 * The texts' "what changed" lists, by version: shown first when a tester is asked again. Version 2 also named an AI
 * reading how testers play, until 17 Dec 2026: it was never built. If one ever is, the data policy says so first, in a
 * new version.
 */
export const TERMS_CHANGES: Record<number, string[]> = {
  1: ['The first version: rounds you finish, Daily posts, your player name, errors and your type of device.'],
  2: [
    'The app now also records rounds you start but don’t finish, and how far you got.',
    'It records when you open a help page or the data policy.',
  ],
  // With the leagues' new tables, and more of how EarthQuiz is used and how well it runs (WM, 23 Dec 2026).
  3: [
    'When you finish a Daily, your score goes to your leagues by itself. They see your score for each answer.',
    'EarthQuiz now records each visit: when you open it, for how long, and which screens you use.',
    'A game’s score sheet also says how the game was set up, any hints or skips, and where you stopped if you left.',
    'Each answer adds to a total for that place, such as how many players found France on the map. The total isn’t kept under your ID number.',
    'It also records how fast EarthQuiz loads, your settings, your language, and more about anything that goes wrong.',
    'You can send feedback, and report a mistake in a question.',
  ],
};

export const changesSince = (accepted: number, current = BETA_TERMS_VERSION): string[] =>
  Object.entries(TERMS_CHANGES)
    .filter(([version]) => Number(version) > accepted && Number(version) <= current)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([, lines]) => lines);

/** Until 26 Dec 2026, asked again about a changed text, a tester could choose Not now for the visit (sessionStorage). Nothing sets it now. */
export const LATER_KEY = 'geofusion-beta-later';

/** When the data policy was last changed, shown on its page. (BETA_TERMS_VERSION goes up, and testers are asked again, only when what's recorded changes.) */
export const TERMS_DATE = '26 December 2026';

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
