// Home's 3D globe: a tap picks the region under the finger; a drag picks nothing and moves nothing.
import { expect, Page, test } from '@playwright/test';

/** Waits for the 3D globe to draw; skips where this browser can't draw it (no WebGL). */
const globeUp = async (page: Page): Promise<void> => {
  await page.goto('./');
  const canvas = page.locator('.hero-globe canvas');
  const up = await canvas
    .waitFor({ state: 'attached', timeout: 20_000 })
    .then(() => true)
    .catch(() => false);
  test.skip(!up, 'no 3D globe in this browser');
  await page.waitForTimeout(500);
};

test.describe('Home globe', () => {
  test('a tap on the 3D globe picks the region under the finger, and a second tap clears it', async ({ page }, info) => {
    test.skip(info.project.name === 'no-webgl', 'the flat globe has its own test');
    await globeUp(page);
    const globe = page.locator('.hero-globe-box');
    const box = (await globe.boundingBox())!;
    const africa = page.getByRole('button', { name: 'Africa', exact: true });
    await expect(africa).toHaveAttribute('aria-pressed', 'false');
    // The globe opens on 15° E, 22° N (Chad, Niger, Libya) and turns ~2° a second: still Africa.
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(africa).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('status').filter({ hasText: 'Africa: Pinpoint and Name It play this region.' })).toBeVisible();
    // The globe has turned to Africa and stopped: the middle is still Africa, and a tap there clears it.
    await page.waitForTimeout(1200);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('button', { name: 'Whole world', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a tap off the globe, in the corner of its box, picks nothing', async ({ page }, info) => {
    test.skip(info.project.name === 'no-webgl', 'the flat globe has its own test');
    await globeUp(page);
    const box = (await page.locator('.hero-globe-box').boundingBox())!;
    await page.mouse.click(box.x + 4, box.y + 4);
    await page.waitForTimeout(300);
    await expect(page.getByRole('button', { name: 'Whole world', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('a drag across the 3D globe picks nothing and scrolls nothing', async ({ page }, info) => {
    test.skip(info.project.name === 'no-webgl', 'the flat globe has its own test');
    await globeUp(page);
    const box = (await page.locator('.hero-globe-box').boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width * 0.3, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(box.x + box.width * (0.3 + i * 0.04), y + i * 2);
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expect(page.getByRole('button', { name: 'Whole world', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.hero-caption')).toHaveText('');
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await expect(page).toHaveURL(/#\/$|\/$/);
    // Still drawing (no context lost, no fallback to the flat globe).
    await expect(page.locator('.hero-globe canvas')).toHaveCount(1);
  });

  test('the still globe comes first; the 3D globe waits for idle time, or comes at once on a touch', async ({ page }, info) => {
    test.skip(info.project.name === 'no-webgl', 'no 3D globe without WebGL');
    // Idle time never comes in this page, so only a touch can bring the 3D globe.
    await page.addInitScript(() => {
      (window as unknown as { requestIdleCallback: () => number }).requestIdleCallback = () => 0;
    });
    const fetched: string[] = [];
    page.on('request', (request) => fetched.push(new URL(request.url()).pathname));
    await page.goto('./');
    const still = page.locator('.hero-globe-svg');
    await expect(still.locator('.hero-land').first()).toHaveAttribute('d', /^M/);
    const as3d = await still.evaluate((svg) => svg.classList.contains('as-3d'));
    test.skip(!as3d, 'this browser gets the flat globe only');
    await page.waitForTimeout(2500);
    await expect(page.locator('.hero-globe canvas')).toHaveCount(0);
    expect(fetched.filter((p) => /HeroGlobe3D-|landWorker-/.test(p))).toEqual([]);
    // A tap on the still picks the place under it (the still is drawn with the 3D globe's camera) and
    // brings the 3D globe, which then takes over from the still.
    const box = (await page.locator('.hero-globe-box').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('button', { name: 'Africa', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.hero-globe canvas')).toHaveCount(1, { timeout: 20_000 });
    await expect(page.locator('.hero-globe-svg')).toHaveCount(0);
  });
});
