// The staging / PR-preview badge and noindex, on both sides: the live build (every local project) has
// neither; the PR-preview build (project stage-build, PR #123) shows "PR #123" and says noindex.
//   STAGE_SHOTS=1: also save the badge at 390×664 and 375×548 (for the PR).
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';

const SHOTS = 'docs/screenshots/infra-staging-previews';
const SIZES = [
  { width: 390, height: 664 },
  { width: 375, height: 548 },
];

const home = async (page: Page): Promise<void> => {
  await page.goto('./#/');
  await expect(page.getByRole('link', { name: 'EarthQuiz, Home' })).toBeVisible();
};

test.describe('stage badge', () => {
  test('the live build has no stage badge, no robots meta and no noindex header', async ({ page, request }, info) => {
    test.skip(info.project.name === 'stage-build', 'the live build only');
    await home(page);
    await expect(page.locator('.stage-badge')).toHaveCount(0);
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    await expect(page.locator('meta[name="geofusion-commit"]')).toHaveCount(0);
    // vite preview serves dist/_headers as a file: the live one has the cache rules only.
    const headers = await (await request.get('/_headers')).text();
    expect(headers).toContain('Cache-Control');
    expect(headers).not.toMatch(/X-Robots-Tag/i);
  });

  test('a PR-preview build shows "PR #123" in the top bar, says noindex and carries its commit', async ({ page, request }) => {
    test.skip(test.info().project.name !== 'stage-build', 'the PR-preview build only');
    await home(page);
    await expect(page.locator('.stage-badge')).toHaveText('PR #123');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex');
    await expect(page.locator('meta[name="geofusion-commit"]')).toHaveAttribute('content', '0123456789abcdef0123456789abcdef01234567');
    // The public pages too (scripts/pages.ts).
    expect(await (await request.get('/about')).text()).toContain('<meta name="robots" content="noindex"/>');
    const headers = await (await request.get('/_headers')).text();
    expect(headers).toMatch(/^\/\*\n {2}X-Robots-Tag: noindex$/m);
    expect(headers).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
    // No offline copy on previews (docs/OFFLINE-PLAN.md): each push would otherwise show the previous version.
    // vite preview answers a missing file with index.html, so check for the worker's own code.
    expect(await (await request.get('/sw.js')).text()).not.toContain('precache');
    expect(await page.evaluate(async () => (await navigator.serviceWorker?.getRegistrations())?.length ?? 0)).toBe(0);

    for (const size of SIZES) {
      await page.setViewportSize(size);
      await page.waitForTimeout(300);
      // The badge floats over the top left corner (WM, 9 Dec 2026): it takes no room from the title, and
      // taps go through it.
      const boxes = await page.evaluate(() =>
        Object.fromEntries(
          ['.stage-badge', '.site-title', '.settings-link', '.scope-switch', '.site-bar'].map((sel) => {
            const r = document.querySelector(sel)!.getBoundingClientRect();
            return [sel, { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width }];
          }),
        ),
      );
      const label = `${size.width}x${size.height}`;
      const badge = boxes['.stage-badge'];
      expect(badge.left, `${label}: badge not at the left edge`).toBeLessThanOrEqual(1);
      expect(badge.top, `${label}: badge not at the top`).toBeLessThanOrEqual(1);
      expect(badge.right, `${label}: badge reaches the title`).toBeLessThanOrEqual(boxes['.site-title'].left + 8);
      expect(await page.locator('.stage-badge').evaluate((el) => getComputedStyle(el).pointerEvents), `${label}: badge blocks taps`).toBe('none');
      // The gear is last, in the top right corner (WM, 26 Dec 2026).
      expect(boxes['.scope-switch'].right, `${label}: the switch overlaps the gear`).toBeLessThanOrEqual(boxes['.settings-link'].left + 1);
      expect(boxes['.settings-link'].right, `${label}: gear off screen`).toBeLessThanOrEqual(size.width);
      expect(badge.bottom, `${label}: badge below the bar`).toBeLessThanOrEqual(boxes['.site-bar'].bottom);
      expect(boxes['.site-title'].width, `${label}: no room left for the title`).toBeGreaterThan(40);
      // The "beta" mark after EarthQuiz shows whole: the title isn't cut short (WM, 9 Dec 2026).
      const clipped = await page.locator('.site-title').evaluate((el) => el.scrollWidth > el.clientWidth);
      expect(clipped, `${label}: the title (and its beta mark) is cut short`).toBe(false);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${label}: sideways scroll`).toBeLessThanOrEqual(0);
      if (process.env.STAGE_SHOTS) await page.screenshot({ path: `${SHOTS}/badge-${label}.png` });
    }

    // Contrast and the rest of WCAG 2.2 AA on the top bar, light and dark.
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(250);
      const results = await new AxeBuilder({ page }).include('.site-bar').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => v.id), `axe on the top bar, ${colorScheme}`).toEqual([]);
      if (process.env.STAGE_SHOTS && colorScheme === 'dark') await page.screenshot({ path: `${SHOTS}/badge-375x548-dark.png` });
    }
  });
});
