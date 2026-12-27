// Settings (WM's usability plan, item 10, 16 Dec 2026; in a phone's order since 26 Dec 2026): the gear that opens it,
// its parts and their order, that each choice holds and takes effect, what Reset clears, and the row of buttons that
// reaches each part of Results. The name, the backup and leaving have theirs in beta.spec.ts; sound, in app.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import { BETA_TERMS_VERSION } from '../src/api/contract';
import { expect, Page, test } from './fixtures';
import { dialTo } from './dial';

const TODAY = new Date().toISOString().slice(0, 10);

/** The store before the app reads it. The shared fixture adds a tester who has joined. */
const seed = (page: Page, store: Record<string, unknown>): Promise<void> =>
  page.addInitScript((extra) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, ...extra }));
  }, store);

/** A little play: a level, a Capital average for World, and a Free Practice round yesterday. */
const PLAYED = {
  xp: 450,
  xpCurve: 2,
  scopes: { world: { roundsPlayed: 1, dimensions: { capital: { attempts: 4, totalScore: 16_000, bestScore: 5000 } }, bestRoundScore: 18_000 }, china: {} },
  history: [{ at: new Date(Date.now() - 864e5).toISOString(), scope: 'world', mode: 'classic', score: 18_000, max: 25_000, xp: 180 }],
};

const option = (page: Page, setting: string, name: string) => page.getByRole('group', { name: setting }).getByRole('button', { name, exact: true });
/** A switch, by what it switches: on or off, changed at once. */
const onOff = (page: Page, name: string) => page.getByRole('switch', { name, exact: true });
/** A part of the page: the label over its card. */
const part = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

