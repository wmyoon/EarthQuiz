// Rounds left under way in the games that keep their own (this tab's sessionStorage): whether there is one, for
// the Games page's tiles (WM, 13 Dec 2026: an unfinished game shows on its tile), and Quick Pick's own round, which
// it didn't keep before. Each game's screen still reads its own round in full; this only answers "is there one?".
import type { ChoiceLevel, ChoiceQuestion } from '../engine/choice';
import type { GeoScope } from '../types';
import { latestRun } from './sharedRun';

const KEYS = {
  choice: 'geofusion-choice-round',
  bigger: 'geofusion-bigger-chain',
  silhouette: 'geofusion-silhouette-round',
  flight: 'geofusion-flight-round',
  characters: 'geofusion-characters-round',
} as const;
export type SavedRunGame = keyof typeof KEYS;

/** Quick Pick's round: the questions, and each pick with the time it took. */
export type SavedChoice = {
  scope: GeoScope;
  /** The region it plays (the whole scope when a region is too small). */
  region: string;
  /** Which countries it asks (World). Not in rounds begun before 23 Dec 2026, which ask what 'medium' does. */
  level?: ChoiceLevel;
  roundId: string;
  round: ChoiceQuestion[];
  index: number;
  picks: string[];
  times: number[];
};

const read = (game: SavedRunGame): Record<string, unknown> | null => {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEYS[game]) ?? 'null') as unknown;
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export const readSavedChoice = (scope: GeoScope, region: string): SavedChoice | null => {
  const saved = read('choice') as SavedChoice | null;
  if (!saved || saved.scope !== scope || saved.region !== region) return null;
  if (!Array.isArray(saved.round) || !Array.isArray(saved.picks) || !Array.isArray(saved.times) || typeof saved.index !== 'number') return null;
  // Over once the last question has its answer: the summary isn't kept.
  return saved.index < saved.round.length && saved.picks.filter(Boolean).length < saved.round.length ? saved : null;
};
/** The region of a Quick Pick round left under way in this scope, so the Games list opens that round and not another region's. */
export const savedChoiceRegion = (scope: GeoScope): string | null => {
  const saved = read('choice');
  return saved && saved.scope === scope && typeof saved.region === 'string' && readSavedChoice(scope, saved.region) ? saved.region : null;
};
export const writeSavedChoice = (saved: SavedChoice | null): void => {
  try {
    if (saved) sessionStorage.setItem(KEYS.choice, JSON.stringify(saved));
    else sessionStorage.removeItem(KEYS.choice);
  } catch {
    // resume just isn't offered
  }
};

/** True if this game has a round under way in this scope that its start screen would offer. */
export const hasSavedRun = (game: SavedRunGame, scope: GeoScope): boolean => {
  const saved = read(game);
  if (!saved) return false;
  try {
    if (game === 'choice') {
      const round = saved.round as unknown[];
      return saved.scope === scope && Array.isArray(round) && Array.isArray(saved.picks) && (saved.picks as unknown[]).filter(Boolean).length < round.length;
    }
    if (typeof saved.runId !== 'string') return false;
    const newest = latestRun(saved as { runId: string; v: number; gone?: boolean }) as Record<string, unknown>;
    if (newest.gone) return false;
    if (game === 'bigger') return newest.scope === scope;
    const items = newest.items as Array<{ done?: boolean }>;
    if (!Array.isArray(items) || !items.length) return false;
    if (game === 'silhouette') return newest.scope === scope && !items.every((item) => item.done);
    if (game === 'flight') return newest.scope === scope && (newest.picks as unknown[]).filter(Boolean).length < items.length;
    return scope === 'china' && (newest.index as number) < items.length;
  } catch {
    return false;
  }
};
