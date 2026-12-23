// "A new version is ready" on Play (src/app/appUpdate.ts). Serves the built app from a server of its own, which then
// publishes a "new version": the same files, with a mark in index.html and a new revision of it in sw.js.
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, Page, test as base } from './fixtures';

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml',
};

type Site = { url: string; publish: (news?: string) => void };
const test = base.extend<{ site: Site }>({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, provide) => {
    let version = 1;
    let news = '';
    const server = http.createServer((request, response) => {
      const name = new URL(request.url ?? '/', 'http://localhost').pathname;
      const file = path.join('dist', path.normalize(name === '/' ? '/index.html' : name));
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
      }
      let body: string | Buffer = fs.readFileSync(file);
      if (name === '/' || name === '/index.html') body = body.toString().replace('<head>', `<head><meta name="test-version" content="${version}">`);
      if (name === '/sw.js') body = body.toString().replace(/(url:"(?:index\.html|whats-new\.json)",revision:")/g, `$1v${version}-`);
      if (name === '/whats-new.json' && version > 1 && news) body = JSON.stringify({ line: news });
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    await provide({
      url: `http://localhost:${(server.address() as AddressInfo).port}`,
      publish: (line = '') => {
        version += 1;
        news = line;
      },
    });
    server.closeAllConnections();
    server.close();
  },
});
test.use({ serviceWorkers: 'allow' });

const notice = (page: Page) => page.locator('.update-notice');
const version = (page: Page) => page.locator('meta[name="test-version"]').getAttribute('content');
/** Opens the app as a returning player: the copy is stored and in charge of the page. */
const open = async (page: Page, site: Site): Promise<void> => {
  await page.goto(`${site.url}/#/`);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
};
/** What the app does when the player comes back to the tab, without its once-a-minute limit. */
const look = (page: Page) => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()).then(() => undefined));