const expectNoAxeViolations = async (page: Page, what: string): Promise<void> => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(250); // let colour transitions finish
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${what}, ${colorScheme}`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
};

test('Import shows the keyboard’s focus, as Export does', async ({ page }) => {
  await page.goto('/#/settings/world');
  const ring = (name: string): Promise<string> => page.getByText(name, { exact: true }).evaluate((el) => getComputedStyle(el).outlineStyle);
  await expect(page.getByRole('button', { name: 'Export progress' })).toBeVisible();
  expect([await ring('Export'), await ring('Import')]).toEqual(['none', 'none']);
  await page.getByRole('button', { name: 'Export progress' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  expect([await ring('Export'), await ring('Import')]).toEqual(['solid', 'none']);
  await page.keyboard.press('Tab');
  expect([await ring('Export'), await ring('Import')]).toEqual(['none', 'solid']);
});

test('the gear on every tab opens Settings, and its title goes back to where it was opened', async ({ page }) => {
  const gear = page.locator('.site-bar').getByRole('link', { name: 'Settings' });
  for (const [hash, from, scope] of [
    ['#/', 'Games', 'world'],
    ['#/learn/china', 'Learn', 'china'],
    ['#/results/world', 'Results', 'world'],
    ['#/passport/china', 'Passport', 'china'],
  ]) {
    await page.goto(`/${hash}`);
    // Styled: a 44px target with its icon showing.
    const box = (await gear.boundingBox())!;
    expect(Math.min(box.width, box.height), hash).toBeGreaterThanOrEqual(44);
    expect((await gear.locator('svg').boundingBox())!.width, hash).toBeGreaterThan(10);
    // In the top right corner, after World / 中国 (WM, 26 Dec 2026), its drawing in line with the cards under it.
    const [bar, map] = [(await page.locator('.site-bar').boundingBox())!, (await page.getByRole('group', { name: 'World or China' }).boundingBox())!];
    expect(box.x, `${hash}: after the switch`).toBeGreaterThanOrEqual(map.x + map.width - 1);
    expect(bar.x + bar.width - (box.x + box.width), `${hash}: at the right edge`).toBeLessThanOrEqual(8);
    expect(Math.abs(box.y - map.y), `${hash}: on the switch's line`).toBeLessThanOrEqual(2);
    await gear.click();
    expect(new URL(page.url()).hash).toBe(`#/settings/${scope}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
    await expect(page.locator('nav.tab-bar a[aria-current="page"]')).toHaveCount(0); // it's under none of the tabs
    await expect(page.getByRole('group', { name: 'World or China' })).toHaveCount(0); // nothing here depends on the map
    await page.getByRole('button', { name: `Settings, back to ${from}` }).click();
    await expect.poll(() => new URL(page.url()).hash).toBe(hash);
    await expect(gear).toBeVisible();
  }
});

test('each choice holds after a reload, and a game’s instructions are switched back on', async ({ page }) => {
  // (Learn's window is on, as a player has it: the shared fixture switches it off unless the store says.)
  await seed(page, { ...PLAYED, settings: { skipStart: { classic: true, choice: true, learn: false } } });
  for (const size of [{ width: 390, height: 664 }, { width: 375, height: 548 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await page.goto('/#/settings/world');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width} wide: scrolls sideways`).toBeLessThanOrEqual(0);
  }
  // Sound is a phone's switch, 44 px to the finger; Measurements a choice of two.
  const sound = onOff(page, 'Sound');
  await expect(sound).toHaveAttribute('aria-checked', 'true');
  expect(await sound.evaluate((el) => getComputedStyle(el, '::before').height), 'a finger’s size').toBe('44px');
  await expect(option(page, 'Measurements', 'Metric')).toHaveAttribute('aria-pressed', 'true');
  await expectNoAxeViolations(page, 'Settings');

  await sound.click();
  await expect(sound).toHaveAttribute('aria-checked', 'false');
  await option(page, 'Measurements', 'Imperial').click();
  // The row says how things stand, and opens a switch for each game with a start screen (WM, 26 Dec 2026), and last
  // one for Learn's window (e2e/start.spec.ts).
  const row = page.getByRole('button', { name: /^Instructions before a game/ });
  await expect(row).toHaveText('Instructions before a gameOff for Free Practice and Quick Pick');
  await row.click();
  const sheet = page.getByRole('dialog', { name: 'Instructions before a game' });
  await expect(sheet).toContainText('Each game starts with a screen that says how to play it. Switch it off for a game to go straight in.');
  const games = sheet.getByRole('switch');
  expect(await games.evaluateAll((all) => all.map((el) => `${el.getAttribute('aria-label')} ${el.getAttribute('aria-checked') === 'true' ? 'on' : 'off'}`))).toEqual([
    'Free Practice off',
    'Pinpoint on',
    'Size Off on',
    'Quick Pick off',
    'Capital Flight on',
    'Characters on',
    'Silhouette on',
    'Review on',
    'Learn on',
  ]);
  expect(await games.evaluateAll((all) => all.map((el) => el.parentElement!.textContent))).toEqual(['Free Practice', 'Pinpoint', 'Size Off', 'Quick Pick', 'Capital Flight', 'Characters', 'Silhouette', 'Review', 'Learn']);
  await expectNoAxeViolations(page, 'Instructions before a game');
  await onOff(page, 'Free Practice').click();
  await onOff(page, 'Silhouette').click();
  await expect(onOff(page, 'Free Practice')).toHaveAttribute('aria-checked', 'true');
  await expect(onOff(page, 'Silhouette')).toHaveAttribute('aria-checked', 'false');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(row).toBeFocused();
  await expect(row).toHaveText('Instructions before a gameOff for Quick Pick and Silhouette');
  await page.reload();
  await expect(sound).toHaveAttribute('aria-checked', 'false');
  await expect(option(page, 'Measurements', 'Imperial')).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toHaveText('Instructions before a gameOff for Quick Pick and Silhouette');
  await row.click();
  await onOff(page, 'Quick Pick').click();
  await onOff(page, 'Silhouette').click();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(row).toHaveText('Instructions before a gameOn for every game');
  // Free Practice shows how to play again; what was switched off in Settings is the box ticked on a start screen.
  await tab(page, 'Games').click();
  await page.getByRole('button', { name: /^Free Practice/ }).click();
  await expect(page.getByRole('dialog', { name: 'Practise the Daily' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).settings.skipStart)).toEqual({ classic: false, choice: false, silhouette: false, learn: false });
});

