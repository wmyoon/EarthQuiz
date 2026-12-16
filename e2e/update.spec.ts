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

type Site = { url: string; publish: () => void };
const test = base.extend<{ site: Site }>({
  // eslint-disable-next-line no-empty-pattern
  site: async ({}, provide) => {
    let version = 1;
    const server = http.createServer((request, response) => {
      const name = new URL(request.url ?? '/', 'http://localhost').pathname;
      const file = path.join('dist', path.normalize(name === '/' ? '/index.html' : name));
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
        response.writeHead(404).end();
        return;
      }
      let body: string | Buffer = fs.readFileSync(file);
      if (name === '/' || name === '/index.html') body = body.toString().replace('<head>', `<head><meta name="test-version" content="${version}">`);
      if (name === '/sw.js') body = body.toString().replace(/(url:"index\.html",revision:")/, `$1v${version}-`);
      response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    await provide({ url: `http://localhost:${(server.address() as AddressInfo).port}`, publish: () => (version += 1) });
    server.closeAllConnections();
    server.close();
  },
});
test.use({ serviceWorkers: 'allow' });

const notice = (page: Page) => page.locator('.update-notice');
const version = (page: Page) => page.locator('meta[name="test-version"]').getAttribute('content');
/** Opens the app as a returning player: the copy is stored and in charge of the page. */
const open = async (page: Page, site: Site): Promise<void> => {
  await page.goto(`${site.url}/`);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
};
/** What the app does when the player comes back to the tab, without its once-a-minute limit. */
const look = (page: Page) => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()).then(() => undefined));

test.describe('a new version', () => {
  test('is offered on Play once stored, moves nothing, and Update opens it', async ({ page, site }) => {
    await open(page, site);
    await expect(notice(page)).toHaveCount(0);
    const globe = page.locator('.hero-globe');
    await expect(page.locator('.hero-caption')).toContainText('Tap a continent');
    const before = await globe.boundingBox();
    // The notice's empty holder takes no room: the globe starts where its section does.
    expect(before!.y).toBe((await page.locator('.play-stage').boundingBox())!.y);
    site.publish();
    await look(page);
    await expect(notice(page)).toContainText('A new version is ready');
    expect(await globe.boundingBox()).toEqual(before);
    const box = (await notice(page).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(before!.x);
    expect(box.x + box.width).toBeLessThanOrEqual(before!.x + before!.width);
    expect(box.y).toBeGreaterThan(before!.y);
    expect(box.height).toBeLessThan(90);
    const later = (await page.getByRole('button', { name: 'Later' }).boundingBox())!;
    const update = (await page.getByRole('button', { name: 'Update' }).boundingBox())!;
    expect(later.x).toBeLessThan(update.x);
    expect(Math.min(later.height, update.height)).toBeGreaterThanOrEqual(44);

    // A refresh still opens the old version; the notice is back.
    await page.reload();
    expect(await version(page)).toBe('1');
    await page.getByRole('button', { name: 'Update' }).click();
    await expect.poll(() => version(page).catch(() => null)).toBe('2');
    await expect(page.locator('.hero-globe')).toBeVisible();
    await expect(notice(page)).toHaveCount(0);
  });

  test('is looked for when the player comes back to the tab, and Later puts it away for an hour', async ({ page, site }) => {
    await page.clock.install();
    await open(page, site);
    const comeBack = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')) && undefined);
    site.publish();
    await page.clock.fastForward('02:00');
    await comeBack();
    await expect(notice(page)).toBeVisible();
    await page.getByRole('button', { name: 'Later' }).click();
    await expect(notice(page)).toHaveCount(0);
    await page.clock.fastForward('05:00');
    await comeBack();
    await expect(notice(page)).toHaveCount(0);
    await page.clock.fastForward('01:00:00');
    await comeBack();
    await expect(notice(page)).toBeVisible();
  });

  test('is offered on a first visit too, when the copy isn’t yet in charge of the page', async ({ page, site }) => {
    await page.goto(`${site.url}/`);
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
    await expect(page.locator('.hero-globe')).toBeVisible();
  });
});
