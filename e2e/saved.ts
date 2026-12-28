// A round or chain of our choosing, opened where it was left.
import type { Page } from '@playwright/test';

/** Opens a game where a saved round or chain left it. The page before it has none of the app, so nothing is loaded yet. */
export const openSaved = async (page: Page, hash: string, key: string, run: { runId: string; [field: string]: unknown }): Promise<void> => {
  await page.goto('/about');
  await page.evaluate(
    ([key, saved]) => {
      sessionStorage.setItem(key as string, JSON.stringify(saved));
      localStorage.setItem(`geofusion-run:${(saved as { runId: string }).runId}`, JSON.stringify(saved));
    },
    [key, run] as const,
  );
  await page.goto(hash);
};

/**
 * A player whose Quick Pick is at Normal, against the clock, for a test that opens a round by its address. A new
 * player's is at Easy, which has no clock (WM, 28 Dec 2026). Call it before the page's first address.
 */
export const quickPickTimed = (page: Page): Promise<void> =>
  page.addInitScript(() => {
    if (localStorage.length === 0)
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { nameLevel: 'easy' } }));
  });
