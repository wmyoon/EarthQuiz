// The public pages (src/pages: the quizzes, the places, About, How to play) as the built site serves them, to someone who
// has never been here: readable with scripts off, light, on any screen, and a way into the app. Their words are checked by
// scripts/tests/pages.test.ts and places.test.ts; that the offline copy leaves them alone, by offline.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import { expect, mutedTest as test, test as playerTest } from './fixtures';

/** One of each kind: every page in the site map is asked for below. A place's page is reached from a list. */
const PAGES: Array<{ path: string; from?: string; title: string; heading: string; line: string | RegExp }> = [
  { path: '/europe', title: 'Europe map quiz: find the countries · EarthQuiz', heading: 'Europe map quiz', line: /^EarthQuiz asks about \d+ countries and territories in Europe\./ },
  { path: '/china', title: 'China provinces quiz: map, outlines and names · EarthQuiz', heading: 'China provinces quiz', line: '广西壮族自治区' },
  { path: '/china-characters', title: 'Chinese province characters (简称) quiz · EarthQuiz', heading: 'Chinese province characters quiz', line: 'You see them on number plates' },
  { path: '/country-outlines', title: 'Country outline quiz: name it by its shape · EarthQuiz', heading: 'Country outline quiz', line: 'Try these six.' },
  { path: '/world/capitals', title: 'Capitals of the world, A to Z · EarthQuiz', heading: 'Capitals of the world', line: 'Where more than one capital is given' },
  { path: '/china/population', title: 'China’s provinces by population, 2025 · EarthQuiz', heading: 'China’s provinces by population', line: 'Guangdong has the most people' },
  { path: '/world/france', from: '/world/capitals', title: 'Where is France? Map and capital · EarthQuiz', heading: 'Where is France?', line: 'France is in Europe. Its capital is Paris.' },
  { path: '/china/inner-mongolia', from: '/china', title: 'Where is Inner Mongolia (内蒙古)? Map and capital · EarthQuiz', heading: 'Where is Inner Mongolia?', line: 'is an autonomous region in the north of China.' },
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
      // The name at the top is a drawing (ui/Wordmark.tsx), and still a link with the name.
      expect((await page.getByRole('link', { name: 'EarthQuiz', exact: true }).locator('.wordmark').boundingBox())!.width).toBeGreaterThan(100);
      expect(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length)).toBe(0);
      expect(problems).toEqual([]);
    });

    test(`${path} fits every screen and meets WCAG 2.2 AA, light and dark`, async ({ page }) => {
      await page.goto(path);
      const asOpened = page.viewportSize()!;
      for (const size of [{ width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1280, height: 900 }, asOpened]) {
        await page.setViewportSize(size);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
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

  test('every page in the site map is there, and neither it nor its tables scroll sideways on the smallest phone', async ({ page, request }) => {
    const siteMap = await (await request.get('/sitemap.xml')).text();
    const paths = [...siteMap.matchAll(/<loc>https:\/\/earthquiz\.org(\/[^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(paths).toEqual(expect.arrayContaining(PAGES.map(({ path }) => path)));
    // The places' pages are alike: each is fetched, and the ones with the longest names are opened too.
    const places = paths.filter((path) => /^\/\w+\/(?!(capitals|population|area)$)/.test(path));
    expect(places.length).toBeGreaterThan(200);
    for (const path of places) {
      expect(await (await request.get(path)).text(), path).toContain(`<link rel="canonical" href="https://earthquiz.org${path}"/>`);
    }
    const long = [...places].sort((a, b) => b.length - a.length).slice(0, 8);
    await page.setViewportSize({ width: 320, height: 568 });
    for (const path of paths.filter((path) => !places.includes(path) || long.includes(path))) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.getByRole('heading', { level: 1 }), path).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const over = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.page-table')].map((box) => box.scrollWidth - box.clientWidth));
      expect(Math.max(...over), `${path}: sideways scroll`).toBeLessThanOrEqual(0);
    }
  });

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

playerTest('a place’s page opens its card in Learn, and Pinpoint for its region at a level that asks about it', async ({ page }) => {
  await page.goto('/world/fiji');
  await page.getByRole('link', { name: 'Open the map' }).click();
  await expect(page).toHaveURL(/\/#\/learn\/world\/FJI$/);
  await expect(page.getByRole('heading', { level: 2, name: /^Fiji/ })).toBeVisible();
  await page.goBack();
  await page.getByRole('link', { name: 'Play Pinpoint' }).click();
  // Fiji isn't asked at Easy: the first that asks it is Normal (`hard` in the address, as it always was).
  await expect(page).toHaveURL(/\/#\/pinpoint\/world\/hard\/oceania$/);
  await expect(page.getByRole('button', { name: 'Normal', exact: true })).toHaveAttribute('aria-pressed', 'true');
  // The window names the region, and its counts are the region's own.
  await expect(page.getByRole('dialog', { name: 'Pinpoint Find countries in Oceania' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Normal', exact: true })).toHaveAccessibleDescription('All 19 countries and territories.');
});

playerTest('a region’s page opens its games for that region', async ({ page }) => {
  await page.goto('/oceania');
  await page.getByRole('link', { name: 'Play Pinpoint' }).click();
  await expect(page).toHaveURL(/\/#\/pinpoint\/world\/easy\/oceania$/);
  await expect(page.getByRole('dialog', { name: 'Pinpoint Find countries in Oceania' })).toBeVisible();
  // Hard, with no borders, isn't offered: only Papua New Guinea is joined to another country (WM, 24 Dec 2026).
  // The region is on its row, where it can be changed (WM, 30 Dec 2026).
  await expect(page.getByRole('dialog').getByRole('button')).toHaveText(['Easy', 'Normal', 'Region Oceania▾', 'Play']);
  await page.goBack();
  await page.getByRole('link', { name: 'Play Quick Pick' }).click();
  await expect(page).toHaveURL(/\/#\/choice\/world\/oceania$/);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByText('1/4', { exact: true })).toBeVisible(); // Oceania's round is four questions; the whole world's is ten
});

test.describe('public pages, with scripts off', () => {
  test.use({ javaScriptEnabled: false });

  test('every page reads in full, and the home page’s own words lead to each, or to a list that does', async ({ page }) => {
    for (const { path, from, heading, line } of PAGES) {
      await page.goto('/#/');
      await page.locator(`.site-about a[href="${from ?? path}"]`).click();
      if (from) await page.locator(`.page-table a[href="${path}"]`).click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
      await expect(page.getByText(line)).toBeVisible();
    }
  });

  test('Country outlines keeps its answers until they’re asked for', async ({ page }) => {
    await page.goto('/country-outlines');
    await expect(page.getByRole('img', { name: 'Outline 6' })).toBeVisible();
    await expect(page.getByText('Iceland')).toBeHidden();
    await page.getByText('Answers', { exact: true }).click();
    await expect(page.getByText('Iceland')).toBeVisible();
  });
});