test('Settings is in a phone’s order: who you are, what you choose, a copy, help and about, and last what can’t be undone (WM, 26 Dec 2026)', async ({ page }) => {
  // Just started: joined with no name (the shared fixture's tester has one), and no round played.
  await seed(page, { settings: { dailyHelp: 'seen' }, beta: { key: 'T'.repeat(43), playerId: '42', name: '', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-01-01T00:00:00.000Z' } });
  await page.goto('/#/settings/world');
  const parts = page.locator('main.settings > section > h2');
  const rows = (name: string) => part(page, name).locator('.setting strong');
  await expect(parts).toHaveText(['Preferences', 'Back up your progress', 'Help and about', 'Delete']);
  await expect(rows('Preferences')).toHaveText(['Sound', 'Measurements', 'Instructions before a game']);
  await expect(rows('Back up your progress')).toHaveText(['Export progress', 'Import progress']);
  await expect(rows('Help and about')).toHaveText(['Feedback', 'About EarthQuiz', 'Data policy']); // no How to play (WM, 26 Dec 2026): each game says how
  await expect(rows('Delete')).toHaveText(['Delete everything']); // nothing to reset until a round is played
  await expect(part(page, 'Delete')).toContainText('Your scores, name, leagues and records of play on the server, and all your progress on this device.');
  // A button is one verb, and the buttons are one width; what deletes is last on the page, over the version.
  const buttons = page.locator('main.settings .setting > .mini-button');
  await expect(buttons).toHaveText(['Export', 'Import', 'Delete']);
  expect(new Set(await buttons.evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().width)))).size, 'one width').toBe(1);
  await expect(page.locator('main.settings > :last-child')).toHaveText(/^Version \d+\.\d+\.\d+$/);
  // Each row that opens something is pressed whole: as wide as its card's inside, and a finger's height.
  for (const row of await page.locator('main.settings .go-hit').all()) {
    const [box, card] = [(await row.boundingBox())!, (await row.locator('xpath=ancestor::div[contains(@class, "settings-card")]').boundingBox())!];
    expect(box.height, await row.innerText()).toBeGreaterThanOrEqual(44);
    expect(box.width, await row.innerText()).toBeGreaterThanOrEqual(card.width - 34);
  }
  // Nothing in Settings leaves the app: every page a row opens is the app's own, with its way back here.
  expect(await page.locator('main.settings a.go-hit').evaluateAll((all) => all.map((el) => el.getAttribute('href')))).toEqual(['#/about/world', '#/beta']);
  await page.getByRole('link', { name: 'Data policy', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
  await page.getByRole('button', { name: 'Data policy, back to Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
});

test('About EarthQuiz opens in the app, and its arrow leads back to Settings (WM, 26 Dec 2026)', async ({ page }) => {
  const title = page.locator('.site-bar .site-back');
  for (const scope of ['world', 'china']) {
    // From a tab, so that Settings' own way back is seen to hold: About is not where Settings was opened from.
    await page.goto(`/#/learn/${scope}`);
    await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
    await page.getByRole('link', { name: 'About EarthQuiz' }).click();
    await expect(page).toHaveURL(new RegExp(`#/about/${scope}$`));
    await expect(page).toHaveTitle('About EarthQuiz · EarthQuiz');
    await expect(page.getByRole('heading', { level: 1, name: 'About EarthQuiz' })).toBeFocused();
    // The site's own words (src/pages/About.tsx), under the app's top bar: the arrow with the page's name, at the top left.
    const about = page.locator('main.about-info');
    await expect(about).toContainText('EarthQuiz is the daily geography quiz at earthquiz.org.');
    await expect(about.getByRole('heading', { level: 2 })).toHaveText(['What’s in it', 'How the Daily works', 'How to improve', 'Where the facts come from', 'How borders are drawn', 'Common questions']);
    // How to improve (WM, 26 Dec 2026): six questions, the site's own (pages/Improve.tsx).
    await expect(about).toContainText('The more you struggle with a place, the more often it appears in Review.');
    await expect(title).toHaveText('About EarthQuiz');
    await expect(title).toHaveAccessibleName('About EarthQuiz, back to Settings');
    const [arrow, logo] = [(await title.boundingBox())!, (await page.locator('.site-bar .site-wordmark').boundingBox())!];
    expect(arrow.x, 'beside the logo, at the left').toBeLessThan(logo.x + logo.width + 24);
    expect(arrow.x + arrow.width, 'its name isn’t cut short').toBeLessThanOrEqual(page.viewportSize()!.width);
    expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth), 'its name isn’t cut short').toBe(true);
    // As on Settings and the data policy: no gear, no World / 中国, and under none of the tabs.
    await expect(page.locator('.site-bar').getByRole('link', { name: 'Settings' })).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'World or China' })).toHaveCount(0);
    await expect(page.locator('nav.tab-bar a[aria-current="page"]')).toHaveCount(0);
    // Nothing of the site's page that leads out of the app: its two closing buttons are left out.
    await expect(about.locator('.page-buttons')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'scrolls sideways').toBeLessThanOrEqual(0);
    if (scope === 'world') await expectNoAxeViolations(page, 'About EarthQuiz');
    // The arrow at the top, and Back at the foot of the long page: both to Settings, on the same map.
    await title.click();
    await expect(page).toHaveURL(new RegExp(`#/settings/${scope}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
    await page.getByRole('link', { name: 'About EarthQuiz' }).click();
    await about.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`#/settings/${scope}$`));
    // And Settings still leads back to where it was opened.
    await page.getByRole('button', { name: 'Settings, back to Learn' }).click();
    await expect(page).toHaveURL(new RegExp(`#/learn/${scope}$`));
  }
  // The data policy, read from About, leads back to About.
  await page.goto('/#/about/world');
  await page.locator('main.about-info').getByRole('link', { name: 'data policy' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
  await page.getByRole('button', { name: 'Data policy, back to About EarthQuiz' }).click();
  await expect(page).toHaveURL(/#\/about\/world$/);
  // With no connection it still opens: it is part of the app, where the site's page needed the network.
  await page.locator('.site-bar .site-back').click();
  await page.context().setOffline(true);
  await page.getByRole('link', { name: 'About EarthQuiz' }).click();
  await expect(page.locator('main.about-info')).toContainText('Common questions');
  await page.context().setOffline(false);
});

// A guard for the next page added to Settings: the rows are read from the page, not listed here. A page left out of
// the top bar's rules (ui/AppShell.tsx) or of the router's "where Settings was opened from" fails this.
test('every page a row of Settings opens is in the app, with its arrow back to Settings, and Settings still leads back to where it was opened', async ({ page }) => {
  await page.goto('/#/results/china');
  await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
  const title = page.locator('.site-bar .site-back');
  await expect(title).toHaveAccessibleName('Settings, back to Results');
  const links = page.locator('main.settings a.go-hit');
  await expect.poll(() => links.count(), 'rows that open a page').toBeGreaterThanOrEqual(2);
  const rows = await links.evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  for (const href of rows) {
    expect(href, 'an address of the app, not a page of the site').toMatch(/^#\//);
    await page.locator(`main.settings a.go-hit[href="${href}"]`).click();
    await expect(page.locator('main.settings'), `${href}: Settings has gone`).toHaveCount(0);
    await expect(page.locator('main'), `${href}: one page`).toHaveCount(1);
    expect(new URL(page.url()).hash, `${href}: its address`).toBe(href);
    await expect(title, `${href}: its arrow`).toHaveAccessibleName(/, back to Settings$/);
    await expect(page.locator('.site-bar').getByRole('link', { name: 'Settings' }), `${href}: no gear`).toHaveCount(0);
    await expect(page.locator('nav.tab-bar a[aria-current="page"]'), `${href}: under no tab`).toHaveCount(0);
    await title.click();
    await expect(page).toHaveURL(/#\/settings\/china$/);
    await expect(title, `after ${href}: where Settings was opened`).toHaveAccessibleName('Settings, back to Results');
  }
  await title.click();
  await expect(page).toHaveURL(/#\/results\/china$/);
});

test('Settings after a while: the player’s name comes first, and Reset stands with Delete', async ({ page }) => {
  await seed(page, PLAYED);
  for (const size of [{ width: 390, height: 664 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await page.goto('/#/settings/world');
    await expect(page.locator('main.settings > section > h2')).toHaveText(['Player', 'Preferences', 'Back up your progress', 'Help and about', 'Reset and delete']);
    // The name's row is pressed whole (WM, 26 Dec 2026): no Change button on it.
    await expect(part(page, 'Player').getByRole('button')).toHaveText('Player nameAmber Heron 27');
    await expect(part(page, 'Player').locator('.setting')).toHaveClass(/is-go/);
    await expect(part(page, 'Reset and delete').locator('.setting strong')).toHaveText(['Reset your skills', 'Delete everything']);
    await expect(page.locator('main.settings .setting > .mini-button')).toHaveText(['Export', 'Import', 'Reset', 'Delete']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width} wide: scrolls sideways`).toBeLessThanOrEqual(0);
    // No row's words run under its control.
    for (const row of await page.locator('main.settings .setting:not(.is-go)').all()) {
      const [words, control] = [(await row.locator('.setting-text').boundingBox())!, (await row.locator(':scope > :not(.setting-text):not(dialog)').first().boundingBox())!];
      expect(words.x + words.width, await row.innerText()).toBeLessThanOrEqual(control.x);
    }
  }
});

test('Imperial: Learn, its tables and the games are in miles, and an area typed in square miles is sent in km²', async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.locator('main').first();
  const inMiles = async (what: string): Promise<void> => expect(main, what).not.toContainText(/\bkm/);
  await page.goto('/#/settings/world');
  await option(page, 'Measurements', 'Imperial').click();

  await page.goto('/#/learn/world/LAO');
  await expect(main).toContainText(/Area\s*91,429\ssq\smi/);
  await inMiles('Learn');
  await page.goto('/#/learn/world/tables');
  await page.getByRole('button', { name: 'Area & population' }).click();
  await expect(page.getByRole('columnheader', { name: /Area sq\smi/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Monaco/ }).getByRole('cell', { name: '0.8', exact: true })).toBeVisible();

  await page.goto('/#/pinpoint/world/medium/all');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'All but the smallest', exact: true })).toHaveAccessibleDescription(/^175 countries, each over 386\ssq\smi\.$/);

  // The Daily's Area question. Today's, and as a tester, so the answer is kept as it will be posted.
  await page.goto(`/#/daily/world/${TODAY}/play`);
  const question = page.locator('.quiz-card h2').first();
  let at = 0;
  for (; (await question.innerText()).trim() !== 'Area'; at += 1) {
    expect(at, 'an Area question in every World Daily').toBeLessThan(4);
    await page.waitForTimeout(500); // the double-tap guard
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Next question →' }).click();
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', `Question ${at + 2} of 5`);
  }
  await expect(page.locator('.prompt')).toHaveText(/^Estimate .+’?'s area in sq\smi \(\d{4}\)\.$/);
  // (The Daily offers no hint since 22 Dec 2026; a hint's own miles are checked in scripts/tests/measure.test.ts.)
  // The dial reads square miles, from a tenth of one (Monaco is 0.8).
  await expect(page.getByRole('slider', { name: /^Area in sq\smi$/ })).toBeVisible();
  await dialTo(page, 250);
  await expect(page.locator('.dial-readout')).toHaveText(/^250\s*sq\smi/);
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  const feedback = page.locator('.feedback');
  await expect(feedback).toContainText(/You said\s*250\ssq\smi/);
  await expect(feedback).toContainText(/Answer\s*[\d,.]+\ssq\smi/);
  await inMiles('the answer');
  const sent = await page.evaluate(
    ([day, index]) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailyProgress[`world:${day}`].answers[index].input as unknown,
    [TODAY, at] as const,
  );
  expect(sent).toEqual({ text: '647.497027584', number: 647.497027584 });
});

test('Reset your skills: one map’s average scores go; level and history stay (WM, 16 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.goto('/#/settings/world');
  const reset = page.getByRole('button', { name: 'Reset your skills', exact: true });
  await expect(reset).toHaveText('Reset');
  await reset.click();
  // No rounds in China, so nothing to reset there: the window asks about World alone.
  const ask = page.getByRole('alertdialog', { name: 'Reset your World skills?' });
  await expect(ask.getByRole('group', { name: 'World or China' })).toHaveCount(0);
  const [keep, go] = [ask.getByRole('button', { name: 'Keep them' }), ask.getByRole('button', { name: 'Reset World skills' })];
  await expect(keep).toBeFocused();
  const [left, right] = [(await keep.boundingBox())!, (await go.boundingBox())!];
  expect(right.x, 'the main button is on the right').toBeGreaterThanOrEqual(left.x + left.width);
  expect(Math.abs(right.y - left.y), 'side by side').toBeLessThan(2);
  await keep.click();
  await expect(ask).toHaveCount(0);
  await reset.click();
  await go.click();
  await expect(page.getByText('World skills reset.')).toBeFocused();
  await expect(reset).toHaveCount(0);
  // The row stays to say so, under the same label; opened again, there is nothing to reset and no row.
  await expect(part(page, 'Reset and delete').locator('.setting strong')).toHaveText(['Reset your skills', 'Delete everything']);

  await tab(page, 'Results').click();
  await expect(page.locator('section[aria-labelledby="results-level"] .results-stats')).toContainText('450');
  await expect(page.locator('.history-list').first()).toContainText('18,000 / 25,000');
  await expect(page.locator('.skill-list li')).toHaveCount(0);
  await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
  await expect(part(page, 'Delete').locator('.setting strong')).toHaveText(['Delete everything']);
  await expect(page.getByText('Reset your skills')).toHaveCount(0);
});

test('Reset your skills, with rounds on both maps: one button, and its window asks which map', async ({ page }) => {
  const played = PLAYED.scopes.world;
  await seed(page, { ...PLAYED, scopes: { world: played, china: played } });
  await page.goto('/#/settings/world');
  const reset = page.getByRole('button', { name: 'Reset your skills', exact: true });
  await expect(reset).toHaveCount(1);
  await reset.click();
  const ask = page.getByRole('alertdialog', { name: 'Reset your skills?' });
  const map = (name: string) => ask.getByRole('group', { name: 'World or China' }).getByRole('button', { name });
  await expect(map('World')).toHaveAttribute('aria-pressed', 'true');
  await expect(ask).toContainText('Your average score for each kind of question starts again for World.');
  await expectNoAxeViolations(page, 'Reset your skills?');
  await map('China').click();
  await expect(ask).toContainText('Your average score for each kind of question starts again for China. Your level, streak, stamps and history stay. This can’t be undone.');
  await ask.getByRole('button', { name: 'Reset China skills' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'China skills reset.' })).toBeVisible();
  // World is still there to reset: the button stays, with the focus back on it, and now asks about World alone.
  await expect(reset).toBeFocused();
  const rounds = () => page.evaluate(() => { const { scopes } = JSON.parse(localStorage.getItem('geofusion-v3')!); return [scopes.world.roundsPlayed ?? 0, scopes.china.roundsPlayed ?? 0]; });
  expect(await rounds()).toEqual([1, 0]);
  await reset.click();
  await expect(page.getByText('China skills reset.')).toHaveCount(0); // what the last one said goes as this one is asked
  await page.getByRole('alertdialog', { name: 'Reset your World skills?' }).getByRole('button', { name: 'Reset World skills' }).click();
  await expect(page.getByText('World skills reset.')).toBeFocused();
  expect(await rounds()).toEqual([0, 0]);
});

/** Until the page is still: a tap on one of Results' buttons scrolls it. */
const atRest = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    for (let still = 0, y = -1; still < 15; y = window.scrollY) {
      await new Promise(requestAnimationFrame);
      still = window.scrollY === y ? still + 1 : 0;
    }
  });

test('Results: a button for each part puts it just under them, with the focus on it', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  const buttons = bar.getByRole('button');
  await expect(buttons).toHaveText(['Leagues', 'Daily', 'Level', 'Skills', 'History']);
  const boxes = await buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect()).map(({ top, left, right, height }) => ({ top, left, right, height })));
  expect(new Set(boxes.map(({ top }) => Math.round(top))).size, 'one row').toBe(1);
  expect(boxes[0].left).toBeGreaterThanOrEqual(0);
  expect(boxes[4].right).toBeLessThanOrEqual(375);
  expect(Math.min(...boxes.map(({ height }) => height)), 'a finger’s size').toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page, 'Results');

  for (const [button, title] of [
    ['Level', 'Level'],
    ['History', 'World · recent rounds'],
    ['Daily', 'World · Daily'],
    ['Skills', 'World · skills'],
    ['Leagues', 'Leagues'],
  ]) {
    await bar.getByRole('button', { name: button }).click();
    await atRest(page);
    const heading = page.getByRole('heading', { level: 2, name: title });
    await expect(heading).toBeFocused();
    await expect(bar.locator('[aria-current="true"]')).toHaveText([button]);
    await expect(heading).toBeInViewport({ ratio: 1 });
    const [under, top] = [(await bar.boundingBox())!, (await heading.boundingBox())!];
    expect(top.y, `${button}: not under the bar`).toBeGreaterThanOrEqual(under.y + under.height);
  }
  // Leagues is at the very top.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // Scrolled by hand, the part being read is the one filled in.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bar.locator('[aria-current="true"]')).toHaveText(['History']);
  await expect(bar).toBeInViewport({ ratio: 1 });
});

test('Results: a button scrolls the page to its part, so it’s seen to be one long page (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  await expect(page.locator('.jump-bar button')).toHaveCount(5);
  await atRest(page);
  /** Presses a button. Until the page is still: each place it was seen at, and each button seen filled in. */
  const ride = (button: string): Promise<{ places: number[]; filled: string[] }> =>
    page.evaluate(async (name) => {
      const places = [window.scrollY];
      const filled = new Set<string>();
      [...document.querySelectorAll<HTMLElement>('.jump-bar button')].find((b) => b.textContent === name)!.click();
      for (let still = 0; still < 15; ) {
        await new Promise(requestAnimationFrame);
        still = window.scrollY === places[places.length - 1] ? still + 1 : 0;
        if (!still) places.push(window.scrollY);
        filled.add(document.querySelector('.jump-bar [aria-current]')!.textContent!);
      }
      return { places, filled: [...filled] };
    }, button);
  for (const [button, way] of [['History', 1], ['Level', -1], ['Skills', 1], ['Leagues', -1]] as const) {
    const { places, filled } = await ride(button);
    expect(places.length, `${button}: seen on its way (${places.join(', ')})`).toBeGreaterThan(4);
    expect(places.slice(1).every((y, n) => (y - places[n]) * way > 0), `${button}: straight there (${places.join(', ')})`).toBe(true);
    expect(filled, `${button}: the parts it passes aren’t filled in`).toEqual([button]);
  }
  // Asked for less motion, it's there at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await ride('History')).places).toHaveLength(2);
});

test('Results: while the page scrolls itself, taps still count, and a finger on it stops it', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const current = page.locator('.jump-bar [aria-current="true"]');
  await expect(current).toHaveText(['Leagues']);
  await atRest(page);
  /** Presses a button and, once the page moves, touches something else. No click follows: an iPhone drops it when the page has moved. */
  const touchOnTheWay = (button: string, other: string): Promise<void> =>
    page.evaluate(
      async ([name, selector]) => {
        const from = window.scrollY;
        [...document.querySelectorAll<HTMLElement>('.jump-bar button')].find((b) => b.textContent === name)!.click();
        while (window.scrollY === from) await new Promise(requestAnimationFrame);
        const target = document.querySelector(selector)!;
        const { x, y, width, height } = target.getBoundingClientRect();
        const finger = { clientX: x + width / 2, clientY: y + height / 2 };
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', ...finger }));
        await new Promise(requestAnimationFrame);
        target.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true, cancelable: true }), { changedTouches: [finger] }));
      },
      [button, other],
    );
  const y = () => page.evaluate(() => window.scrollY);

  // The same button twice: still there.
  await touchOnTheWay('History', '.jump-bar button:last-child');
  await atRest(page);
  await expect(current).toHaveText(['History']);
  await expect(page.getByRole('heading', { level: 2, name: 'World · recent rounds' })).toBeInViewport({ ratio: 1 });
  // Another one: there instead.
  await touchOnTheWay('Leagues', '.jump-bar button:nth-child(2)');
  await atRest(page);
  await expect(current).toHaveText(['Daily']);
  await expect(page.getByRole('heading', { level: 2, name: 'World · Daily', exact: true })).toBeFocused();
  // The other map: its page opens at the part asked for.
  await touchOnTheWay('Skills', '.scope-option:not(.active)');
  await expect(page).toHaveURL(/#\/results\/china$/);
  await expect(current).toHaveText(['Skills']);
  await expect(page.getByRole('heading', { level: 2, name: 'China · skills' })).toBeInViewport({ ratio: 1 });
  // The page itself: it stops there, and the part it stopped at is filled in.
  await touchOnTheWay('Leagues', 'main');
  const stopped = await y();
  expect(stopped).toBeGreaterThan(0);
  await atRest(page);
  expect(await y()).toBe(stopped);
  await expect(current).not.toHaveText(['Leagues']);
  // A tab.
  await touchOnTheWay('Leagues', '.tab-bar a');
  await expect(page).toHaveURL(/#\/china$/);
});

