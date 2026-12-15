// The public pages (src/pages: About, How to play) as the built site serves them, to someone who has never been here:
// readable with scripts off, light, on any screen, and a way into the app. Their words are checked by
// scripts/tests/pages.test.ts; that the offline copy leaves them alone, by offline.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import { expect, mutedTest as test } from './fixtures';

const PAGES = [
  { path: '/about', title: 'About EarthQuiz, the daily geography quiz', heading: 'About EarthQuiz', line: 'A new Daily starts at 00:00 UTC.' },
  { path: '/how-to-play', title: 'How to play EarthQuiz: the Daily and every game', heading: 'How to play EarthQuiz', line: 'The closer you get, the more you score' },
];

test.describe('public pages', () => {
  for (const { path, title, heading, line } of PAGES) {
    test(`${path} opens as itself, asks for nothing but its fonts and pictures, and keeps nothing`, async ({ page }) => {
      const asked: string[] = [];
      const problems: string[] = [];
      page.on('request', (request) => asked.push(`${request.resourceType()} ${new URL(request.url()).pathname}`));
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expect(page).toHaveTitle(title);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.getByText(line)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0); // no join window
      await page.evaluate(() => document.fonts.ready);
      await page.waitForLoadState('networkidle');
      expect(asked.filter((request) => !/^(document|font|image|other) /.test(request) || /\/api\//.test(request))).toEqual([]);
      // In the app's own typefaces, not the fallbacks.
      expect(await page.evaluate(() => ['600 32px "Source Serif 4 Variable"', '400 17px "Source Sans 3 Variable"'].every((font) => document.fonts.check(font)))).toBe(true);
      expect(await page.locator('header img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
      expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);
      expect(problems).toEqual([]);
    });

    test(`${path} fits every screen and meets WCAG 2.2 AA, light and dark`, async ({ page }) => {
      await page.goto(path);
      const asOpened = page.viewportSize()!;
      for (const size of [{ width: 320, height: 568 }, { width: 844, height: 390 }, asOpened]) {
        await page.setViewportSize(size);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(wide, `sideways scroll at ${size.width}`).toBeLessThanOrEqual(0);
        // Held sideways, a phone still shows the page: the turn-upright notice is the app's.
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      }
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), `axe, ${colorScheme}`).toEqual([]);
      }
    });
  }

  test('from a page into the app and back: Play opens Home with the welcome, and a game’s own button opens that game', async ({ page }) => {
    await page.goto('/about');
    await page.getByRole('navigation', { name: 'EarthQuiz pages' }).getByRole('link', { name: 'How to play' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to play EarthQuiz');
    await page.getByRole('navigation', { name: 'Games' }).getByRole('link', { name: 'Silhouette' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Silhouette' })).toBeInViewport();
    await page.getByRole('link', { name: 'Play Silhouette' }).click();
    await expect(page).toHaveURL(/\/#\/silhouette\/world$/);
    // Someone new meets the welcome first, as from any link (WM, 10 Dec 2026).
    await expect(page.getByRole('dialog', { name: /Welcome to EarthQuiz/ })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('How to play EarthQuiz');
    await page.locator('header').getByRole('link', { name: 'Play' }).click();
    await expect(page.getByRole('dialog', { name: /Welcome to EarthQuiz/ })).toBeVisible();
  });
});

test.describe('public pages, with scripts off', () => {
  test.use({ javaScriptEnabled: false });

  test('every page reads in full, and the home page’s own words lead to each', async ({ page }) => {
    for (const { path, heading, line } of PAGES) {
      await page.goto('/');
      await page.locator(`.site-about a[href="${path}"]`).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.getByText(line)).toBeVisible();
    }
  });
});
