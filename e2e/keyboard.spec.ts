// Every typed field outside a round stays above the iPhone keyboard, with the button that acts on it (WM,
// 15 Dec 2026: the player's name, a league's name and code, the place search and Learn's search). A round's
// typed answers have theirs in app.spec.ts ('typed answers').
import { expect, mutedTest, Page, test } from './fixtures';
import { lowerKeyboard, raiseKeyboard } from './keyboard';

type Locator = ReturnType<Page['locator']>;

// What the keyboard and its bars covered in each simulator: an iPhone SE keeps 321 px, less than a typed
// answer's tightest layout needs; an iPhone 13's page is taller.
const PHONES = [
  { width: 390, height: 664, ios: 18, covered: 336 },
  { width: 375, height: 548, ios: 17, covered: 227 },
] as const;
type Phone = (typeof PHONES)[number];

/** Each is wholly within the part of the page on show: not under the keyboard, nor slid off the top. */
const inView = async (phone: Phone, top: number, what: string, items: Record<string, Locator>): Promise<void> => {
  for (const [name, item] of Object.entries(items)) {
    await expect(item, `${what}: ${name}`).toBeVisible();
    const box = (await item.boundingBox())!;
    expect(box.y, `${what}: ${name}, top`).toBeGreaterThanOrEqual(top - 0.5);
    expect(box.y + box.height, `${what}: ${name}, foot`).toBeLessThanOrEqual(top + phone.height - phone.covered + 0.5);
  }
};

/** Not just drawn there: a tap on its middle reaches it, and nothing lies over it. */
const tappable = async (item: Locator): Promise<void> => {
  expect(
    await item.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    }),
  ).toBe(true);
};

/** With the page where it was, and slid up as far as iOS ever does. */
const checkWindow = async (page: Page, phone: Phone, what: string, field: Locator, buttons: Record<string, Locator>): Promise<void> => {
  await field.focus();
  for (const top of [0, phone.covered]) {
    await raiseKeyboard(page, phone.covered, phone.ios, top);
    await inView(phone, top, `${what}, slid ${top}`, { field, ...buttons });
    for (const item of [field, ...Object.values(buttons)]) await tappable(item);
  }
  await lowerKeyboard(page);
  for (const item of [field, ...Object.values(buttons)]) await expect(item).toBeInViewport({ ratio: 1 });
};

for (const phone of PHONES) {
  const size = `${phone.width}×${phone.height} (iOS ${phone.ios})`;

  mutedTest(`a new player's name stays above the keyboard at ${size}`, async ({ page }, info) => {
    mutedTest.skip(!info.project.name.startsWith('phone'), 'phone layout');
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await page.goto('/');
    await page.getByRole('button', { name: 'Join the beta' }).click();
    const step = page.getByRole('dialog', { name: 'Choose your player name' });
    await checkWindow(page, phone, 'welcome', step.getByRole('textbox', { name: 'Player name' }), {
      'Suggest another': step.getByRole('button', { name: 'Suggest another' }),
      Back: step.getByRole('button', { name: 'Back' }),
      Confirm: step.getByRole('button', { name: 'Confirm' }),
    });
  });

  test.describe(size, () => {
    test.beforeEach(async ({ page }, info) => {
      test.skip(!info.project.name.startsWith('phone'), 'phone layout');
      await page.setViewportSize({ width: phone.width, height: phone.height });
    });

    test('change name, a league’s name and its code stay above the keyboard', async ({ page }) => {
      for (const [screen, opener, title, label, buttons] of [
        ['results', 'Start a league', 'Start a league', 'League name', ['Start', 'Close']],
        ['results', 'Join a league', 'Join a league', 'Code', ['Join', 'Close']],
        ['settings', 'Change name', 'Change your name', 'Player name', ['Suggest another', 'Save', 'Cancel']],
      ] as const) {
        await page.goto(`/#/${screen}/world`);
        await page.getByRole('button', { name: opener }).click();
        const sheet = page.getByRole('dialog', { name: title });
        await checkWindow(
          page,
          phone,
          opener,
          sheet.getByRole('textbox', { name: label }),
          Object.fromEntries(buttons.map((name) => [name, sheet.getByRole('button', { name, exact: true })])),
        );
        await page.keyboard.press('Escape');
        await expect(sheet).toHaveCount(0);
      }
    });

    test('a message doesn’t push the field or its button under the keyboard', async ({ page }) => {
      await page.route('**/api/player', (route) =>
        route.request().method() === 'PATCH'
          ? route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'bad_request', message: 'No.' } }) })
          : route.fallback(),
      );
      await page.goto('/#/settings/world');
      await page.getByRole('button', { name: 'Change name' }).click();
      const sheet = page.getByRole('dialog', { name: 'Change your name' });
      const field = sheet.getByRole('textbox', { name: 'Player name' });
      await field.fill('Mei');
      await raiseKeyboard(page, phone.covered, phone.ios);
      await sheet.getByRole('button', { name: 'Save' }).click();
      await expect(sheet.getByRole('alert')).toBeVisible();
      await inView(phone, 0, 'a message', { field, Save: sheet.getByRole('button', { name: 'Save' }) });
      await tappable(field);
    });

    test('the place search ends at the keyboard: its last match can be reached', async ({ page }) => {
      await page.goto('/#/silhouette/world/play');
      await page.locator('.name-picker-field').first().click();
      const sheet = page.getByRole('dialog');
      const field = sheet.getByRole('searchbox', { name: 'Search places' });
      await field.fill('an');
      const last = sheet.locator('.name-picker-option').last();
      for (const top of [0, phone.covered]) {
        await raiseKeyboard(page, phone.covered, phone.ios, top);
        await sheet.locator('.name-picker-list').evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await inView(phone, top, 'place search', { field, 'last match': last, Close: sheet.getByRole('button', { name: 'Close' }) });
        await tappable(last);
      }
      const name = await last.innerText();
      await last.click();
      await lowerKeyboard(page);
      await expect(page.locator('.name-picker-field').first()).toContainText(name);
    });

    test('Learn’s search ends at the keyboard: its last match can be reached', async ({ page }) => {
      await page.goto('/#/learn/world');
      const field = page.getByRole('searchbox', { name: /Search/ });
      await field.fill('an');
      const results = page.getByRole('region', { name: 'Search results' });
      const last = results.getByRole('button').last();
      // One scroll: the list's own. With the keyboard down as well, it ends where its box does.
      for (const up of [false, true]) {
        if (up) await raiseKeyboard(page, phone.covered, phone.ios);
        await results.locator('.place-list').evaluate((el) => el.scrollTo(0, el.scrollHeight));
        if (up) await inView(phone, 0, 'Learn search', { field, 'last match': last, results });
        await tappable(last);
      }
      await last.click();
      await lowerKeyboard(page);
      await expect(results).toHaveCount(0);
      await expect(page.locator('#place-heading')).toBeVisible();
    });
  });
}
