// Every typed field outside a round stays above the iPhone keyboard, with the button that acts on it (WM,
// 15 Dec 2026: the player's name, a league's name and code, the place search and Learn's search). A round's
// typed answers have theirs in app.spec.ts ('typed answers').
import { expect, mutedTest, Page, test } from './fixtures';
import { BETA_TERMS_VERSION } from '../src/api/contract';
import { lowerKeyboard, raiseKeyboard } from './keyboard';
import { searchBox } from './pickerSearch';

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

  // Only someone invited to a league is asked for a name as they join (WM, 20 Dec 2026).
  mutedTest(`a new player's name, on a league's invitation, stays above the keyboard at ${size}`, async ({ page }, info) => {
    mutedTest.skip(!info.project.name.startsWith('phone'), 'phone layout');
    await page.setViewportSize({ width: phone.width, height: phone.height });
    await page.route('**/api/league/FRND42/invite', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 'FRND42', name: 'Friday quiz', members: 4, joined: false }) }),
    );
    await page.goto('/#/join/FRND42');
    await page.getByRole('button', { name: 'Accept' }).click();
    const step = page.getByRole('dialog', { name: 'Choose your player name' });
    await checkWindow(page, phone, 'welcome', step.getByRole('textbox', { name: 'Player name' }), {
      'Suggest another': step.getByRole('button', { name: 'Suggest another' }),
      Back: step.getByRole('button', { name: 'Back' }),
      'Join the league': step.getByRole('button', { name: 'Join the league' }),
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
        ['settings', 'Player name', 'Change your name', 'Player name', ['Suggest another', 'Save', 'Cancel']],
        ['settings', 'Feedback', 'Feedback', 'What works, and what doesn’t?', ['Send', 'Cancel', 'Close']],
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

    test('the name’s window lists the player’s leagues over the name, which stays above the keyboard with its buttons (WM, 26 Dec 2026)', async ({ page }) => {
      // More than three leagues, so the list is as tall as it gets: it scrolls in place, the fourth row half showing.
      const leagues = ['Friday quiz', 'The family', 'Third floor geographers and friends of maps', 'Class of 2009', 'Map club'].map((name, i) => ({ code: `LEAG0${i}`, name, members: i + 2 }));
      await page.route('**/api/leagues/me', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ leagues }) }));
      await page.goto('/#/settings/world');
      await page.getByRole('button', { name: 'Player name' }).click();
      const sheet = page.getByRole('dialog', { name: 'Change your name' });
      const list = sheet.getByRole('list', { name: 'Your leagues' });
      await expect(list.getByRole('listitem')).toHaveCount(5);
      const [box, rows] = [(await list.boundingBox())!, await list.getByRole('link').evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))];
      expect(new Set(rows.map(Math.round)).size, 'each row one line high, the long name cut short').toBe(1);
      expect(rows[0], 'a finger’s height').toBeGreaterThanOrEqual(44);
      expect(box.height / rows[0], 'three and a half rows').toBeGreaterThan(3.3);
      expect(box.height / rows[0], 'three and a half rows').toBeLessThan(3.8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'scrolls sideways').toBeLessThanOrEqual(0);
      await checkWindow(page, phone, 'the name, under five leagues', sheet.getByRole('textbox', { name: 'Player name' }), {
        'Suggest another': sheet.getByRole('button', { name: 'Suggest another' }),
        Save: sheet.getByRole('button', { name: 'Save', exact: true }),
        Cancel: sheet.getByRole('button', { name: 'Cancel', exact: true }),
      });
    });

    test('a first league: the player’s name, asked for in the same window, stays above the keyboard with the rest', async ({ page }) => {
      // Joined with no name yet (WM, 20 Dec 2026): the league's window, and an invitation's, ask for one.
      await page.addInitScript((termsVersion) => {
        const beta = { key: 'T'.repeat(43), playerId: '42', name: '', nameKind: 'madeup', termsVersion, acceptedAt: '2026-01-01T00:00:00.000Z' };
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { dailyHelp: 'seen' }, beta }));
      }, BETA_TERMS_VERSION);
      await page.route('**/api/league/FRND42/invite', (route) =>
        route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ code: 'FRND42', name: 'Friday quiz', members: 4, joined: false }) }),
      );
      for (const [address, opener, title, own, button] of [
        ['results/world', 'Start a league', 'Start a league', 'League name', 'Start'],
        ['results/world', 'Join a league', 'Join a league', 'Code', 'Join'],
        ['join/FRND42', 'Join the league', 'Choose your player name', null, 'Join the league'],
      ] as const) {
        await page.goto(`/#/${address}`);
        await page.getByRole('button', { name: opener }).click();
        const sheet = page.getByRole('dialog', { name: title });
        const send = { [button]: sheet.getByRole('button', { name: button, exact: true }) };
        if (own) await checkWindow(page, phone, `${opener}: ${own}`, sheet.getByRole('textbox', { name: own }), send);
        await checkWindow(page, phone, `${opener}: the name`, sheet.getByRole('textbox', { name: 'Player name' }), {
          'Suggest another': sheet.getByRole('button', { name: 'Suggest another' }),
          ...send,
        });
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
      await page.getByRole('button', { name: 'Player name' }).click();
      const sheet = page.getByRole('dialog', { name: 'Change your name' });
      const field = sheet.getByRole('textbox', { name: 'Player name' });
      await field.fill('Mei');
      await raiseKeyboard(page, phone.covered, phone.ios);
      // Sent with the keyboard's own key, which leaves it up. A tap on Save takes the focus from the field, and the
      // keyboard goes with it (the iPhone 16 Simulator, iOS 18.6, 25 Dec 2026).
      await field.press('Enter');
      await expect(sheet.getByRole('alert')).toBeVisible();
      await inView(phone, 0, 'a message', { field, Save: sheet.getByRole('button', { name: 'Save' }) });
      await tappable(field);
    });

    test('the place search ends at the keyboard: its last match can be reached', async ({ page }) => {
      await page.goto('/#/silhouette/world/play');
      await page.locator('.name-picker-field').first().click();
      const sheet = page.getByRole('dialog');
      const field = await searchBox(page);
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
