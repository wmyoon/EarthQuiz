// "See results" ends a round, and the results come up under the finger. A quick second tap there used to press what
// they brought: Play again (Silhouette, Characters), the tab bar (Quick Pick, Size Off) or a row (Capital Flight).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { openSaved } from './saved';

const seeResults = (page: Page) => page.getByRole('button', { name: 'See results' });

/** Plays on with the first choice until the answer to the last question is on screen. */
const byKeyboard = async (page: Page, path: string): Promise<void> => {
  await page.goto(path);
  await page.locator('.round-bar').waitFor();
  const on = page.getByRole('button', { name: /^(Next question →|See results)$/ });
  for (;;) {
    await page.waitForTimeout(400); // past the double-tap guard
    await page.keyboard.press('1');
    await expect(on).toBeVisible();
    if (await seeResults(page).count()) return;
    await page.waitForTimeout(400); // and on Next
    await on.click();
  }
};

/** Each game, up to the button that ends its round. */
const GAMES: Record<string, (page: Page) => Promise<void>> = {
  'Size Off': async (page) => {
    await openSaved(page, '/#/bigger/china/resume', 'geofusion-bigger-chain', { runId: 'e2e-twice', v: 1, scope: 'china', chain: 6, aId: 'CN-GD', bId: 'CN-HI', metric: 'population', used: ['CN-GD', 'CN-HI'], choice: null });
    await page.locator('.round-bar').waitFor();
    await page.waitForTimeout(400);
    await page.keyboard.press('2'); // Hainan has fewer people than Guangdong: the chain ends
  },
  Silhouette: async (page) => {
    const items = ['CHL', 'JPN', 'EGY', 'CUB', 'FRA'].map((unitId, i) => ({ unitId, guesses: [], done: i < 4 }));
    await openSaved(page, '/#/silhouette/world/resume', 'geofusion-silhouette-round', { runId: 'e2e-twice', v: 1, scope: 'world', index: 4, items });
    await page.getByRole('button', { name: 'Give up', exact: true }).click();
    await page.getByRole('button', { name: 'Give up?', exact: true }).click();
  },
  Characters: async (page) => {
    const items = ['CN-GD', 'CN-HI', 'CN-HB', 'CN-HN', 'CN-SC', 'CN-YN', 'CN-JL', 'CN-GS', 'CN-FJ', 'CN-XJ'].map((unitId, i) => ({ unitId, misses: [], found: i < 9 }));
    await openSaved(page, '/#/characters/resume', 'geofusion-characters-round', { runId: 'e2e-twice', v: 1, level: 'easy', items, index: 9 });
    const map = page.locator('.world-map').first();
    await map.waitFor();
    for (let miss = 0; miss < 2; miss += 1) {
      await page.waitForTimeout(400);
      const box = (await map.boundingBox())!;
      await page.mouse.click(box.x + 6, box.y + box.height - 6); // open sea
    }
  },
  'Quick Pick': (page) => byKeyboard(page, '/#/choice/china/all/play'),
  'Capital Flight': (page) => byKeyboard(page, '/#/flight/world/play'),
};

for (const [game, play] of Object.entries(GAMES)) {
  test(`${game}: a quick second tap on See results leaves the results up`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 }); // an iPhone's Safari
    await play(page);
    await expect(seeResults(page)).toBeVisible();
    await page.waitForTimeout(400); // past the guard on the button itself
    const { x, y, width, height } = (await seeResults(page).boundingBox())!;
    const [atX, atY] = [x + width / 2, y + height / 2];
    await page.mouse.dblclick(atX, atY);
    const results = page.locator('main.round-summary');
    await expect(results).toBeVisible();
    await page.waitForTimeout(400);
    await expect(results).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (game !== 'Silhouette') return;
    // Meant this time: the same spot is Play again, and it plays again.
    await page.mouse.click(atX, atY);
    await expect(results).toHaveCount(0);
  });
}
