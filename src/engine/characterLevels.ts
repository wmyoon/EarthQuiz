// Characters' two levels: their codes, their names and what each asks. The rules that use them are in
// engine/characters.ts, which hands these on; they are written here so that the Games page (engine/difficulty.ts) can
// name them without loading those rules with the first page.

export type CharacterLevel = 'easy' | 'advanced';
export const CHARACTER_LEVELS: CharacterLevel[] = ['easy', 'advanced'];
/** In the player's words: Normal and Hard (WM, 28 Dec 2026; they were Full names and Short names). */
export const CHARACTER_LEVEL_LABEL: Record<CharacterLevel, string> = { easy: 'Normal', advanced: 'Hard' };
/** What each asks, on one line under its name. */
export const CHARACTER_LEVEL_LINE: Record<CharacterLevel, string> = { easy: 'In full: 吉林省.', advanced: 'One character: 吉.' };
