// How many people see the join window, and how many of them choose Not now (WM, 10 Dec 2026): plain daily
// totals on the server, for the sign-up rate. Nothing about them is sent or kept: no id, no address, nothing
// on the device. The window counts once per page load; it counts visits, not people.
import { api } from '../api/client';

let shown = false;

/** The join window is on screen, for someone not in the beta. */
export const joinWindowShown = (): void => {
  if (shown) return;
  shown = true;
  api.count('shown').catch(() => undefined);
};

/** Not now was chosen on it: the tab leaves next. */
export const joinWindowDeclined = (): void => {
  api.count('notnow').catch(() => undefined);
};
