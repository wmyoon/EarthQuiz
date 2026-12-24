// Where a Daily's address leads when it carries no /play or /resume (WM, 10 Dec 2026): the full-screen
// Daily intro is gone. A finished Daily shows its summary; a Daily this tab was playing (a refresh) goes
// straight back into its question; anything else opens Home with a small dialog over it.
import { utcDay } from '../engine/daily';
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

/** Past Dailies the player has said yes to in this page load, in the window that says they don't count. */
const agreed = new Set<string>();
export const agreeToDaily = (scope: GeoScope, day: string): void => void agreed.add(keyOf(scope, day));

/**
 * Whether an address ending in /play or /resume may start this Daily at once: today's, one already begun or finished,
 * or a past one said yes to. Any other shows the window first, as the same address without /play does (it was skipped,
 * so a past Daily could begin without a word about the streak).
 */
export const mayStartDaily = (scope: GeoScope, day: string, today = utcDay()): boolean =>
  day === today || agreed.has(keyOf(scope, day)) || Boolean(loadDailyProgress(scope, day) || loadDaily(scope, day));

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