/** The player leaves the tab for this long, then comes back (with page.clock installed). */
const leaveFor = async (page: Page, time: string): Promise<void> => {
  const show = (state: string) =>
    page.evaluate((value) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await show('hidden');
  await page.clock.fastForward(time);
  await show('visible');
};

test.describe('a new version', () => {
  test('is offered on Play once stored, moves nothing, and Update opens it', async ({ page, site }) => {
    await open(page, site);
    await expect(notice(page)).toHaveCount(0);
    const globe = page.locator('nav.mode-tiles'); // the list of games; the globe was here until 22 Dec 2026
    await expect(globe.locator('.mode-tile').first()).toBeVisible();
    const before = await globe.boundingBox();
    // The notice's empty holder takes no room: the list starts where its section does.
    expect(before!.y).toBe((await page.locator('.games-stage').boundingBox())!.y);
    site.publish('Forty-five characters is as long as it may be');
    await look(page);
    await expect(notice(page)).toContainText('A new version is ready');
    await expect(notice(page)).toContainText('Forty-five characters is as long as it may be');
    expect(await globe.boundingBox()).toEqual(before);
    const box = (await notice(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(before!.x);
    expect(box.x + box.width).toBeLessThanOrEqual(before!.x + before!.width);
    expect(box.y).toBeGreaterThanOrEqual(before!.y);
    expect(box.height).toBeLessThan(90);
    const later = (await page.getByRole('button', { name: 'Later' }).boundingBox())!;
    const update = (await page.getByRole('button', { name: 'Update' }).boundingBox())!;
    expect(later.x).toBeLessThan(update.x);
    expect(Math.min(later.height, update.height)).toBeGreaterThanOrEqual(44);
    expect(await version(page)).toBe('1');
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test('is offered on Home too, over the top of the globe, and Update comes back to Home (WM, 22 Dec 2026)', async ({ page, site }) => {
    await open(page, site);
    await page.getByRole('link', { name: 'EarthQuiz, Home' }).click();
    const globe = page.locator('.front-stage .hero-globe-box');
    // Once the globe has taken its size (it measures the room it has).
    await expect
      .poll(async () => {
        const first = await globe.boundingBox();
        await page.waitForTimeout(200);
        const second = await globe.boundingBox();
        return Boolean(first && second && first.width > 240 && JSON.stringify(first) === JSON.stringify(second));
      })
      .toBe(true);
    const before = await globe.boundingBox();
    site.publish('A new globe');
    await look(page);
    await expect(notice(page)).toContainText('A new version is ready');
    expect(await globe.boundingBox(), 'the notice moves nothing').toEqual(before);
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(page).toHaveURL(/#\/home$/);
    await expect(globe).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test('is looked for when the player comes back to the tab, and Later puts it away for an hour', async ({ page, site }) => {
    await page.clock.install();
    await open(page, site);
    site.publish();
    await leaveFor(page, '02:00');
    // The same line as this version's: nothing to add.
    await expect(notice(page).locator('p')).toHaveText('A new version is ready');
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(notice(page)).toHaveCount(0);
    await leaveFor(page, '05:00');
    await page.reload();
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(notice(page)).toHaveCount(0);
    expect(await version(page)).toBe('1');
    await leaveFor(page, '01:00:00');
    await expect(notice(page)).toBeVisible();
    expect(await version(page)).toBe('1');
  });

  test('if ignored, opens by itself when the player comes back, on the same screen, but not after a glance away', async ({ page, site }) => {
    await page.clock.install();
    await open(page, site);
    site.publish();
    await look(page);
    await expect(notice(page)).toBeVisible();
    await page.goto(`${site.url}/#/learn/world`);
    await leaveFor(page, '00:20');
    await page.waitForTimeout(1000);
    expect(await version(page)).toBe('1');
    await leaveFor(page, '02:00');
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    expect(new URL(page.url()).hash).toBe('#/learn/world');
  });

  test('if ignored, opens by itself on a refresh', async ({ page, site }) => {
    await open(page, site);
    site.publish();
    await look(page);
    await expect(notice(page)).toBeVisible();
    await page.reload();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(notice(page)).toHaveCount(0);
  });

  test('never opens by itself during a round, or over something typed', async ({ page, site }) => {
    await page.clock.install();
    await open(page, site);
    site.publish();
    await look(page);
    await expect(notice(page)).toBeVisible();
    await page.goto(`${site.url}/#/silhouette/world/play`);
    await expect(page.locator('html')).toHaveAttribute('data-in-round', 'true');
    await leaveFor(page, '02:00');
    await page.waitForTimeout(1000);
    expect(await version(page)).toBe('1');
    await page.goto(`${site.url}/#/learn/world`);
    const search = page.locator('main input').first();
    await search.fill('San');
    await leaveFor(page, '02:00');
    await page.waitForTimeout(1000);
    expect(await version(page)).toBe('1');
    await expect(search).toHaveValue('San');
  });

  test('is offered on a first visit too, when the copy isn’t yet in charge of the page', async ({ page, site }) => {
    await page.goto(`${site.url}/#/`);
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    site.publish();
    await look(page);
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
  });

  test('waits for a round in another tab, and then updates that tab as well', async ({ page, context, site }) => {
    await open(page, site);
    const other = await context.newPage();
    await other.goto(`${site.url}/#/silhouette/world/play`);
    await expect(other.locator('html')).toHaveAttribute('data-in-round', 'true');
    site.publish();
    await look(page);
    await page.getByRole('button', { name: 'Update' }).click();
    await expect(notice(page)).toContainText('Finish or close the game in your other tab first');
    expect(await version(page)).toBe('1');
    await expect(other.locator('html')).toHaveAttribute('data-in-round', 'true');
    // Never shown over a round.
    await expect(notice(other)).toHaveCount(0);

    await other.goto(`${site.url}/#/learn/world`);
    await expect(other.locator('html')).not.toHaveAttribute('data-in-round', 'true');
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect.poll(() => version(other).catch(() => null)).toBe('2');
  });

  test('Update needs no connection', async ({ page, context, site }) => {
    await open(page, site);
    site.publish();
    await look(page);
    await expect(notice(page)).toBeVisible();
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
  });
});
