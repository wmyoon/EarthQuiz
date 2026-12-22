// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// The games are on the Games page (#/), which is what the Games tab and every way back from a game open.
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';

const logo = (page: Page) => page.getByRole('link', { name: 'EarthQuiz, Home' });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const globe = (page: Page) => page.locator('.front-stage .hero-globe-box');

/** A finished Daily for today, as the app keeps it. */
const playToday = (page: Page, scope: 'world' | 'china') =>
  page.evaluate((of) => {
    const day = new Date().toISOString().slice(0, 10);
    const scores = of === 'world' ? [5000, 4200, 3100, 900, 0] : [5000, 4200, 3100, 900, 0, 2500];
    const daily = { scope: of, day, number: 22, dimensions: [], unitIds: [], scores, max: scores.length * 5000, completedAt: new Date().toISOString(), results: [] };
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { ...store.dailies, [`${of}:${day}`]: daily } }));
  }, scope);

test('the logo and the site’s name open Home, the screen with the globe; the Games tab opens the games', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await expect(tabs(page).getByRole('link', { name: /^Games/ })).toHaveAttribute('aria-current', 'page');

  await logo(page).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Home: World' })).toBeFocused();
  await expect(page).toHaveTitle('Home: World · EarthQuiz');
  await expect(globe(page)).toBeVisible();
  // A cover, not a second menu: today's Daily and the globe, and nothing else to choose.
  await expect(page.locator('.daily-card')).toBeVisible();
  await expect(page.locator('.mode-tile, .region-chip, .progress-row, .hero-caption')).toHaveCount(0);
  // No tab is lit, and the dot that says a Daily is waiting stays on Games.
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(1);
  await expect(logo(page)).toHaveAttribute('aria-current', 'page');

  // The Games tab opens the games; from there the name beside the logo opens Home too.
  await tabs(page).getByRole('link', { name: /^Games/ }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  const name = page.locator('.site-bar .site-name');
  await expect(name).toHaveText('EarthQuiz');
  // Tall enough for a finger, and a keyboard meets the link once (the logo), not twice.
  expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(name).toHaveAttribute('tabindex', '-1');
  await name.click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();

  // World or 中国 keeps the page: 中国's Home, its Daily of six, and China turned to the front.
  await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
  await expect(page).toHaveURL(/#\/home\/china$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Home: China' })).toBeAttached();
  await expect(page.locator('.daily-card .daily-says')).toHaveText('Six questions. One go.');
  await expect(page).toHaveTitle('Home: China · EarthQuiz');

  // The logo is on every page outside a game, and opens the Home of the place being played.
  for (const hash of ['#/learn/china', '#/results/china', '#/passport/china']) {
    await page.goto(`/${hash}`);
    await logo(page).click();
    await expect(page, hash).toHaveURL(/#\/home\/china$/);
  }
  // In a game the corner is the arrow back to the games, as before.
  await page.goto('/#/bigger/world');
  await expect(logo(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'EarthQuiz: back to Games' }).click();
  await expect(page).toHaveURL(/#\/$/);
});

test('Home never scrolls: the globe takes all the room the banner and the bars leave, on every phone', async ({ page }) => {
  for (const scope of ['world', 'china'] as const) {
    await page.goto(scope === 'world' ? '/#/home' : '/#/home/china');
    for (const played of [false, true]) {
      if (played) {
        await playToday(page, scope);
        await page.reload();
        await expect(page.locator('.daily-card .daily-go')).toHaveText('Result');
      }
      for (const [width, height] of [[390, 664], [393, 659], [375, 667], [375, 548], [360, 612], [320, 568], [412, 780]]) {
        await page.setViewportSize({ width, height });
        const at = `${scope}${played ? ', played' : ''} at ${width}×${height}`;
        // The globe is as wide as the column, or as tall as the room that is left: never a small picture in a big space.
        await expect
          .poll(async () => {
            const box = (await globe(page).boundingBox())!;
            const stage = (await page.locator('.front-stage').boundingBox())!;
            return Math.round(Math.min(stage.width, stage.height, 400) - box.width);
          }, { message: at })
          .toBe(0);
        const out = await page.evaluate(() => {
          const box = document.querySelector('.front-stage .hero-globe-box')!.getBoundingClientRect();
          const banner = document.querySelector('.daily-card')!.getBoundingClientRect();
          const bar = document.querySelector('.tab-bar')!.getBoundingClientRect();
          return {
            page: document.documentElement.scrollHeight - innerHeight,
            wide: document.documentElement.scrollWidth - innerWidth,
            square: Math.round(box.width - box.height),
            underBanner: box.top >= banner.bottom - 0.5,
            aboveBar: box.bottom <= bar.top + 0.5,
            inside: box.left >= 0 && box.right <= innerWidth,
            size: Math.round(box.width),
          };
        });
        expect({ ...out, size: 0 }, at).toEqual({ page: 0, wide: 0, square: 0, underBanner: true, aboveBar: true, inside: true, size: 0 });
        expect(out.size, `${at}: the globe’s size`).toBeGreaterThanOrEqual(Math.min(width - 32, 280));
      }
    }
  }
});

test('the Daily plays from Home; How to play opens over Home, and leaving it comes back to Home', async ({ page }) => {
  // A first visit: how to play has not been seen.
  await page.goto('/#/home');
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, settings: {} }));
  });
  await page.reload();
  const play = page.getByRole('button', { name: /^Play today’s challenge/ });
  await play.click();
  const howTo = page.getByRole('dialog', { name: 'How to play' });
  await expect(howTo).toBeVisible();
  // Home stays behind the window: the globe, and still no tab lit.
  await expect(globe(page)).toBeAttached();
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);
  // The window has one button, Play; Escape (or a tap anywhere else) puts it away.
  await page.keyboard.press('Escape');
  await expect(howTo).toHaveCount(0);
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();

  // Play, and the Daily starts at its first question.
  await play.click();
  await howTo.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page).toHaveURL(/#\/daily\/world\//);
  await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
});

test('Home once the Daily is played: the score, and Result opens the day’s result; Settings comes back to Home', async ({ page }) => {
  await page.goto('/#/home');
  await playToday(page, 'world');
  await page.reload();
  const banner = page.locator('.daily-card');
  await expect(banner.locator('.daily-result strong')).toHaveText('13,200');
  await expect(banner.locator('.daily-go')).toHaveText('Result');
  await expect(banner.locator('.daily-says')).toHaveCount(0);
  // Nothing waits any more, so no dot; still no tab lit.
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(0);
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);

  // Settings remembers where it was opened from.
  await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/#\/settings\/world$/);
  await page.getByRole('button', { name: 'Settings, back to Home' }).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
});

test('Home passes the accessibility rules in both themes, and the globe is a picture only', async ({ page }) => {
  await page.goto('/#/home');
  await expect(globe(page)).toBeVisible();
  await page.waitForTimeout(1200);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), scheme).toEqual([]);
  }
  // Hidden from screen readers, and a tap on it does nothing: no page change, no scroll.
  await expect(page.locator('.front-stage .hero-globe')).toHaveAttribute('aria-hidden', 'true');
  const box = (await globe(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/home$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
