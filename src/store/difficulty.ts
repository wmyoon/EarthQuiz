// The difficulty each game is at on each map, as this device keeps it (WM, 28 Dec 2026): what the Games page shows
// on a game's row, what its button there changes, and where a game starts. Each map keeps its own. A game's window sets
// it too, when Play is pressed there. The codes are each game's own (engine/difficulty.ts). Pinpoint's region is kept
// with its difficulty, in the same way (WM, 30 Dec 2026).
import type { CharacterLevel } from '../engine/characterLevels';
import type { ChoiceLevel } from '../engine/choice';
import { type DifficultyGame, difficultiesOf } from '../engine/difficulty';
import { flightBestKeyBefore, type FlightLevel, flightLevelIn, FLIGHT_LEVELS } from '../engine/flight';
import { ALL_REGIONS, regionHasTier, type RegionId, regionTiers, type Tier, tierIn, TIERS } from '../engine/pinpoint';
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
  if (game === 'pinpoint') keepPinpointTier(scope, code as Tier);
  else if (game === 'choice') saveSettings({ nameLevel: code as ChoiceLevel });
  else if (game === 'flight') saveSettings({ flightLevel: { [scope]: code as FlightLevel } });
  else if (game === 'characters') saveSettings({ charLevel: code as CharacterLevel });
  else saveSettings({ outlineLevels: { [scope]: code as OutlineLevel } });
};

/**
 * Pinpoint's region on a map (WM, 30 Dec 2026): kept as its difficulty is, so that Games' row plays it, also for
 * someone who never sees the game's window. The whole map until one is chosen. Whatever is kept that can't be played
 * at the difficulty kept (a region from another version, or one changed by hand) is read as the whole map too.
 */
export const pinpointRegion = (scope: GeoScope): RegionId => {
  const kept = loadSettings().pinRegion?.[scope];
  return kept && regionHasTier(scope, kept, pinpointTier(scope)) ? kept : ALL_REGIONS;
};
/** Keeps it; a region the map hasn't got, or one the difficulty kept can't play, is left unkept. */
export const setPinpointRegion = (scope: GeoScope, region: RegionId): void => {
  if (regionHasTier(scope, region, pinpointTier(scope))) saveSettings({ pinRegion: { [scope]: region } });
};
/**
 * Keeps Pinpoint's difficulty on a map. A region kept that hasn't got it gives way to the whole map, for good: Oceania
 * has no Hard, and can't be chosen at it, so someone who takes Hard elsewhere (in the Passport, at another region) is
 * at Hard on the whole world. Nothing is kept that the lists don't show.
 */
export const keepPinpointTier = (scope: GeoScope, tier: Tier): void => {
  const region = loadSettings().pinRegion?.[scope];
  saveSettings({ pinTier: { [scope]: tier }, ...(region && !regionHasTier(scope, region, tier) ? { pinRegion: { [scope]: ALL_REGIONS } } : {}) });
};
/**
 * The difficulty a round of one region starts at when it isn't begun from Games (the Passport's): the player's own, or
 * the nearest below it that the region has. Oceania has no Hard, so someone at Hard plays it at Normal.
 */
export const pinpointTierIn = (scope: GeoScope, region: RegionId): Tier => {
  const [own, has] = [pinpointTier(scope), regionTiers(scope, region)];
  const order = TIERS[scope];
  return [...has].reverse().find((tier) => order.indexOf(tier) <= order.indexOf(own)) ?? has[0] ?? own;
};
