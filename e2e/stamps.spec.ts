// Every Passport stamp as a drawing (WM, 28 Dec 2026): Results has them in one row that scrolls sideways, and a region's
// window has every place in the region, with its name, Close, the count, the bar and Play always in view.
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';

const stampedOn = (day: string) => ({ strong: { location: ['2026-11-20'], capital: [day] }, recent: [[Date.parse(`${day}T09:00:00Z`), 4800]], stamped: day });
const STARTED = { strong: { location: ['2026-12-01'] }, recent: [[Date.UTC(2026, 11, 1), 4800]] };
const PASSPORT = {
  'world:KEN': stampedOn('2026-12-05'),
  'world:PER': stampedOn('2026-11-28'),
  'world:EGY': stampedOn('2026-12-20'),
  'world:DEU': stampedOn('2026-12-20'),
  'world:JPN': stampedOn('2026-12-11'),
  'world:FRA': STARTED,
  'china:CN-SC': stampedOn('2026-12-03'),
  'china:CN-GZ': stampedOn('2026-12-08'),
  'china:CN-YN': STARTED,
};

const seed = (page: Page, passport: Record<string, unknown> = PASSPORT): Promise<void> =>
  page.addInitScript((kept) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, passport: kept }));
  }, passport);

const expectNoAxeViolations = async (page: Page, what: string): Promise<void> => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(250); // let colour transitions finish
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${what}, ${colorScheme}`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
};

const names = (page: Page, list: string): Promise<Array<string | null>> => page.locator(`${list} [role="img"]`).evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')));

test('Results: every stamp in one row, the newest first, that scrolls sideways on its own', async ({ page }) => {
  await seed(page);
  await page.goto('/#/results/world');
  const part = page.getByRole('region', { name: 'World · stamps' });
  await expect(part.locator('.stamps-count')).toHaveText(/^5 of \d{3}$/);
  // By day, then by name; a started place isn't one.
  expect(await names(page, '.stamp-row')).toEqual(['Egypt, stamped 20 Dec', 'Germany, stamped 20 Dec', 'Japan, stamped 11 Dec', 'Kenya, stamped 5 Dec', 'Peru, stamped 28 Nov']);
  const row = part.getByRole('group', { name: 'Stamps, newest first' });
  // At every width three are whole and the fourth is cut by the edge: the sign that the row goes on.
  for (const width of [320, 375, 390, 402, 430, 440, 1024]) {
    await page.setViewportSize({ width, height: 664 });
    const { end, stamps } = await row.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return { end: box.width, stamps: [...el.querySelectorAll('li')].map((li) => li.getBoundingClientRect()).map(({ left, right }) => ({ left: left - box.left, right: right - box.left })) };
    });
    expect(stamps.filter(({ right }) => right <= end).length, `${width}: whole`).toBe(3);
    const seen = (end - stamps[3].left) / (stamps[3].right - stamps[3].left);
    expect(seen, `${width}: the fourth is in view`).toBeGreaterThan(0.4);
    expect(seen, `${width}: and cut`).toBeLessThan(0.8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${width}: the page itself doesn’t scroll sideways`).toBe(0);
  }
  await page.setViewportSize({ width: 375, height: 548 });
  await row.scrollIntoViewIfNeeded();
  await row.evaluate((el) => el.scrollTo(el.scrollWidth, 0));
  await expect(row.getByRole('img', { name: /^Peru/ })).toBeInViewport({ ratio: 0.99 });
  await expectNoAxeViolations(page, 'Results with stamps');
  // The other map has its own.
  await page.goto('/#/results/china');
  await expect(page.locator('.stamps-count')).toHaveText('2 of 34');
  expect(await names(page, '.stamp-row')).toEqual(['Guizhou, stamped 8 Dec', 'Sichuan, stamped 3 Dec']);
});

test('Results: with no stamp yet its part says what one takes; nothing under the row moves as the names load', async ({ page }) => {
  await seed(page, { 'world:KEN': stampedOn('2026-12-05') });
  await page.goto('/#/results/china');
  const part = page.locator('section[aria-labelledby="results-stamps"]');
  await expect(part.locator('.stamps-count')).toHaveText('0 of 34');
  await expect(part.locator('p')).toHaveText('A stamp takes two correct answers: two kinds, two days.');
  await expect(part.locator('.stamp-row')).toHaveCount(0);

  // A slow connection: the list of the World's places comes late.
  let send = (): void => undefined;
  const late = new Promise<void>((resolve) => (send = resolve));
  await page.route(/\/data\/world-facts[^/]*\.json/, async (route) => {
    await late;
    await route.continue();
  });
  await page.goto('/#/results/world');
  await expect(part.locator('.stamps-count')).toHaveText('1');
  await expect(part.locator('.stamp-row')).toBeAttached();
  const under = (): Promise<number> => page.locator('#results-history').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await under();
  send();
  await expect(part.getByRole('img', { name: 'Kenya, stamped 5 Dec' })).toBeAttached();
  await expect(part.locator('.stamps-count')).toHaveText(/^1 of \d{3}$/);
  expect(await under()).toBe(before);
});

