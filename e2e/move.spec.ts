// Geofusion → EarthQuiz (docs/RENAME-EARTHQUIZ.md, section 5): the old address hands progress to the new
// one. Both addresses are served from the local build (page.route), so each has its own localStorage,
// as in a real browser.
import type { BrowserContext } from '@playwright/test';
import { expect, test } from './fixtures';

const OLD = 'https://geofusion.pages.dev';
const NEW = 'https://earthquiz.org';

const serveBoth = async (context: BrowserContext, base: string): Promise<void> => {
  for (const origin of [OLD, NEW]) {
    await context.route(`${origin}/**`, async (route) => {
      const url = new URL(route.request().url());
      // A request the page dropped meanwhile (the move redirects at once) or one still open as the test ends
      // throws "Fetch response has been disposed" / "Test ended": nothing to answer then, so not a failure.
      try {
        const response = await route.fetch({ url: `${base}${url.pathname}${url.search}` });
        await route.fulfill({ response });
      } catch {
        // dropped
      }
    });
  }
};

/** A store with some play, written on `host` only. */
const seed = async (context: BrowserContext, host: string, xp: number): Promise<void> => {
  await context.addInitScript(
    ({ host, xp }) => {
      // A flag, not getItem('geofusion-v3'): on the beta branches the shared fixture answers that for an empty store.
      if (window.location.host !== host || localStorage.getItem('test-seeded')) return;
      localStorage.setItem('test-seeded', '1');
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: { roundsPlayed: 3 }, china: {} }, xp, xpCurve: 2 }),
      );
    },
    { host, xp },
  );
};

test.describe('move to earthquiz.org', () => {
  test('progress moves in one tap; the address is cleaned; the old address then just forwards', async ({ page, context }, info) => {
    await serveBoth(context, info.project.use.baseURL!);
    await seed(context, 'geofusion.pages.dev', 3500);
    await page.goto(`${OLD}/`);
    await expect(page.getByRole('heading', { name: 'Geofusion is now EarthQuiz' })).toBeVisible();
    await expect(page.getByText(/\(level \d+\)/)).toBeVisible();
    await page.screenshot({ path: `docs/screenshots/earthquiz/${info.project.name}-move-old-address.png` });
    await page.getByRole('button', { name: 'Move my progress to earthquiz.org' }).click();
    await expect(page.getByRole('status')).toContainText(/Your progress moved from Geofusion: level \d+\./);
    expect(page.url()).toBe(`${NEW}/#/`);
    // The level curve differs between branches, so the stored XP is what's checked exactly.
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).xp)).toBe(3500);
    await expect(page.getByRole('link', { name: 'EarthQuiz, Play' })).toBeVisible();
    await page.screenshot({ path: `docs/screenshots/earthquiz/${info.project.name}-move-arrived.png` });

    // Back on the old address, a shared link goes straight to the same screen on the new one. The move's own
    // last step (cleaning the address) can still be landing: let it settle, and try again if it cut in.
    await page.waitForLoadState('networkidle');
    await page.goto(`${OLD}/#/learn/world`).catch(() => page.goto(`${OLD}/#/learn/world`));
    await page.waitForURL(`${NEW}/#/learn/world`);
  });

  test('with nothing to move, the old address forwards at once, keeping the link', async ({ page, context }, info) => {
    await serveBoth(context, info.project.use.baseURL!);
    await page.goto(`${OLD}/#/passport/world`);
    await page.waitForURL(`${NEW}/#/passport/world`);
  });

  test('a browser that already has EarthQuiz progress is asked first, and Keep keeps it', async ({ page, context }, info) => {
    await serveBoth(context, info.project.use.baseURL!);
    await seed(context, 'geofusion.pages.dev', 3500);
    await seed(context, 'earthquiz.org', 400);
    await page.goto(`${OLD}/`);
    await page.getByRole('button', { name: 'Move my progress to earthquiz.org' }).click();
    const ask = page.getByRole('dialog');
    await expect(ask).toContainText(/Progress from Geofusion \(level \d+\) is ready to move in/);
    await ask.getByRole('button', { name: 'Keep this one' }).click();
    await expect(ask).toBeHidden();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).xp)).toBe(400);
  });

  test('damaged move data changes nothing and says so', async ({ page, context }, info) => {
    await serveBoth(context, info.project.use.baseURL!);
    await page.goto(`${NEW}/#move=g.not-really-gzip`);
    await expect(page.getByRole('status')).toContainText('couldn’t be moved');
    expect(page.url()).toBe(`${NEW}/#/`);
  });
});
