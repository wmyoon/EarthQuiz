// Where the site opens (WM, 22 Dec 2026): on Home, the screen with the globe, for a new player; on Games for
// everyone else. "New" lasts until a first Daily has been finished on this device, the same moment the Daily's
// banner stops saying what a Daily is.
import { loadStore } from '../store/progress';
import { routeHash } from './router';

/** No Daily has been finished on this device yet, in the World or in 中国. */
export const isFirstDaily = (): boolean => Object.keys(loadStore().dailies ?? {}).length === 0;

/**
 * The address to open in place of the one asked for, or null to leave it. Only the bare address (earthquiz.org, with
 * nothing after it) is the front door: a link to a screen opens that screen, and #/ is Games, which is what the Games
 * tab and every way back from a game ask for.
 */
export const frontDoor = (hash: string, firstDaily: boolean): string | null =>
  firstDaily && (hash === '' || hash === '#') ? routeHash({ name: 'front', scope: 'world' }) : null;

/** Before the app first draws: a new player who opened the bare address is at Home, and a reload keeps them there. */
export const openFrontDoor = (): void => {
  const to = frontDoor(window.location.hash, isFirstDaily());
  if (to) window.history.replaceState(window.history.state, '', to);
};
