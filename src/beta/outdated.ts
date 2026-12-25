// This copy of EarthQuiz is too old for the server, and says so (ui/OutdatedNote). Until it is updated the server
// takes nothing new from it: no Daily begun or posted, no league started or joined, no name changed, no records of
// play, nor does it show it a league's scores. (Its leagues are still listed and can be left, and so can the beta.) Before this (22 Dec 2026) such a copy said nothing
// until a post failed, and then in words about a text it had no way to show.
//
// The server says so in two ways:
// - `app_outdated`: the copy plays by older rules for the Daily's draw than the server (DAILY_DRAW).
// - `terms_outdated`, to a tester this copy takes to be up to date: what the beta records has changed since this copy
//   was made, and only a newer copy has the new text to show.
import { useSyncExternalStore } from 'react';
import type { ApiErrorCode } from '../api/contract';
import { activeBeta } from './state';

let outdated = false;
const listeners = new Set<() => void>();

/**
 * Whether a refusal means this copy is too old. `key`: the device key the call was made with. Not a tester this
 * copy has still to ask about a newer text, nor the account a device left behind (beta/membership.ts): those
 * refusals are about the account, not the copy.
 */
export const isOutdatedRefusal = (code: ApiErrorCode, key: string | null | undefined): boolean =>
  code === 'app_outdated' || (code === 'terms_outdated' && Boolean(key) && key === activeBeta()?.key);

/** Lasts until the page is loaded again, which an update does. */
export const noteOutdated = (): void => {
  if (outdated) return;
  outdated = true;
  listeners.forEach((tell) => tell());
};

const subscribe = (tell: () => void): (() => void) => {
  listeners.add(tell);
  return () => listeners.delete(tell);
};
export const isOutdated = (): boolean => outdated;
export const useOutdated = (): boolean => useSyncExternalStore(subscribe, isOutdated);

/** For the unit tests, which share one page's worth of state. */
export const forgetOutdated = (): void => {
  outdated = false;
};
