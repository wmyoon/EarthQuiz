// Leaving EarthQuiz while its files are still loading. Leaving cancels them, and Safari reports that just like
// a file missing after a deploy (B1), for which the page reloads itself: that reload must not stop the tab from
// leaving. Every screen file is held back here, so some are always still loading when the tab leaves.
// GitHub's checks have no WebKit project: run this one on a Mac with `--project=phone-webkit`.
import { expect, Page, test } from './fixtures';

/** The first screen's own files arrive; the ones it loads afterwards (the globe, the round screens) never do. */
const HELD = /\/assets\/(HeroGlobe3D|App|Learn)-[\w-]+\.js$/;
const ELSEWHERE = 'https://elsewhere.example/';

const holdScreenFiles = async (page: Page): Promise<{ asked: string[] }> => {
  const held = { asked: [] as string[] };
  await page.route(HELD, (route) => void held.asked.push(route.request().url()));
  return held;
};

/** Opens Learn until one of its files is asked for. Not until `load`: the files held back can hold that up for good. */
const openStillLoading = async (page: Page, held: { asked: string[] }): Promise<void> => {
  await page.goto('/#/learn/world', { waitUntil: 'commit' });
  await expect.poll(() => held.asked.length).toBeGreaterThan(0);
};

/** Another site, which takes `ms` to answer. */
const elsewhere = (page: Page, ms: number): Promise<unknown> =>
  page.route(`${ELSEWHERE}**`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Elsewhere</title><p>Somewhere else</p>' }).catch(() => undefined);
  });

/** Times the app's own page has loaded. */
const countLoads = (page: Page): { value: number } => {
  const loads = { value: 0 };
  page.on('domcontentloaded', (loaded) => {
    if (!loaded.url().startsWith(ELSEWHERE)) loads.value += 1;
  });
  return loads;
};

test.describe('leaving while files are still loading', () => {
  // A quick site, and one that takes longer than the app waits before it gives up on a file.
  for (const ms of [0, 7000]) {
    test(`goes to the other site, which answers after ${ms} ms, and never reloads EarthQuiz instead`, async ({ page }) => {
      const held = await holdScreenFiles(page);
      await elsewhere(page, ms);
      const loads = countLoads(page);
      await openStillLoading(page, held);
      await page.goto(ELSEWHERE); // as from the address bar or a bookmark
      await expect(page.getByText('Somewhere else')).toBeVisible();
      await page.waitForTimeout(1000);
      expect(page.url()).toBe(ELSEWHERE);
      expect(loads.value).toBe(1);
    });
  }

  test('Back leaves too', async ({ page }) => {
    await elsewhere(page, 0);
    await page.goto(ELSEWHERE);
    const held = await holdScreenFiles(page);
    const loads = countLoads(page);
    await openStillLoading(page, held);
    await page.goBack();
    await expect(page.getByText('Somewhere else')).toBeVisible();
    await page.waitForTimeout(1000);
    expect(page.url()).toBe(ELSEWHERE);
    expect(loads.value).toBe(1);
  });
});

const LEARN = /\/assets\/Learn-[\w-]+\.js$/;

test.describe('staying', () => {
  // As Cloudflare Pages answers now (public/404.html). Safari's error is then the same as for a file cut off.
  test('a file the server says is not found reloads EarthQuiz once, then shows the screen', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    const loads = countLoads(page);
    await page.route(LEARN, (route) => (loads.value ? route.continue() : route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' })));
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible({ timeout: 20_000 });
    expect(loads.value).toBe(1);
  });

  test('a file that stays not found: one reload, then the message, never a loop', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    const loads = countLoads(page);
    await page.route(LEARN, (route) => route.fulfill({ status: 404, contentType: 'text/html', body: 'Not found' }));
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page.getByRole('heading', { name: /this screen didn.t load/i })).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(2000);
    expect(loads.value).toBe(1);
  });

  test('a file cut off, but not missing: never an endless Loading…, the message and its Reload button', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    await page.route(LEARN, (route) => (route.request().method() === 'HEAD' ? route.continue() : route.abort()));
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page.getByRole('heading', { name: /this screen didn.t load/i })).toBeVisible({ timeout: 20_000 });
    await page.unroute(LEARN);
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible({ timeout: 20_000 });
  });
});
