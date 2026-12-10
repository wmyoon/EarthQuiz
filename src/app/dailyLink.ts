// Where a Daily's address leads when it carries no /play or /resume (WM, 10 Dec 2026): the full-screen
// Daily intro is gone. A finished Daily shows its summary; a Daily this tab was playing (a refresh) goes
// straight back into its question; anything else opens Home with a small dialog over it.
import { loadDaily, loadDailyProgress } from '../store/progress';
import type { GeoScope } from '../types';
import type { Route } from './router';

const PLAYING_KEY = 'geofusion-daily-playing';
const keyOf = (scope: GeoScope, day: string): string => `${scope}:${day}`;

/** This tab is playing this Daily (kept for a refresh; a link opened in a new tab doesn't have it). */
export const markDailyPlaying = (scope: GeoScope, day: string): void => {
  try {
    sessionStorage.setItem(PLAYING_KEY, keyOf(scope, day));
  } catch {
    // a refresh then shows the dialog instead
  }
};

const playingHere = (scope: GeoScope, day: string): boolean => {
  try {
    return sessionStorage.getItem(PLAYING_KEY) === keyOf(scope, day);
  } catch {
    return false;
  }
};

export type DailyLinkTarget = 'summary' | 'resume' | 'dialog' | 'home';

export const dailyLinkTarget = (scope: GeoScope, day: string): DailyLinkTarget => {
  const record = loadDaily(scope, day);
  if (record?.results?.length) return 'summary';
  if (record) return 'home'; // played on an older version (no summary kept): Home's tile shows the score
  if (loadDailyProgress(scope, day) && playingHere(scope, day)) return 'resume';
  return 'dialog';
};

/** World / 中国 on a Daily: the other region's summary if it's finished there, else its Home. Never an intro. */
export const dailyInScope = (scope: GeoScope, day: string): Route =>
  dailyLinkTarget(scope, day) === 'summary' ? { name: 'daily', scope, day } : { name: 'home', scope };
