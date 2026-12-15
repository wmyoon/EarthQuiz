// Where things sit relative to each other.
import { expect, Locator } from '@playwright/test';

/** Two buttons side by side: the main (highlighted) one is on the right (WM, 15 Dec 2026). */
export const expectMainOnRight = async (main: Locator, other: Locator): Promise<void> => {
  await expect(main).toHaveClass(/\bprimary\b/);
  const [m, o] = [(await main.boundingBox())!, (await other.boundingBox())!];
  expect(Math.abs(m.y - o.y), 'side by side').toBeLessThan(2);
  expect(m.x, 'the main button is on the right').toBeGreaterThanOrEqual(o.x + o.width);
};
