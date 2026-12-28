// Silhouette's two levels: their codes, their names and what each asks. The rules that use them are in
// engine/silhouette.ts, which hands these on; they are written here so that the Games page (engine/difficulty.ts) can
// name them without loading those rules with the first page.

export type OutlineLevel = 'upright' | 'rotated';
export const OUTLINE_LEVELS: OutlineLevel[] = ['upright', 'rotated'];
/**
 * The two in the player's words: Normal and Hard (WM, 28 Dec 2026; they were Upright and Rotated, by what they ask,
 * which is now each one's line). The codes are as they were.
 */
export const OUTLINE_LEVEL_LABEL: Record<OutlineLevel, string> = { upright: 'Normal', rotated: 'Hard' };
export const OUTLINE_LEVEL_LINE: Record<OutlineLevel, string> = { upright: 'North is at the top.', rotated: 'Rotated by a random amount.' };
