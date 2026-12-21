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
  await expect(page.locator('.hero-caption')).toHaveText('Tap a continent, or pick a region below.');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await expect(page).toHaveURL(/#\/$|\/$/);
  // Still drawing (no context lost, no fallback to the flat globe).
  await expect(page.locator('.hero-globe canvas')).toHaveCount(1);
});

for (const scope of ['world', 'china'] as const) {
  test(`Home (${scope}): the line under the globe is never empty, and a chosen region is tagged on the games it changes`, async ({ page }) => {
    // The most tiles there can be: Review is due, and a Name It round is left under way.
    await page.addInitScript((of) => {
      const id = of === 'world' ? 'FRA' : 'CN-GD';
      const card = { due: '2026-01-02T00:00:00.000Z', stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 0, learning_steps: 0, state: 2, last_review: '2026-01-01T00:00:00.000Z' };
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, srs: { [`${of}:${id}:capital`]: card } }),
      );
    }, scope);
    await page.goto(`/#/choice/${scope}/all/play`);
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await page.locator('.round-bar .home-link').click();
    await page.getByRole('button', { name: 'Save and leave' }).click();

    const caption = page.locator('.hero-caption');
    const tiles = page.locator('nav.mode-tiles .mode-tile');
    const tags = page.locator('.mode-tile-region');
    await expect(page.locator('.mode-tile-paused')).toHaveCount(1);
    // With Capital Flight, and Classic, the first tile, tagged as practice for the Daily (21 Dec 2026).
    await expect(tiles).toHaveCount(scope === 'world' ? 7 : 8);
    await expect(page.locator('.mode-classic .mode-tile-tag')).toHaveText('Daily practice');
    const chips = page.locator('.region-chip');
    await expect(chips).toHaveCount(scope === 'world' ? 7 : 6);
    for (const [width, height] of [[390, 664], [375, 548]]) {
      await page.setViewportSize({ width, height });
      await chips.first().click();
      await expect(caption).toHaveText(scope === 'world' ? 'Tap a continent, or pick a region below.' : 'Tap a part of China, or pick a region below.');
      await expect(tags).toHaveCount(0);
      const globe = await page.locator('.hero-globe').boundingBox();
      for (const chip of (await chips.all()).slice(1)) {
        const name = (await chip.textContent())!;
        await chip.click();
        const at = `${name} at ${width}×${height}`;
        await expect(caption, at).toContainText(`${name}: ${scope === 'world' ? 'Pinpoint and Name It play' : 'Pinpoint plays'} this region.`);
        // China's Name It always plays the whole country, so it carries no tag.
        await expect(tags, at).toHaveCount(scope === 'world' ? 2 : 1);
        await expect(page.locator('.mode-pinpoint .mode-tile-region'), at).toBeVisible();
        expect(await page.locator('.hero-globe').boundingBox(), `${at}: the globe keeps its size and place`).toEqual(globe);
        const out = await page.evaluate(() => {
          const wide = [...document.querySelectorAll('.mode-tile-region')].some((el) => {
            const tag = el.getBoundingClientRect();
            const tile = el.closest('.mode-tile')!.getBoundingClientRect();
            return tag.left < tile.left || tag.right > tile.right;
          });
          const tag = document.querySelector('.mode-choice .mode-tile-region')?.getBoundingClientRect();
          const resume = document.querySelector('.mode-choice .mode-tile-paused')!.getBoundingClientRect();
          return { wide, overResume: Boolean(tag && tag.bottom > resume.top), scrolls: document.documentElement.scrollHeight > innerHeight };
        });
        expect(out, at).toEqual({ wide: false, overResume: false, scrolls: false });
        if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/${scope}-${width}-${name.replace(/\W+/g, '-')}.png` });
      }
      await chips.first().click();
      if (process.env.HOME_SHOTS) await page.screenshot({ path: `${process.env.HOME_SHOTS}/${scope}-${width}-none.png` });
    }
  });
}
