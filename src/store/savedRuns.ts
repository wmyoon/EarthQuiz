// Rounds left under way in the games that keep their own (this tab's sessionStorage): reading and writing them for the
// games' screens, and whether there is one, for the Games page's tiles (WM, 13 Dec 2026: an unfinished game shows on its
// tile). Free Practice, the Daily, Pinpoint and Review keep theirs in store/round.ts.
import type { ChoiceLevel, ChoiceQuestion } from '../engine/choice';
import type { GeoScope } from '../types';
import { latestRun, type Versioned } from './sharedRun';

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
  /** Its difficulty (the whole World). Not in rounds begun before 23 Dec 2026, which ask what 'medium' does. */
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

const write = (game: SavedRunGame, saved: object | null): void => {
  try {
    if (saved) sessionStorage.setItem(KEYS[game], JSON.stringify(saved));
    else sessionStorage.removeItem(KEYS[game]);
  } catch {
    // resume just isn't offered
  }
};

/** The games whose rounds other tabs share (sharedRun.ts): all but Quick Pick, whose clock runs in one tab. */
export type SharedRunGame = Exclude<SavedRunGame, 'choice'>;

/**
 * A game's round as this tab left it, or as another tab has since moved it on; null when there is none to carry on.
 * `fits`: what was saved is a round this screen can show. `isOver`: the round has ended, here or in another tab.
 */
export const readSavedRun = <T extends Versioned>(game: SharedRunGame, fits: (saved: T) => boolean, isOver: (round: T) => boolean): T | null => {
  try {
    const saved = read(game) as T | null;
    if (!saved || typeof saved.runId !== 'string' || !fits(saved)) return null;
    const newest = latestRun(saved);
    return newest.gone || isOver(newest) ? null : newest;
  } catch {
    return null;
  }
};
/** Keeps a game's round in this tab, or with null, keeps none. */
export const writeSavedRun = (game: SharedRunGame, round: Versioned | null): void => write(game, round);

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
export const writeSavedChoice = (saved: SavedChoice | null): void => write('choice', saved);

/**
 * The difficulty of this game's round under way in this scope, by its code, for the game's row on Games: a round keeps
 * the one it was begun at. Nothing with no such round, or for one that has none (Size Off; a round of one region).
 */
export const savedRunLevel = (game: SavedRunGame, scope: GeoScope): string | null => {
  if (game === 'bigger' || !hasSavedRun(game, scope)) return null;
  try {
    const saved = read(game)!;
    // Quick Pick: the whole World's rounds have one, and one from before there was a choice asked what `medium` does.
    if (game === 'choice') return scope === 'world' && saved.region === 'all' ? (typeof saved.level === 'string' ? saved.level : 'medium') : null;
    const newest = latestRun(saved as { runId: string; v: number }) as Record<string, unknown>;
    // Silhouette: a round from before there were two is upright.
    return typeof newest.level === 'string' ? newest.level : game === 'silhouette' ? 'upright' : null;
  } catch {
    return null;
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
    // Capital Flight's round is its questions; the others', their items. (Until 28 Dec 2026 its questions were looked
    // for under `items` too, where there are none: its row on Games never said Resume.)
    const items = (game === 'flight' ? newest.questions : newest.items) as Array<{ done?: boolean }>;
    if (!Array.isArray(items) || !items.length) return false;
    if (game === 'silhouette') return newest.scope === scope && !items.every((item) => item.done);
    if (game === 'flight') return newest.scope === scope && (newest.picks as unknown[]).filter(Boolean).length < items.length;
    return scope === 'china' && (newest.index as number) < items.length;
  } catch {
    return false;
  }
};