test('Results: the top bar stays in view however far the page is scrolled, with the buttons right under it (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const top = page.locator('.site-bar');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  await expect(bar.getByRole('button')).toHaveCount(5);
  // Not sticky: an iPhone then leaves both rows out for a frame at each jump, which no browser here shows.
  await expect(top).toHaveCSS('position', 'fixed');
  const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(end, 'a page that scrolls').toBeGreaterThan(400);
  for (const y of [0, 8, 120, end / 2, end]) {
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await expect(top, `at ${y}`).toBeInViewport({ ratio: 1 });
    await expect(bar, `at ${y}`).toBeInViewport({ ratio: 1 });
    const [above, under] = [(await top.locator('.scope-switch').boundingBox())!, (await bar.boundingBox())!];
    expect(under.y - (above.y + above.height), `at ${y}: one above the other`).toBeGreaterThanOrEqual(0);
    // Nothing lies over either: a tap would land (checked, not tapped).
    for (const name of ['Settings', 'EarthQuiz, Home']) await top.getByRole('link', { name }).click({ trial: true });
    await top.getByRole('button', { name: /China/ }).click({ trial: true });
    await bar.getByRole('button', { name: 'Skills' }).click({ trial: true });
  }
  // The other way: with the Tab key, nothing that has the focus is left behind the two bars.
  for (const name of ['Join a league', 'Start a league']) {
    const button = page.getByRole('button', { name });
    const y = await button.evaluate((el) => el.getBoundingClientRect().top + window.scrollY - 30);
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await button.focus();
    await expect.poll(async () => (await button.boundingBox())!.y - (await bar.boundingBox())!.y, name).toBeGreaterThanOrEqual(44);
  }
});

