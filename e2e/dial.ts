// An estimate's dial (ui/Dial.tsx), turned from a test.
import { expect, Page } from '@playwright/test';

export const dial = (page: Page) => page.locator('.quiz-card').getByRole('slider');
/** The figure the dial reads, in its own unit (people, km² or sq mi). */
export const dialValue = async (page: Page): Promise<number> => Number(await dial(page).getAttribute('data-value'));

/** Moves the dial one finer stop up from where it stands: an answer, whatever it is. */
export const turnDial = async (page: Page): Promise<void> => {
  await dial(page).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dial(page)).not.toHaveAttribute('aria-valuetext', /^Not set/);
};

/** Turns the dial to a figure with the keys: by main stops, then finer ones, then exact steps. */
export const dialTo = async (page: Page, target: number): Promise<void> => {
  await dial(page).focus();
  const keys = [
    ['PageUp', 'PageDown'],
    ['ArrowRight', 'ArrowLeft'],
    ['Shift+ArrowRight', 'Shift+ArrowLeft'],
  ];
  for (const [more, less] of keys) {
    for (let presses = 0; presses < 120; presses += 1) {
      const before = await dialValue(page);
      if (before === target) return;
      await page.keyboard.press(before < target ? more : less);
      const after = await dialValue(page);
      // Past it, or at an end of the scale: the next, finer keys take over.
      if (after === before || after > target !== before > target) break;
    }
  }
  expect(await dialValue(page), 'the dial reaches every figure of three digits').toBe(target);
};
