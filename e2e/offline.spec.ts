// Offline (docs/OFFLINE-PLAN.md, PR 2): after one visit online, the service worker has a copy of the app and
// both scopes' data, so EarthQuiz opens, reloads and plays with no connection.
//
// The other specs, but update.spec.ts, block service workers (playwright.config.ts), so their routed /api and
// /data answers are never bypassed by a cached copy. This one allows them.
import { expect, Page, test } from './fixtures';

test.use({ serviceWorkers: 'allow' });

/** Waits until the worker is active, which is once every precached file has been stored. */
const waitForOfflineCopy = async (page: Page): Promise<void> => {
  await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return registration.active?.state;
  });
};

const tile = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) }).first();

test.describe('offline', () => {
  test('after one visit, EarthQuiz reloads and opens every screen with no connection', async ({ page, context }) => {
    await page.goto('/#/');
    await expect(tile(page, 'Free Practice')).toBeVisible();
    await waitForOfflineCopy(page);

    // Anything but the beta's API that fails offline is a file missing from the copy.
    const failed: string[] = [];
    page.on('requestfailed', (request) => {
      if (!new URL(request.url()).pathname.startsWith('/api/')) failed.push(request.url());
    });

    await context.setOffline(true);
    await page.reload();
    await expect(tile(page, 'Free Practice')).toBeVisible();
    // Served by the worker, not the browser's own cache.
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    // A game starts (World data, the question screens' code).
    await tile(page, 'Free Practice').click();
    const intro = page.getByRole('dialog', { name: 'Practise the Daily' });
    await intro.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(intro).toBeHidden();
    await expect(page.locator('.round-bar')).toBeVisible();

    // Every other screen, each its own lazily loaded file, in both scopes (China's data too).
    // Settings and About too: About is the app's own page now, where the site's needed a connection (WM, 26 Dec 2026).
    for (const hash of ['#/china', '#/learn/world', '#/learn/china/tables', '#/passport/world', '#/results/world', '#/silhouette/china', '#/bigger/world', '#/settings/world', '#/about/world']) {
      await page.goto(`/${hash}`);
      // Loaded: the loading placeholder has gone and one screen is showing.
      await expect(page.locator('main.screen-loading')).toHaveCount(0);
      await expect(page.locator('main')).toHaveCount(1);
      await expect(page.locator('main h1').first()).toBeVisible();
      await expect(page.getByText('This screen didn’t load')).toHaveCount(0);
    }
    // The World's outlines, from the one file that has them all.
    await page.goto('/#/silhouette/world/play');
    await expect(page.locator('.outline-preview svg > path').first()).toHaveAttribute('d', /^M/);
    await page.goto('/#/china');
    await expect(tile(page, 'Characters')).toBeVisible();

    expect(failed).toEqual([]);
  });

  test('on the first visit a game goes on once the copy is stored, though the worker isn’t in charge of the page yet', async ({ page, context }) => {
    await page.goto('/#/silhouette/world/play');
    const shape = page.locator('.outline-preview svg > path').last();
    await expect(shape).toHaveAttribute('d', /^M/);
    await waitForOfflineCopy(page);
    await context.setOffline(true);
    for (let left = 5; left > 0; left -= 1) {
      await page.getByRole('button', { name: 'Give up' }).click();
      await page.getByRole('button', { name: 'Give up?', exact: true }).click();
      await page.getByRole('button', { name: left > 1 ? 'Next outline →' : 'See results' }).click();
    }
    await page.waitForTimeout(400); // in See results' place: a second tap there at once is dropped (double-tap.spec.ts)
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(shape).toHaveAttribute('d', /^M/);
    expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(false);
  });

  test('the copy has every file a player can open, and not the full-resolution registries', async ({ page, request }) => {
    await page.goto('/#/');
    await waitForOfflineCopy(page);
    const sw = await (await request.get('/sw.js')).text();
    const urls = [...sw.matchAll(/url:"([^"]+)"/g)].map((match) => match[1]);
    for (const file of ['index.html', 'manifest.webmanifest', 'data/country-registry.min.json', 'data/prc-province-registry.min.json', 'data/world-globe.json', 'data/china-facts.json', 'data/outlines.json']) {
      expect(urls, file).toContain(file);
    }
    expect(urls.filter((url) => /registry\.json$|og-image|_routes|_headers/.test(url))).toEqual([]);
    // data/outlines.json has the 212 outlines in one file: the copy needs none of the single ones.
    expect(urls.filter((url) => url.startsWith('data/outlines/'))).toEqual([]);
    // One page: the app. The public pages (src/pages) and the not-found page stay on the network.
    expect(urls.filter((url) => url.endsWith('.html'))).toEqual(['index.html']);
    // Every lazily loaded screen and the land worker: all of assets/ is on the list.
    expect(urls.filter((url) => url.startsWith('assets/')).length).toBeGreaterThan(50);
    // The size a first visit stores (uncompressed; about 2.3 MB gzipped today). A jump means something big crept in.
    let bytes = 0;
    for (const url of urls) bytes += (await (await request.get(`/${url}`)).body()).length;
    expect(bytes).toBeLessThan(7 * 1024 * 1024);
  });

  test('the worker leaves the beta API alone: offline, it fails as before and is never cached', async ({ page, context }) => {
    await page.goto('/#/');
    await waitForOfflineCopy(page);
    await page.reload(); // now controlled by the worker
    const names = await page.evaluate(async () => (await caches.keys()).join(','));
    const cached = await page.evaluate(async (keys) => {
      const all: string[] = [];
      for (const key of keys.split(',').filter(Boolean)) all.push(...(await (await caches.open(key)).keys()).map((r) => new URL(r.url).pathname));
      return all;
    }, names);
    expect(cached.filter((path) => path.startsWith('/api/'))).toEqual([]);
    await context.setOffline(true);
    await context.unroute('**/api/**');
    const status = await page.evaluate(async () => {
      try {
        return (await fetch('/api/beta/me', { cache: 'no-store' })).status;
      } catch {
        return 'failed';
      }
    });
    expect(status).toBe('failed');
  });

  test('the worker leaves the files written for crawlers alone: their addresses open as themselves, not as the app', async ({ page, context }) => {
    await page.goto('/#/');
    await waitForOfflineCopy(page);
    // In a tab of their own, which the worker answers too: leaving the app while its files are still loading can
    // make it reload in Safari instead (src/ui/Recovery.tsx), and that isn't what this checks.
    const tab = await context.newPage();
    for (const [path, line] of [
      ['/robots.txt', 'User-Agent: *'],
      ['/sitemap.xml', '<urlset'],
      ['/llms.txt', '# EarthQuiz'],
    ]) {
      const response = await tab.goto(path);
      expect(response?.headers()['content-type'], path).not.toMatch(/html/);
      expect(await response?.text(), path).toContain(line);
    }
  });

  test('the worker leaves the public pages alone: their addresses open as themselves, not as the app', async ({ page, context }) => {
    await page.goto('/#/');
    await waitForOfflineCopy(page);
    const tab = await context.newPage(); // a tab of its own, as above
    for (const [path, heading] of [
      ['/about', 'About EarthQuiz'],
      ['/how-to-play', 'How to play EarthQuiz'],
      ['/about?utm_source=somewhere', 'About EarthQuiz'],
      ['/world', 'Countries of the world quiz'],
      ['/world/france', 'Where is France?'],
      ['/about', 'About EarthQuiz'],
    ]) {
      await tab.goto(path);
      await expect(tab.getByRole('heading', { level: 1 }), path).toHaveText(heading);
    }
    // And back to the app, which the worker does answer. The link is to the bare address: with no Daily finished
    // on this phone, that opens on Home (src/app/frontDoor.ts).
    await tab.getByRole('link', { name: 'Play EarthQuiz' }).click();
    await expect(tab.getByRole('heading', { name: /^Home/ })).toBeVisible();
    expect(await tab.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  });
});
