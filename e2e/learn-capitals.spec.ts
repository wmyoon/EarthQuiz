// Learn's capitals (WM, 21 Dec 2026): the chosen place's capital is always on the map, dotted and named; the
// Capitals switch adds a dot on every capital, and is remembered.
import { expect, test } from './fixtures';

test.describe('learn capitals', () => {
  test('China: the chosen capital named on the map; the switch adds every capital, and stays on', async ({ page }) => {
    await page.goto('/#/learn/china/CN-SC');
    const dots = page.locator('.capital-layer .capital-dot');
    const chosen = page.locator('.capital-layer .capital-dot.chosen');
    await expect(chosen).toHaveCount(1);
    await expect(chosen).toContainText('Chengdu');
    await expect(dots).toHaveCount(1);

    const capitals = page.getByRole('button', { name: 'Capitals' });
    await expect(capitals).toHaveAttribute('aria-pressed', 'false');
    await capitals.click();
    await expect(capitals).toHaveAttribute('aria-pressed', 'true');
    expect(await dots.count()).toBeGreaterThan(30);
    await expect(chosen).toHaveCount(1);

    // Remembered on return.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Capitals' })).toHaveAttribute('aria-pressed', 'true');
    expect(await dots.count()).toBeGreaterThan(30);

    await page.getByRole('button', { name: 'Capitals' }).click();
    await expect(dots).toHaveCount(1);
  });

  test('World: the chosen capital is on the globe, named', async ({ page }) => {
    test.setTimeout(120_000); // the 3D globe renders in software in headless Chromium
    await page.goto('/#/learn/world/FRA');
    await expect(page.locator('.globe-capital.chosen, .capital-dot.chosen').first()).toContainText('Paris', { timeout: 30_000 });
  });
});
