// A page whose clock stands still but when a test moves it on, for what the app does "after two seconds": the wait
// is then the same on any machine, and "not before" can be checked. A page needs its clock to move while it loads, so
// it is moved on in small steps until what the test waits for is there. The page writes down when that was, by its own
// clock, and the test counts from then.
import type { Page } from '@playwright/test';

/** ms: one step of the clock while the page gets ready. What the app counts from a noted moment begins within one step of it. */
export const STEP_MS = 50;

type Notes = { pageNotes?: Record<string, number> };

/** Stops the page's clock. Call it before the page is opened. */
export const stopClock = async (page: Page): Promise<void> => {
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
};

/**
 * Has each page opened from here write down, under `name`, when `selector` first matches something in it: by the page's
 * own clock, in ms since it opened. Call it before the page is opened.
 */
export const note = (page: Page, name: string, selector: string): Promise<void> =>
  page.addInitScript(
    ([key, wanted]) => {
      const notes = ((window as unknown as Notes).pageNotes ??= {});
      const look = (): void => {
        if (notes[key] === undefined && document.querySelector(wanted)) notes[key] = performance.now();
      };
      new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
      look();
    },
    [name, selector] as const,
  );

/** When the page noted `name`, or null if it has not. */
export const noted = (page: Page, name: string): Promise<number | null> => page.evaluate((key) => (window as unknown as Notes).pageNotes?.[key] ?? null, name);

/** Moves a stopped clock on, a step at a time, until the page has noted `name`. */
export const moveOnUntil = async (page: Page, name: string, within = 60_000): Promise<void> => {
  const end = Date.now() + within;
  while ((await noted(page, name)) === null) {
    if (Date.now() > end) throw new Error(`the page did not note “${name}” in ${within} ms`);
    await page.clock.runFor(STEP_MS);
    await page.waitForTimeout(10);
  }
};

/** Moves a stopped clock on to `ms` after the page noted `name`. */
export const moveOnTo = async (page: Page, name: string, ms: number): Promise<void> => {
  const left = await page.evaluate(([key, after]) => (window as unknown as Notes).pageNotes![key] + after - performance.now(), [name, ms] as const);
  if (left < 0) throw new Error(`the clock is already ${-left} ms past ${ms} ms after “${name}”`);
  await page.clock.runFor(left);
};