test('Results: World / 中国 switched from any part opens the other map at the same part (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  const current = bar.locator('[aria-current="true"]');
  const map = page.getByRole('group', { name: 'World or China' });
  for (const [part, china, world] of [
    ['Skills', 'China · skills', 'World · skills'],
    ['History', 'China · recent rounds', 'World · recent rounds'],
  ]) {
    await bar.getByRole('button', { name: part }).click();
    for (const [button, title] of [['China', china], ['World', world]]) {
      await map.getByRole('button', { name: button }).click();
      const heading = page.getByRole('heading', { level: 2, name: title });
      await expect(heading).toBeFocused();
      await expect(current, title).toHaveText([part]);
      await expect(heading).toBeInViewport({ ratio: 1 });
      const [under, at] = [(await bar.boundingBox())!, (await heading.boundingBox())!];
      expect(at.y, `${title}: not under the bars`).toBeGreaterThanOrEqual(under.y + under.height);
      // An iPhone reports for a moment where the page was before, then where it is: the part stays the one filled in.
      await page.evaluate(async () => {
        const y = window.scrollY;
        for (const to of [y - 300, y]) {
          window.scrollTo(0, to);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        }
      });
      await expect(current, title).toHaveText([part]);
    }
  }
  // Any other way in starts at the top: switched from there, the Results tab from a part, or by way of Games.
  const atTop = async (what: string): Promise<void> => {
    await expect(page.getByRole('heading', { level: 1, name: 'Results' }), what).toBeFocused();
    await expect(current, what).toHaveText(['Leagues']);
    expect(await page.evaluate(() => window.scrollY), what).toBe(0);
  };
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(current).toHaveText(['Leagues']);
  await map.getByRole('button', { name: 'China' }).click();
  await expect(page).toHaveURL(/#\/results\/china$/);
  await atTop('switched at the top');
  await page.goto('/#/results/world/level');
  await expect(current).toHaveText(['Level']);
  await tab(page, 'Results').click();
  await atTop('the Results tab');
  await bar.getByRole('button', { name: 'Skills' }).click();
  await tab(page, 'Games').click();
  await map.getByRole('button', { name: 'China' }).click();
  await tab(page, 'Results').click();
  await atTop('by way of Play');
});
