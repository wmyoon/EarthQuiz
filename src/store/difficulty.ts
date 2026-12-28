// The difficulty each game is at on each map, as this device keeps it (WM, 28 Dec 2026): what the Games page shows
// on a game's row, what its button there changes, and where a game starts. Each map keeps its own. A game's window sets
// it too, when Play is pressed there. The codes are each game's own (engine/difficulty.ts).
import type { CharacterLevel } from '../engine/characterLevels';
import type { ChoiceLevel } from '../engine/choice';
import { type DifficultyGame, difficultiesOf } from '../engine/difficulty';
import { flightBestKeyBefore, type FlightLevel, flightLevelIn, FLIGHT_LEVELS } from '../engine/flight';
import { ALL_REGIONS, type Tier, tierIn } from '../engine/pinpoint';
import { marksBestKey } from '../engine/scoring';
import type { OutlineLevel } from '../engine/outlineLevels';
import type { GeoScope } from '../types';
import { loadBest, loadSettings, saveSettings } from './progress';

/** Pinpoint's: the first, until one is chosen. One kept from before a map's difficulties changed is read as today's (tierIn). */
export const pinpointTier = (scope: GeoScope): Tier => tierIn(scope, loadSettings().pinTier?.[scope] ?? 'easy');

/**
 * Quick Pick's, in the World. A new player starts at Easy, with no clock (WM, 28 Dec 2026). Someone who played before
 * there was an Easy goes on where they were, though nothing was kept if they never pressed Play in the game's window:
 * a best at Normal's countries says Normal, and one from before the game had any choice (23 Dec 2026) says Hard,
 * whose countries every round then asked.
 */
export const choiceLevel = (): ChoiceLevel => {
  const kept = loadSettings().nameLevel;
  if (kept) return kept;
  const before = `nameit:world:${ALL_REGIONS}`;
  if (loadBest(marksBestKey(`${before}:easy`)) !== null) return 'easy';
  return (loadBest(marksBestKey(before)) ?? loadBest(before)) === null ? 'untimed' : 'medium';
};

/**
 * Capital Flight's. Kept only since there were levels to choose (WM, 26 Dec 2026): someone with a best from before
 * them was playing a game with `medium` at its middle, and goes on there until they choose. Anyone else starts at the
 * map's first.
 */
export const flightLevel = (scope: GeoScope): FlightLevel => {
  const kept = loadSettings().flightLevel?.[scope];
  if (kept) return flightLevelIn(scope, kept);
  return loadBest(flightBestKeyBefore(scope, 'medium')) === null && loadBest(`flight:${scope}`) === null ? FLIGHT_LEVELS[scope][0] : 'medium';
};

/** Silhouette's. A map with none of its own yet starts from the one both maps shared until 28 Dec 2026. */
export const outlineLevel = (scope: GeoScope): OutlineLevel => {
  const settings = loadSettings();
  return settings.outlineLevels?.[scope] ?? settings.outlineLevel ?? 'upright';
};

/** Characters'. */
export const characterLevel = (): CharacterLevel => loadSettings().charLevel ?? 'easy';

/** The code of the difficulty a game is at on a map. (Quick Pick has one in the World only, Characters in China only.) */
export const difficultyOf = (game: DifficultyGame, scope: GeoScope): string => {
  if (game === 'pinpoint') return pinpointTier(scope);
  if (game === 'choice') return choiceLevel();
  if (game === 'flight') return flightLevel(scope);
  if (game === 'characters') return characterLevel();
  return outlineLevel(scope);
};

/** Keeps a game's difficulty on a map; a code the game hasn't got there is left unkept. */
export const setDifficulty = (game: DifficultyGame, scope: GeoScope, code: string): void => {
  if (!difficultiesOf(game, scope).some((option) => option.code === code)) return;
  if (game === 'pinpoint') saveSettings({ pinTier: { [scope]: code as Tier } });
  else if (game === 'choice') saveSettings({ nameLevel: code as ChoiceLevel });
  else if (game === 'flight') saveSettings({ flightLevel: { [scope]: code as FlightLevel } });
  else if (game === 'characters') saveSettings({ charLevel: code as CharacterLevel });
  else saveSettings({ outlineLevels: { [scope]: code as OutlineLevel } });
};
