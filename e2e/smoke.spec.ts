// Smoke tests for a deployed site, run by the deploy-staging workflow after each staging deploy:
//   BASE_URL=https://staging.geofusion.pages.dev npx playwright test --project=smoke
// (playwright.config.ts then starts no local server and sends the Cloudflare Access headers.)
// SMOKE_BADGE is the badge text to expect (default "Staging").
import { expect, test } from './fixtures';

const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese Name)$/;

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
  test('@smoke Home loads with the globe (or its flat fallback) and the stage badge', async ({ page }) => {
    await page.goto('./');
    await expect(page.getByRole('link', { name: 'EarthQuiz, Play' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Play/ })).toBeVisible();
    await expect(page.locator('.hero-globe canvas, .hero-globe-svg').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('.stage-badge')).toHaveText(process.env.SMOKE_BADGE ?? 'Staging');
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
});
