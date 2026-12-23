// Smoke tests for a deployed site, run by the deploy-staging workflow after each staging deploy:
//   BASE_URL=https://staging.geofusion.pages.dev npx playwright test --project=smoke
// (playwright.config.ts then starts no local server and sends the Cloudflare Access headers.)
// SMOKE_BADGE is the badge text to expect (default "Staging").
import { randomBytes } from 'node:crypto';
import { BETA_TERMS_VERSION } from '../src/api/contract';
import { expect, test } from './fixtures';

const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese name)$/;

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  // Cloudflare Web Analytics, injected by Cloudflare on deployed sites: not the app's to test, and its beacon
  // fails CORS here because the Access headers go with every request. Answered empty instead.
  await page.route(/cloudflareinsights\.com/, (route) => route.fulfill({ status: 204, body: '' }));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console: ${message.text()}`);
  });
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`));
});

test.afterEach(() => {
  expect(problems, 'console errors').toEqual([]);
});

test.describe('smoke', () => {
  test('@smoke Games loads with its list and the stage badge', async ({ page }) => {
    await page.goto('./#/');
    await expect(page.getByRole('link', { name: 'EarthQuiz, Home' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Games/ })).toBeVisible();
    await expect(page.locator('nav.mode-tiles .mode-tile').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.stage-badge')).toHaveText(process.env.SMOKE_BADGE ?? 'Staging');
    // The page a new player opens on is a file of its own: check that this deploy serves it.
    await page.getByRole('link', { name: 'EarthQuiz, Home' }).click();
    await expect(page.locator('.front-stage .hero-globe-box')).toBeVisible({ timeout: 30_000 });
  });

  test('@smoke a Classic question appears', async ({ page }) => {
    await page.goto('./#/classic/world/play');
    await expect(page.locator('.quiz-card h2').first()).toHaveText(DIMENSIONS);
  });

  test('@smoke Learn opens and finds a place', async ({ page }) => {
    await page.goto('./#/learn/world');
    const search = page.getByRole('searchbox', { name: /Search/ });
    await expect(search).toBeVisible();
    await search.fill('vientiane');
    await expect(page.locator('.place-option', { hasText: 'Laos' })).toBeVisible();
  });

  // The service worker is blocked in these tests (playwright.config.ts), so this checks its script directly:
  // served as itself, never redirected (a browser refuses a redirected worker, as staging's Access sign-in
  // did for the browser's own fetch, PR #154) and never cached for long (public/_headers).
  test('@smoke the service worker script is served', async ({ request }) => {
    const response = await request.get('./sw.js', { maxRedirects: 0 });
    expect(response.status()).toBe(200);
    expect(response.headers()['content-type']).toMatch(/javascript/);
    expect(response.headers()['cache-control']).toMatch(/no-cache/);
    expect(await response.text()).toMatch(/precache|registration\.unregister/);
  });

  // TST-1 (14 Dec 2026): one real round trip through the API and its database. A throwaway player joins,
  // starts today's Daily and leaves, which deletes everything it made (it does add one to staging's daily
  // joined and left totals).
  test('@smoke the API: health reads the database; join, start a Daily, leave', async ({ request }) => {
    const health = await request.get('./api/health');
    expect(health.status(), await health.text()).toBe(200);
    const body = await health.json();
    expect(body).toMatchObject({ ok: true, db: 'ok' });
    const today = new Date().toISOString().slice(0, 10);
    expect(body.dailyKeys.to >= today, `answer keys run to ${body.dailyKeys.to}`).toBe(true);

    const headers = { Authorization: `Device ${randomBytes(32).toString('base64url')}` };
    const joined = await request.post('./api/beta/join', { headers, data: { name: 'Bold Fox 11', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION } });
    expect(joined.status(), await joined.text()).toBe(200);
    try {
      const started = await request.post(`./api/daily/world/${today}/start`, { headers });
      expect(started.status(), await started.text()).toBe(200);
      expect(typeof (await started.json()).startId).toBe('string');
    } finally {
      const left = await request.delete('./api/player', { headers });
      expect(left.status(), await left.text()).toBe(200);
    }
  });
});