test('Passport: a region’s window has every place as a stamp, and its top and Play stay in view', async ({ page }) => {
  await seed(page);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the World's globe is then a drawing, not 3D: quicker here
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/passport/china');
  const row = page.getByRole('button', { name: /^West region:/ });
  await row.focus(); // by keyboard: Safari gives a tapped button no focus to go back to (Africa's, below, is tapped)
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'West region' });
  // Stamped, the newest first; started; then the rest by name.
  expect(await names(page, '.stamp-grid')).toEqual([
    'Guizhou, stamped 8 Dec', 'Sichuan, stamped 3 Dec', 'Yunnan, started',
    ...['Chongqing', 'Gansu', 'Guangxi', 'Inner Mongolia', 'Ningxia', 'Qinghai', 'Shaanxi', 'Tibet', 'Xinjiang'].map((name) => `${name}, not stamped yet`),
  ]);
  await expect(sheet.locator('.stamp-key span')).toHaveText(['Stamped', 'Started', 'Not yet']);

  const close = sheet.getByRole('button', { name: 'Close' });
  const play = sheet.getByRole('button', { name: 'Play Pinpoint: West region' });
  const stays = [sheet.getByRole('heading', { name: 'West region' }), close, sheet.getByText('2 of 12 divisions stamped, 1 started'), sheet.locator('.stamp-bar'), play];
  const places = (): Promise<Array<number | undefined>> => Promise.all(stays.map(async (el) => (await el.boundingBox())?.y));
  const stamps = sheet.getByRole('group', { name: 'West region stamps' });
  const last = sheet.getByRole('img', { name: /^Xinjiang/ });
  const opened = await places();
  await expect(last).not.toBeInViewport({ ratio: 0.99 });
  await stamps.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(last).toBeInViewport({ ratio: 0.99 });
  expect(await places(), 'none of them moved').toEqual(opened);
  for (const el of stays) await expect(el).toBeInViewport({ ratio: 0.99 });
  // The last stamps end above Play, and a tap on Play lands.
  expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual((await play.boundingBox())!.y);
  await play.click({ trial: true });
  await expectNoAxeViolations(page, 'a region’s window, scrolled');
  await close.click();
  await expect(sheet).toBeHidden();
  await expect(row).toBeFocused();

  // A long one reaches up to the top bar and no further, on the narrowest phone too; Play goes to the region's Pinpoint.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/#/passport/world');
  await page.getByRole('button', { name: /^Africa:/ }).click();
  const africa = page.getByRole('dialog', { name: 'Africa' });
  await expect(africa.locator('.stamp-grid').getByRole('img')).toHaveCount(52);
  const [bar, box] = [(await page.locator('.site-bar').boundingBox())!, (await africa.boundingBox())!];
  expect(box.y - (bar.y + bar.height)).toBeGreaterThanOrEqual(0);
  expect(box.y - (bar.y + bar.height)).toBeLessThanOrEqual(8);
  expect(await africa.locator('.region-scroll').evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await africa.getByRole('button', { name: 'Play Pinpoint: Africa' }).click();
  await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/africa$/);
});

test('Stamps: the keyboard scrolls Results’ row and a region’s window', { tag: '@desktop-only' }, async ({ page }) => {
  await seed(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/results/world');
  const row = page.getByRole('group', { name: 'Stamps, newest first' });
  await expect(row.getByRole('img')).toHaveCount(5);
  await row.focus();
  for (let n = 0; n < 8; n += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(() => row.evaluate((el) => el.scrollLeft)).toBeGreaterThan(50);
  await expect(row).toHaveCSS('scrollbar-width', 'auto'); // a mouse has a bar to drag; a finger needs none

  await page.goto('/#/passport/china');
  await page.getByRole('button', { name: /^West region:/ }).focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'West region' });
  await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  const stamps = sheet.getByRole('group', { name: 'West region stamps' });
  await expect(stamps).toBeFocused();
  await page.keyboard.press('End');
  await expect(sheet.getByRole('img', { name: /^Xinjiang/ })).toBeInViewport({ ratio: 0.99 });
  await expect(sheet.getByRole('button', { name: 'Play Pinpoint: West region' })).toBeInViewport({ ratio: 0.99 });
});
