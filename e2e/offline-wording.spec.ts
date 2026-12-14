// Offline without the stored copy (docs/OFFLINE-PLAN.md, PR 3): before the service worker has stored the app,
// in private browsing, or after the kill switch. Service workers are blocked here (playwright.config.ts), so
// every file comes from the network, as for those players. EarthQuiz must say what's wrong, never reload into
// the browser's "not connected" page, and never leave a blank screen.
import { expect, Page, test } from './fixtures';

const countLoads = (page: Page): { value: number } => {
  const loads = { value: 0 };
  page.on('load', () => (loads.value += 1));
  return loads;
};

test.describe('offline, before the app is stored', () => {
  test('a screen that can’t load says you’re offline, never reloads, and offers Reload once reconnected', async ({ page, context }) => {
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    const loads = countLoads(page);
    await context.setOffline(true);
    await page.locator('nav.tab-bar a', { hasText: 'Learn' }).click();
    await expect(page.getByRole('heading', { name: 'You’re offline' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('This screen isn’t stored on this device yet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reload' })).toHaveCount(0);
    await expect(page.locator('nav.tab-bar')).toBeVisible();
    await page.waitForTimeout(1500);
    expect(loads.value).toBe(0); // no reload into the browser's error page

    await context.setOffline(false);
    await expect(page.getByRole('heading', { name: 'You’re back online' })).toBeVisible();
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible({ timeout: 20_000 });
  });

  test('maps that can’t load say you’re offline, with Try again', async ({ page, context }) => {
    // Online: the game's code and World's maps. China's maps load only when China is first chosen.
    await page.goto('/#/classic/world');
    await expect(page.locator('.round-bar')).toBeVisible({ timeout: 20_000 });
    await context.setOffline(true);
    await page.goto('/#/classic/china');
    await expect(page.getByRole('heading', { name: 'Couldn’t load the maps' })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('You’re offline, and these maps aren’t stored on this device yet.')).toBeVisible();
    await expect(page.getByText('Geo Fusion Quiz')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();

    await context.setOffline(false);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: 'Couldn’t load the maps' })).toHaveCount(0, { timeout: 20_000 });
  });
});

test.describe('offline: the beta’s screens', () => {
  test('boards and a league say they couldn’t reach EarthQuiz, in place', async ({ page, context }) => {
    // Online first, so the screens' code is here (offline without it is the first test's case).
    await page.goto('/#/boards/world');
    await expect(page.locator('main h1').first()).toBeVisible({ timeout: 20_000 });
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    // The real failure, not the fixture's answers.
    await context.unroute('**/api/**');
    await context.setOffline(true);
    // #/boards opens Results while the public boards are hidden: its leagues card must say it couldn't load
    // them, not look as if the tester has none.
    for (const hash of ['#/boards/world', '#/results/world', '#/league/world/ABCDEF']) {
      // In the page, as the app's own links do (WebKit's page.goto fails offline on the address already open).
      await page.evaluate((h) => (window.location.hash = h), hash);
      await expect(page.getByText('Couldn’t reach EarthQuiz. Check your connection and try again.').first()).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('nav.tab-bar')).toBeVisible();
      await expect(page.getByRole('heading', { name: /didn.t load|offline/i })).toHaveCount(0);
    }
  });
});
