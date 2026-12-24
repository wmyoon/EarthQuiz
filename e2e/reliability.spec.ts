// Reliability (Wave 2): a deploy while a tab is open (B1) and progress that can't be saved (B6).
// Relative URLs only (baseURL from the config).
import { expect, Page, test } from './fixtures';

const LEARN_CHUNK = /\/assets\/Learn-[\w-]+\.js$/;

/** Answers a screen's code file the way Cloudflare Pages does after a deploy removed it: index.html, 200, text/html. */
const serveIndexFor = async (page: Page, pattern: RegExp, times?: number): Promise<void> => {
  const html = await (await page.request.get('/')).text();
  // A request dropped by the reload (or still open as the test ends) can't be answered: ignored, not a failure.
  await page.route(pattern, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: html }).catch(() => undefined), times ? { times } : undefined);
};

const countLoads = (page: Page): { value: number } => {
  const loads = { value: 0 };
  page.on('load', () => (loads.value += 1));
  return loads;
};

test.describe('a screen file missing after a deploy', () => {
  test('reloads once, then shows the screen (never a blank page)', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    const loads = countLoads(page);
    await serveIndexFor(page, LEARN_CHUNK, 1); // the old file is gone once; after a reload the new one loads
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page).toHaveURL(/#\/learn/);
    await expect.poll(() => loads.value, { timeout: 20_000 }).toBe(1);
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /this screen didn.t load/i })).toHaveCount(0);
    await expect(page.locator('nav.tab-bar')).toBeVisible();
    expect(loads.value).toBe(1);
  });

  test('if reloading doesn\'t help, shows a Reload button and keeps the tab bar', async ({ page }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    const loads = countLoads(page);
    await serveIndexFor(page, LEARN_CHUNK); // still missing after the reload
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('heading', { name: /this screen didn.t load/i })).toBeVisible();
    await expect(page.locator('nav.tab-bar')).toBeVisible();
    expect(loads.value).toBe(1); // one automatic reload, no loop
    // The tab bar still works: Play goes back to Home.
    await page.locator('nav.tab-bar a', { hasText: 'Games' }).click();
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(loads.value).toBe(1);
  });
});

test('progress that can\'t be saved shows one note, once', async ({ page }) => {
  await page.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (this === window.localStorage) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return setItem.call(this, key, value);
    };
  });
  await page.goto('/#/');
  await expect(page.locator('nav.mode-tiles')).toBeVisible();
  const note = page.getByRole('status').filter({ hasText: 'Progress couldn’t be saved on this device.' });
  await expect(note).toHaveCount(1);
  // More failing saves (the sound switch saves a setting) don't add or repeat the note.
  await page.getByRole('link', { name: 'Settings' }).click();
  const sound = (name: string) => page.getByRole('group', { name: 'Sound' }).getByRole('button', { name });
  await sound('Off').click();
  await expect(sound('Off')).toHaveAttribute('aria-pressed', 'true'); // still works for this visit
  await sound('On').click();
  await expect(note).toHaveCount(1);
  await note.getByRole('button', { name: 'Dismiss' }).click();
  await expect(note).toHaveCount(0);
  await sound('Off').click();
  await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
  await page.locator('nav.tab-bar a', { hasText: 'Games' }).click();
  await expect(page.locator('nav.mode-tiles')).toBeVisible();
  await expect(note).toHaveCount(0);
});
