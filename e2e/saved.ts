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
