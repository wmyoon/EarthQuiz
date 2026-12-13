// Classic, the Daily, Pinpoint and Review load on demand (A6): Home doesn't wait for them, and every
// route that needs them still works from a cold load.
import { expect, Page, test } from './fixtures';

const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese Name)$/;
const questionHeading = (page: Page) => page.locator('.quiz-card h2').first();

test.describe('round screens load on demand', () => {
  test('Home draws its globe before the round screens are fetched, then a tap on Classic needs no Loading…', async ({ page }) => {
    // Note when the static globe's land is first in the page (by the page's own clock), and any Loading… screen.
    await page.addInitScript(() => {
      const w = window as unknown as { globeDrawnAt?: number; loadingSeen?: boolean };
      new MutationObserver(() => {
        if (w.globeDrawnAt === undefined && document.querySelector('.hero-globe-svg .hero-land[d^="M"]')) w.globeDrawnAt = performance.now();
        if ([...document.querySelectorAll('main .card')].some((card) => card.textContent === 'Loading…')) w.loadingSeen = true;
      }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    await page.goto('./');
    // Fetched only after the globe has drawn (idle prefetch), never with the first paint.
    const appStart = () =>
      page.evaluate(() => performance.getEntriesByType('resource').find((e) => /\/assets\/App-[\w-]+\.js$/.test(new URL(e.name).pathname))?.startTime ?? null);
    await expect.poll(appStart, { timeout: 15_000 }).not.toBeNull();
    const globeDrawnAt = await page.evaluate(() => (window as unknown as { globeDrawnAt?: number }).globeDrawnAt ?? null);
    expect(globeDrawnAt).not.toBeNull();
    expect(await appStart()).toBeGreaterThan(globeDrawnAt!);

    // Its start screen (13 Dec 2026), with no Loading… before it; then Play.
    await page.locator('.feature-tile.mode-classic').click();
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { loadingSeen?: boolean }).loadingSeen ?? false)).toBe(false);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    expect(await page.evaluate(() => (window as unknown as { loadingSeen?: boolean }).loadingSeen ?? false)).toBe(false);
  });

  test('cold deep links: Classic, Daily, Pinpoint and Review', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-01T09:00:00Z') });

    await page.goto('./#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);

    await page.goto('about:blank');
    await page.goto('./#/daily/world/2026-12-01/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);

    await page.goto('about:blank');
    await page.goto('./#/pinpoint/china/hard/northeast');
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
    await page.goto('about:blank');
    await page.goto('./#/pinpoint/world/easy/all/play');
    await expect(questionHeading(page)).toHaveText('Location');

    await page.goto('about:blank');
    await page.goto('./#/review/world');
    await expect(page.getByRole('heading', { name: 'Nothing to review right now' })).toBeVisible();
  });
});
