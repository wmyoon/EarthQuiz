// Home's 3D globe: a tap picks the region under the finger; a drag picks nothing and moves nothing.
import { expect, test } from './fixtures';

test('Home globe: a tap picks the region under the finger and a second clears it; a tap off it, or a drag, picks nothing', async ({ page }) => {
  await page.goto('./');
  // Skips where this browser can't draw it (no WebGL): the flat globe has its own test (app.spec.ts).
  const up = await page
    .locator('.hero-globe canvas')
    .waitFor({ state: 'attached', timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  test.skip(!up, 'no 3D globe in this browser');
  await page.waitForTimeout(500);
  const box = (await page.locator('.hero-globe-box').boundingBox())!;
  const africa = page.getByRole('button', { name: 'Africa', exact: true });
  const wholeWorld = page.getByRole('button', { name: 'Whole world', exact: true });
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];

  // Off the globe, in the corner of its box.
  await page.mouse.click(box.x + 4, box.y + 4);
  await page.waitForTimeout(300);
  await expect(wholeWorld).toHaveAttribute('aria-pressed', 'true');

  // The globe opens on 15° E, 22° N (Chad, Niger, Libya) and turns ~2° a second: still Africa.
  await page.mouse.click(x, y);
  await expect(africa).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('status').filter({ hasText: 'Africa: Pinpoint and Name It play this region.' })).toBeVisible();
  // The globe has turned to Africa and stopped: the middle is still Africa, and a tap there clears it.
  await page.waitForTimeout(1200);
  await page.mouse.click(x, y);
  await expect(wholeWorld).toHaveAttribute('aria-pressed', 'true');

  // A drag across it picks nothing and scrolls nothing.
  await page.mouse.move(box.x + box.width * 0.3, y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i += 1) await page.mouse.move(box.x + box.width * (0.3 + i * 0.08), y + i * 4);
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expect(wholeWorld).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.hero-caption')).toHaveText('');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL(/#\/$|\/$/);
  // Still drawing (no context lost, no fallback to the flat globe).
  await expect(page.locator('.hero-globe canvas')).toHaveCount(1);
});
