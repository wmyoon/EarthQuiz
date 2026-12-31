// Each game's difficulties on each map, in one place (WM, 28 Dec 2026): for the Games page, which names the one a
// game is at on its row and lists them all without loading the game. Easy, Normal and Hard in every game; what each
// asks is its line. "Difficulty", never "level": a level is the player's XP level, and only that.
//
// A game's own rules (engine/pinpoint.ts, choice.ts, flight.ts, silhouette.ts, characters.ts) say what its
// difficulties are, by their codes, and what each is called; this file only puts them side by side. Free Practice,
// Review and Size Off have none; nor has Quick Pick in 中国, which has its clock and no choice.
//
// Silhouette's and Characters' are read from outlineLevels.ts and characterLevels.ts, not from those games' rules:
// this file is loaded with the first page, and their rules (some 2 kB compressed) needn't be.
import { GeoScope } from '../types';
import { CHARACTER_LEVEL_LABEL, CHARACTER_LEVEL_LINE, CHARACTER_LEVELS } from './characterLevels';
import { CHOICE_LEVEL_LABEL, CHOICE_LEVELS, choiceLevelLine, choiceTier } from './choice';
import { FLIGHT_LEVEL_LABEL, FLIGHT_LEVEL_LINE, FLIGHT_LEVELS } from './flight';
import { ALL_REGIONS, regionTierLine, regionTiers, TIER_LABEL, WORLD_TIER_COUNT } from './pinpoint';
import { OUTLINE_LEVEL_LABEL, OUTLINE_LEVEL_LINE, OUTLINE_LEVELS } from './outlineLevels';

/** The word over every list of them, and in "Change difficulty". */
export const DIFFICULTY = 'Difficulty';

/** The games that have difficulties, by the ids the Games page knows them by. */
export const DIFFICULTY_GAMES = ['pinpoint', 'choice', 'flight', 'characters', 'silhouette'] as const;
export type DifficultyGame = (typeof DIFFICULTY_GAMES)[number];

/** One difficulty: its code, its name (Easy, Normal or Hard) and what it asks, if it says. */
export type DifficultyOption = { code: string; name: string; line?: string };

/**
 * A game's difficulties on a map, in their order, the first a new player's; none where the game has no choice there.
 * Pinpoint's and Quick Pick's lines count the whole World's countries (WORLD_TIER_COUNT): a game's own window counts
 * the region it plays. `region`: Pinpoint's in one region (WM, 30 Dec 2026), which are those the region has enough
 * places for, each with the region's own count.
 */
export const difficultiesOf = (game: DifficultyGame, scope: GeoScope, region = ALL_REGIONS): DifficultyOption[] => {
  if (game === 'pinpoint') return regionTiers(scope, region).map((tier) => ({ code: tier, name: TIER_LABEL[scope][tier], line: regionTierLine(scope, region, tier) }));
  if (game === 'choice') return scope === 'world' ? CHOICE_LEVELS.map((level) => ({ code: level, name: CHOICE_LEVEL_LABEL[level], line: choiceLevelLine(level, WORLD_TIER_COUNT[choiceTier(level)]) })) : [];
  if (game === 'flight') return FLIGHT_LEVELS[scope].map((level) => ({ code: level, name: FLIGHT_LEVEL_LABEL[scope][level], line: FLIGHT_LEVEL_LINE[level] }));
  if (game === 'characters') return scope === 'china' ? CHARACTER_LEVELS.map((level) => ({ code: level, name: CHARACTER_LEVEL_LABEL[level], line: CHARACTER_LEVEL_LINE[level] })) : [];
  return OUTLINE_LEVELS.map((level) => ({ code: level, name: OUTLINE_LEVEL_LABEL[level], line: OUTLINE_LEVEL_LINE[level] }));
};

/** What a difficulty is called, by its code; nothing for a code the game hasn't got on this map. */
export const difficultyName = (game: DifficultyGame, scope: GeoScope, code: string): string | undefined =>
  difficultiesOf(game, scope).find((option) => option.code === code)?.name;
