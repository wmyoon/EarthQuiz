// Pinpoint's region and difficulty (WM, 30 Dec 2026). Until then a region could only be played from the Passport, and
// only at Easy; and one round from there put Games back to Easy.
//
// 1. Pinpoint's window has a row under its difficulties, "Region", which opens a list of the map's regions. A choice
//    changes the window's title, its counts and the round behind it.
// 2. Games keeps the region with the difficulty, each map its own, and names it on Pinpoint's line. The row's
//    difficulty button opens "Difficulty and region", so someone who never sees the window can change both.
// 3. In the Passport, a region's Play has the player's own difficulty on a button beside it, which opens that
//    region's list of difficulties; Play starts there, and Games is left as it was.
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';
import { expectMainOnRight } from './layout';

const STORE = 'geofusion-v3';
/** A player as saved, before the app starts: on the flat map, which a test needn't wait for as it does for the globe. */
const player = (page: Page, settings: Record<string, unknown> = {}, more: Record<string, unknown> = {}): Promise<void> =>
  page.addInitScript(
    ([key, store]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(key, store);
    },
    [STORE, JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' }, ...settings }, ...more })] as const,
  );
const settings = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { settings?: Record<string, unknown> }).settings ?? {}, STORE);
/** What Games keeps for Pinpoint: its difficulty and its region, on each map. */
const kept = async (page: Page): Promise<string> => {
  const { pinTier, pinRegion } = (await settings(page)) as { pinTier?: Record<string, string>; pinRegion?: Record<string, string> };
  return JSON.stringify({ pinTier: pinTier ?? {}, pinRegion: pinRegion ?? {} });
};

/** Pinpoint's row on Games, its line there, and the button at its end that says its difficulty. */
const row = (page: Page) => page.locator('nav.mode-tiles .mode-pinpoint');
const line = (page: Page) => row(page).locator('.mode-tile-line');
const at = (page: Page, name: string) => page.getByRole('button', { name: `${name}, Pinpoint difficulty`, exact: true });
/** Pinpoint's window before a round, with its title, its difficulties, its region's row and Play. */
const intro = (page: Page) => page.getByRole('dialog', { name: /^Pinpoint Find / });
const title = (page: Page) => intro(page).locator('.glass-body > h2');
const level = (page: Page, name: string) => intro(page).getByRole('button', { name, exact: true });
const play = (page: Page) => intro(page).getByRole('button', { name: 'Play', exact: true });
/** A region's row, wherever it is: "Region", then the one chosen. */
const regionRow = (page: Page, region: string) => page.getByRole('button', { name: `Region ${region}`, exact: true });
/** The list of regions, and one of them. */
const regions = (page: Page) => page.getByRole('dialog', { name: 'Pinpoint Region', exact: true });
const region = (page: Page, name: string) => regions(page).getByRole('button', { name, exact: true });
/** The list Pinpoint's difficulty button opens on Games, and the Passport's beside a region's Play. */
const both = (page: Page) => page.getByRole('dialog', { name: 'Pinpoint Difficulty and region', exact: true });
const difficulties = (page: Page) => page.getByRole('dialog', { name: 'Pinpoint Difficulty', exact: true });
/** Out of a round begun in a test, to Games with nothing under way. */
const toGames = async (page: Page, home = '/#/'): Promise<void> => {
  await page.goto('/about');
  await page.evaluate(() => {
    for (const key of Object.keys(sessionStorage)) if (key !== 'seeded') sessionStorage.removeItem(key);
  });
  await page.goto(home);
  await expect(home.includes('passport') ? page.getByRole('button', { name: /^(Africa|West region):/ }) : row(page)).toBeVisible();
};
const expectNoAxeViolations = async (page: Page, what: string): Promise<void> => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(250); // let colour transitions finish
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${what}, ${colorScheme}`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
};

const WORLD = ['Whole world', 'Africa', 'Asia', 'Europe', 'North America', 'Oceania', 'South America'];
const CHINA = ['All of China', 'Larger only, 100,000 km² or more', 'Central region', 'East region', 'Hong Kong, Macau and Taiwan', 'Northeast region', 'West region'];

test.describe('Pinpoint’s region, in its window', () => {
  test('a row under the difficulties opens the list of regions; a choice changes the title, the counts and the round behind, and the list stays until Done', async ({ page }) => {
    await player(page);
    await page.goto('/#/');
    await row(page).locator('.mode-tile-play').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/all$/);
    await expect(title(page)).toHaveText('Pinpoint Find countries on the map');
    // Under the three difficulties, one row: "Region", and the whole world until one is chosen.
    await expect(intro(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Whole world▾', 'Play']);
    await expect(regionRow(page, 'Whole world')).toHaveAttribute('aria-haspopup', 'dialog');
    const [list, button] = [(await intro(page).locator('.level-list').boundingBox())!, (await regionRow(page, 'Whole world').boundingBox())!];
    expect(Math.abs(button.x - list.x) + Math.abs(button.width - list.width), 'as wide as the list of difficulties').toBeLessThanOrEqual(1);
    expect(button.y, 'under it').toBeGreaterThanOrEqual(list.y + list.height);
    expect(button.height).toBeGreaterThanOrEqual(44);
    await expectNoAxeViolations(page, 'Pinpoint’s window with its region');

    // The list: the game's name small, "Region", the whole world first, and one button. Nothing has changed yet.
    await regionRow(page, 'Whole world').click();
    await expect(regions(page).locator('.glass-body > h2')).toHaveText('Pinpoint Region');
    await expect(regions(page).getByRole('button')).toHaveText([...WORLD, 'Done']);
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Whole world']);
    await expect(regions(page).getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await expectNoAxeViolations(page, 'the list of regions');
    // A press chooses at once. The list stays, and behind it the window and its round are Europe's already.
    await region(page, 'Europe').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/europe$/);
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Europe']);
    await expect(title(page)).toHaveText('Pinpoint Find countries in Europe');
    // And another, with the list still up.
    await region(page, 'North America').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/north-america$/);
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['North America']);
    await region(page, 'Europe').click();
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Europe']);
    // Done puts the list away, and only the list: the window is still there, with Europe on its row and Europe's counts.
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await expect(regions(page)).toHaveCount(0);
    await expect(intro(page)).toBeVisible();
    await expect(intro(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Europe▾', 'Play']);
    await expect(level(page, 'Easy')).toHaveAccessibleDescription('28 countries, each over 3 million people.');
    await expect(level(page, 'Normal')).toHaveAccessibleDescription('All 46 countries and territories.');
    await expect(level(page, 'Hard')).toHaveAccessibleDescription('No borders: the 42 joined to another.');
    // The focus is on the window's title or on the row, never on the window itself: Safari on an iPhone then outlined all of it in blue.
    expect(await page.evaluate(() => document.activeElement?.matches('dialog[open] .glass-body > h2, .region-pick')), 'the focus after Done').toBe(true);
    // Escape, or a press beside the list, puts away the list alone too.
    await regionRow(page, 'Europe').click();
    await expect(regions(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(regions(page)).toHaveCount(0);
    await expect(intro(page)).toBeVisible();
    await regionRow(page, 'Europe').click();
    await regions(page).locator('.glass-body > h2').click();
    await expect(regions(page)).toHaveCount(0);
    await expect(intro(page)).toBeVisible();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/europe$/);
    // Nothing is kept until Play: Games still has the whole world at Easy.
    expect(await kept(page)).toBe('{"pinTier":{},"pinRegion":{}}');

    // A difficulty keeps the region; Hard has it too.
    await level(page, 'Hard').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/borderless\/europe$/);
    await expect(level(page, 'Hard')).toHaveAttribute('aria-pressed', 'true');
    await expect(regionRow(page, 'Europe')).toBeVisible();
    // Oceania has no Hard: it is grey, says which it has, and a press on it changes nothing.
    await regionRow(page, 'Europe').click();
    await expect(region(page, 'Oceania')).toHaveAttribute('aria-disabled', 'true');
    await expect(region(page, 'Oceania')).toHaveAccessibleDescription('Easy and Normal only');
    for (const name of WORLD.filter((name) => name !== 'Oceania')) await expect(region(page, name)).not.toHaveAttribute('aria-disabled');
    const oceania = (await region(page, 'Oceania').boundingBox())!;
    await page.mouse.click(oceania.x + oceania.width / 2, oceania.y + oceania.height / 2);
    await page.mouse.click(oceania.x + 200, oceania.y + oceania.height / 2); // and on its line
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Europe']);
    await expect(page).toHaveURL(/#\/pinpoint\/world\/borderless\/europe$/);
    await expectNoAxeViolations(page, 'the list of regions at Hard');
    await regions(page).getByRole('button', { name: 'Done' }).click();

    // Play begins that round, and Games keeps both.
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.round-bar')).toContainText('Pinpoint · Hard');
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page)).toBe('{"pinTier":{"world":"borderless"},"pinRegion":{"world":"europe"}}');
  });

  test('中国 has its own regions, the larger provinces among them, and keeps its own', async ({ page }) => {
    await player(page, { pinRegion: { world: 'asia' }, pinTier: { world: 'hard' } });
    await page.goto('/#/china');
    await row(page).locator('.mode-tile-play').click();
    await expect(page).toHaveURL(/#\/pinpoint\/china\/easy\/all$/);
    await expect(title(page)).toHaveText('Pinpoint Find provinces on the map');
    await expect(intro(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region All of China▾', 'Play']);
    await regionRow(page, 'All of China').click();
    await expect(regions(page).getByRole('button')).toHaveText([...CHINA, 'Done']);
    // Every region has every difficulty there.
    await expect(regions(page).locator('[aria-disabled]')).toHaveCount(0);
    await region(page, 'Larger only, 100,000 km² or more').click();
    await expect(page).toHaveURL(/#\/pinpoint\/china\/easy\/larger$/);
    await expect(title(page)).toHaveText('Pinpoint Find the larger provinces');
    await region(page, 'Hong Kong, Macau and Taiwan').click();
    await expect(title(page)).toHaveText('Pinpoint Find places in Hong Kong, Macau and Taiwan');
    await regions(page).getByRole('button', { name: 'Done' }).click();
    // The row has the short name; the list the long one.
    await expect(regionRow(page, 'Hong Kong, Macau and Taiwan')).toBeVisible();
    await regionRow(page, 'Hong Kong, Macau and Taiwan').click();
    await region(page, 'West region').click();
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await level(page, 'Normal').click();
    await expect(page).toHaveURL(/#\/pinpoint\/china\/medium\/west$/);
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page), 'the World’s are as they were').toBe('{"pinTier":{"world":"hard","china":"medium"},"pinRegion":{"world":"asia","china":"west"}}');
  });

  test('the window, its row and its list fit every phone, with the longest names; the list of regions needs no scrolling', async ({ page }) => {
    await player(page);
    const scrolls = (dialog: ReturnType<typeof intro>) => dialog.locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight);
    for (const [width, height] of [[390, 664], [375, 548], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      // The longest title (two lines), the longest region on the row, and the longest row of the list.
      for (const [address, name] of [
        ['/#/pinpoint/world/easy/north-america', 'North America'],
        ['/#/pinpoint/china/hard/hk-macau-taiwan', 'Hong Kong, Macau and Taiwan'],
        ['/#/pinpoint/china/hard/larger', 'Larger only'],
      ] as const) {
        const where = `${address} at ${width} × ${height}`;
        await page.goto(address);
        await expect(regionRow(page, name), where).toBeInViewport({ ratio: 1 });
        await expect(play(page), `${where}: Play`).toBeInViewport({ ratio: 1 });
        await expect(intro(page).getByRole('checkbox', { name: 'Skip this screen next time' }), `${where}: the box`).toBeInViewport({ ratio: 1 });
        expect(await scrolls(intro(page)), `${where}: the window scrolls`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${where}: sideways`).toBe(0);
        // The row's two parts don't run into one another, and its name isn't cut.
        const parts = await regionRow(page, name).evaluate((el) => {
          const [label, value] = [el.querySelector('.region-pick-label')!.getBoundingClientRect(), el.querySelector('.region-pick-value')!];
          return { gap: value.getBoundingClientRect().left - label.right, cut: value.scrollWidth - value.clientWidth };
        });
        expect(parts.gap, `${where}: between “Region” and the name`).toBeGreaterThanOrEqual(8);
        expect(parts.cut, `${where}: the name is whole`).toBeLessThanOrEqual(0);
        await regionRow(page, name).click();
        await expect(regions(page).getByRole('button').first(), `${where}: the list’s first`).toBeInViewport({ ratio: 1 });
        await expect(regions(page).getByRole('button', { name: 'Done' }), `${where}: the list’s Done`).toBeInViewport({ ratio: 1 });
        expect(await scrolls(regions(page)), `${where}: the list scrolls`).toBeLessThanOrEqual(1);
        const rows = await regions(page).locator('.level-row').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().height)));
        expect(Math.min(...rows), `${where}: a row a finger can press`).toBeGreaterThanOrEqual(44);
        await page.keyboard.press('Escape');
        await expect(regions(page)).toHaveCount(0);
      }
    }
  });

  test('with “Skip this screen next time” ticked the row on Games starts a round in the region kept; a change of region or difficulty keeps the window up', async ({ page }) => {
    await player(page, { skipStart: { pinpoint: true }, pinTier: { world: 'hard' }, pinRegion: { world: 'south-america' } });
    await page.goto('/#/');
    await expect(line(page)).toHaveText('Find countries in South America.');
    await row(page).locator('.mode-tile-play').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/south-america$/);
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.round-bar')).toContainText('Pinpoint · Normal');
    // Someone who does see the window, with its box ticked there: each change draws the next round's screen, and the
    // window, and the list over it, are there again.
    await toGames(page);
    await page.evaluate((key) => {
      const store = JSON.parse(localStorage.getItem(key)!) as { settings: { skipStart?: unknown } };
      delete store.settings.skipStart;
      localStorage.setItem(key, JSON.stringify(store));
    }, STORE);
    await page.reload();
    await row(page).locator('.mode-tile-play').click();
    await expect(title(page)).toHaveText('Pinpoint Find countries in South America');
    await intro(page).getByRole('checkbox', { name: 'Skip this screen next time' }).check();
    await regionRow(page, 'South America').click();
    await region(page, 'Africa').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/africa$/);
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Africa']);
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await expect(title(page)).toHaveText('Pinpoint Find countries in Africa');
    await level(page, 'Easy').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/africa$/);
    await expect(title(page)).toHaveText('Pinpoint Find countries in Africa');
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page)).toBe('{"pinTier":{"world":"easy"},"pinRegion":{"world":"africa"}}');
  });
});

test.describe('Pinpoint’s region, by keyboard', () => {
  test('the list keeps the focus on the region chosen, and Done or Escape puts it back on the Region row, in the window and on Games', { tag: '@desktop' }, async ({ page }) => {
    await player(page);
    await page.goto('/#/pinpoint/world/easy/all');
    await expect(intro(page)).toBeVisible();
    // Opened from the keyboard. A choice draws the window behind again, and the list with it: the focus is on the region chosen.
    await regionRow(page, 'Whole world').focus();
    await page.keyboard.press('Enter');
    await expect(regions(page)).toBeVisible();
    await region(page, 'Europe').focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/europe$/);
    await expect(region(page, 'Europe')).toHaveAttribute('aria-pressed', 'true');
    await expect(region(page, 'Europe')).toBeFocused();
    // And on the next, chosen with the list still up.
    await page.keyboard.press('Shift+Tab');
    await expect(region(page, 'Asia')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/asia$/);
    // Pressed says the list is the new one, drawn again with its window: the old list's Asia had the focus already.
    await expect(region(page, 'Asia')).toHaveAttribute('aria-pressed', 'true');
    await expect(region(page, 'Asia')).toBeFocused();
    // Escape: the focus is back on the Region row, which is a new one since the choice.
    await page.keyboard.press('Escape');
    await expect(regions(page)).toHaveCount(0);
    await expect(regionRow(page, 'Asia')).toBeFocused();
    // Opened and put away with Done, nothing chosen: on the row again.
    await page.keyboard.press('Enter');
    await expect(regions(page)).toBeVisible();
    await regions(page).getByRole('button', { name: 'Done' }).focus();
    await page.keyboard.press('Enter');
    await expect(regions(page)).toHaveCount(0);
    await expect(regionRow(page, 'Asia')).toBeFocused();
    // The window is still the one in front: Escape now leaves it.
    await expect(intro(page)).toBeVisible();

    // On Games, in “Difficulty and region”.
    await toGames(page);
    await at(page, 'Easy').focus();
    await page.keyboard.press('Enter');
    await expect(both(page)).toBeVisible();
    await regionRow(page, 'Whole world').focus();
    await page.keyboard.press('Enter');
    await region(page, 'Africa').focus();
    await page.keyboard.press('Enter');
    await expect(region(page, 'Africa')).toHaveAttribute('aria-pressed', 'true');
    await expect(region(page, 'Africa')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(regions(page)).toHaveCount(0);
    await expect(both(page)).toBeVisible();
    await expect(regionRow(page, 'Africa')).toBeFocused();
    // Escape again puts away the first list, and the focus is on the button that opened it.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(at(page, 'Easy')).toBeFocused();
    expect(await kept(page)).toBe('{"pinTier":{},"pinRegion":{"world":"africa"}}');
  });
});

test.describe('Pinpoint’s region, on Games', () => {
  test('Pinpoint’s line names the region kept, and its row plays there; its difficulty button opens “Difficulty and region”, where both are changed and kept as they are pressed', async ({ page }) => {
    await player(page);
    await page.goto('/#/');
    // The whole world: the line is as it always was.
    await expect(line(page)).toHaveText('Can you find Paraguay on the globe?');
    await at(page, 'Easy').click();
    await expect(both(page).locator('.glass-body > h2')).toHaveText('Pinpoint Difficulty and region');
    await expect(both(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Whole world▾', 'Done']);
    // With two things in it, the list of difficulties has its label, as in the game's window.
    await expect(both(page).locator('.results-label')).toHaveText(['Difficulty']);
    await expectNoAxeViolations(page, 'Difficulty and region');
    await regionRow(page, 'Whole world').click();
    await expect(regions(page).getByRole('button')).toHaveText([...WORLD, 'Done']);
    await region(page, 'Europe').click();
    // Kept at once, with both lists still up, and Games behind them says so already.
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Europe']);
    expect(await kept(page)).toBe('{"pinTier":{},"pinRegion":{"world":"europe"}}');
    await expect(line(page)).toHaveText('Find countries in Europe.');
    await expect(page).toHaveURL(/#\/$/);
    // Done: back at the first list, which has Europe on its row and Europe's counts.
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await expect(regions(page)).toHaveCount(0);
    await expect(both(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Europe▾', 'Done']);
    await expect(both(page).getByRole('button', { name: 'Easy', exact: true })).toHaveAccessibleDescription('28 countries, each over 3 million people.');
    await expect(both(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAccessibleDescription('No borders: the 42 joined to another.');
    await both(page).getByRole('button', { name: 'Normal', exact: true }).click();
    expect(await kept(page)).toBe('{"pinTier":{"world":"hard"},"pinRegion":{"world":"europe"}}');
    await both(page).getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(at(page, 'Normal')).toBeVisible();
    // The row plays there: the window is Europe's, at Normal.
    await row(page).locator('.mode-tile-play').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/europe$/);
    await expect(title(page)).toHaveText('Pinpoint Find countries in Europe');
    await expect(level(page, 'Normal')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);
    // It is still there after a reload. 中国 has its own, untouched.
    await page.reload();
    await expect(line(page)).toHaveText('Find countries in Europe.');
    await page.goto('/#/china');
    await expect(line(page)).toHaveText('Can you find Guizhou on the map?');
    await at(page, 'Easy').click();
    await expect(both(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region All of China▾', 'Done']);
    await regionRow(page, 'All of China').click();
    await expect(regions(page).getByRole('button')).toHaveText([...CHINA, 'Done']);
    for (const [name, says] of [
      ['West region', 'Find places in the West region.'],
      ['Larger only, 100,000 km² or more', 'Find the larger provinces.'],
      ['Hong Kong, Macau and Taiwan', 'Find places in Hong Kong, Macau and Taiwan.'],
    ]) {
      await region(page, name).click();
      await expect(line(page)).toHaveText(says);
    }
    expect(await kept(page)).toBe('{"pinTier":{"world":"hard"},"pinRegion":{"world":"europe","china":"hk-macau-taiwan"}}');
    // Back to the whole map: the line is the usual one again.
    await region(page, 'All of China').click();
    await expect(line(page)).toHaveText('Can you find Guizhou on the map?');
    await page.keyboard.press('Escape');
    await expect(regions(page)).toHaveCount(0);
    await expect(both(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Oceania has no Hard: kept, its list has Easy and Normal; at Hard it can’t be chosen; and Hard taken elsewhere puts Games on the whole world', async ({ page }) => {
    await player(page, { pinTier: { world: 'hard' }, pinRegion: { world: 'oceania' } });
    await page.goto('/#/');
    await expect(line(page)).toHaveText('Find countries in Oceania.');
    await at(page, 'Normal').click();
    await expect(both(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Region Oceania▾', 'Done']);
    await expect(both(page).getByRole('button', { name: 'Normal', exact: true })).toHaveAccessibleDescription('All 19 countries and territories.');
    // Another region has Hard.
    await regionRow(page, 'Oceania').click();
    await region(page, 'Asia').click();
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await expect(both(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Asia▾', 'Done']);
    await both(page).getByRole('button', { name: 'Hard', exact: true }).click();
    // At Hard, Oceania is grey in the list and a press on it does nothing.
    await regionRow(page, 'Asia').click();
    await expect(region(page, 'Oceania')).toHaveAccessibleDescription('Easy and Normal only');
    const oceania = (await region(page, 'Oceania').boundingBox())!;
    await page.mouse.click(oceania.x + oceania.width / 2, oceania.y + oceania.height / 2);
    await expect(regions(page).getByRole('button', { pressed: true })).toHaveText(['Asia']);
    expect(await kept(page)).toBe('{"pinTier":{"world":"borderless"},"pinRegion":{"world":"asia"}}');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Oceania kept at Normal, and Hard taken in the Passport, at Africa: Games is at Hard, on the whole world.
    await page.evaluate((key) => {
      const store = JSON.parse(localStorage.getItem(key)!) as { settings: Record<string, unknown> };
      store.settings = { ...store.settings, pinTier: { world: 'hard' }, pinRegion: { world: 'oceania' } };
      localStorage.setItem(key, JSON.stringify(store));
    }, STORE);
    await page.goto('/#/passport/world');
    await page.getByRole('button', { name: /^Africa:/ }).click();
    await page.getByRole('button', { name: 'Normal, Pinpoint difficulty', exact: true }).click();
    await difficulties(page).getByRole('button', { name: 'Hard', exact: true }).click();
    await difficulties(page).getByRole('button', { name: 'Done' }).click();
    expect(await kept(page)).toBe('{"pinTier":{"world":"borderless"},"pinRegion":{"world":"all"}}');
    await page.goto('/#/');
    await expect(line(page)).toHaveText('Can you find Paraguay on the globe?');
    await expect(at(page, 'Hard')).toBeVisible();
  });

  test('a round left under way keeps its own region on the row, and the longest line fits the narrowest phone', async ({ page }) => {
    await player(page, { pinRegion: { world: 'north-america', china: 'hk-macau-taiwan' } });
    await page.setViewportSize({ width: 320, height: 568 });
    for (const [home, says] of [['/#/', 'Find countries in North America.'], ['/#/china', 'Find places in Hong Kong, Macau and Taiwan.']] as const) {
      await page.goto(home);
      await expect(line(page)).toHaveText(says);
      // Whole, on one line as every game's is: inside its row, not under the difficulty's button, and the page no wider for it.
      const fits = await row(page).evaluate((el) => {
        const words = el.querySelector('.mode-tile-line')!;
        const [box, sentence, button, whole] = [words, words.querySelector('.mode-tile-sentence') ?? words, el.querySelector('.mode-tile-difficulty')!, el].map((part) => part.getBoundingClientRect());
        return {
          lines: Math.round(box.height / parseFloat(getComputedStyle(words).lineHeight)),
          out: Math.max(0, Math.ceil(sentence.right - whole.right)),
          under: sentence.right > button.left && sentence.bottom > button.top && sentence.top < button.bottom,
          wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          spare: Math.floor(whole.right - sentence.right),
        };
      });
      expect({ ...fits, spare: fits.spare >= 0 }, `${home}: ${JSON.stringify(fits)}`).toEqual({ lines: 1, out: 0, under: false, wide: 0, spare: true });
    }
    // A round of Africa begun from a link and left: the row resumes it, and says Africa, not the region kept.
    await page.goto('/#/pinpoint/world/easy/africa');
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    await page.goto('/#/');
    await expect(row(page).locator('.mode-tile-paused')).toBeVisible();
    await expect(line(page)).toHaveText('In progress. Find countries in Africa.');
    await row(page).locator('.mode-tile-play').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/africa$/);
    // The link's round changed nothing that Games keeps.
    expect(await kept(page)).toBe('{"pinTier":{},"pinRegion":{"world":"north-america","china":"hk-macau-taiwan"}}');
  });
});

test.describe('Pinpoint from the Passport', () => {
  test('a region’s Play has the player’s difficulty on a button beside it; its list changes it, with the region’s counts; Play starts there and Games keeps its own region', async ({ page }) => {
    await player(page, { pinTier: { world: 'hard' }, pinRegion: { world: 'asia' } });
    await page.goto('/#/passport/world');
    await page.getByRole('button', { name: /^Europe:/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Europe', exact: true });
    const [own, go] = [sheet.getByRole('button', { name: 'Normal, Pinpoint difficulty', exact: true }), sheet.getByRole('button', { name: 'Play Pinpoint: Europe' })];
    // Side by side at the foot: the difficulty, then Play, the main one, on the right; each a finger's height.
    await expect(sheet.locator('.region-play').getByRole('button')).toHaveText(['Normal▾', 'Play Pinpoint: Europe']);
    await expect(own).toHaveAttribute('aria-haspopup', 'dialog');
    await expectMainOnRight(go, own);
    for (const button of [own, go]) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expectNoAxeViolations(page, 'a region’s page with its difficulty');
    // Its list: Pinpoint's difficulties with Europe's counts, and no region to choose, as this is Europe's page.
    await own.click();
    await expect(difficulties(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Done']);
    await expect(difficulties(page).getByRole('button', { pressed: true })).toHaveText(['Normal']);
    await expect(difficulties(page).getByRole('button', { name: 'Easy', exact: true })).toHaveAccessibleDescription('28 countries, each over 3 million people.');
    await expect(difficulties(page).getByRole('button', { name: 'Normal', exact: true })).toHaveAccessibleDescription('All 46 countries and territories.');
    await expect(difficulties(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAccessibleDescription('No borders: the 42 joined to another.');
    await expectNoAxeViolations(page, 'a region’s list of difficulties');
    // A press is kept at once, as on Games: it is the player's difficulty, and Games' region is left alone.
    await difficulties(page).getByRole('button', { name: 'Hard', exact: true }).click();
    expect(await kept(page)).toBe('{"pinTier":{"world":"borderless"},"pinRegion":{"world":"asia"}}');
    await difficulties(page).getByRole('button', { name: 'Done' }).click();
    await expect(difficulties(page)).toHaveCount(0);
    // The region's page is still there, with no outline round it (Safari on an iPhone gives it the focus), and its button says Hard.
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveCSS('outline-style', 'none');
    await expect(sheet.locator('.region-play').getByRole('button')).toHaveText(['Hard▾', 'Play Pinpoint: Europe']);
    // Play: Europe's window at Hard. Play there, and Games still has Asia.
    await go.click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/borderless\/europe$/);
    await expect(title(page)).toHaveText('Pinpoint Find countries in Europe');
    await expect(level(page, 'Hard')).toHaveAttribute('aria-pressed', 'true');
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page)).toBe('{"pinTier":{"world":"borderless"},"pinRegion":{"world":"asia"}}');
    await toGames(page);
    await expect(line(page)).toHaveText('Find countries in Asia.');
    await expect(at(page, 'Hard')).toBeVisible();
  });

  test('a round from the Passport no longer puts Games back to Easy; a difficulty or a region chosen in its window is kept', async ({ page }) => {
    await player(page, { pinTier: { world: 'borderless' } });
    await page.goto('/#/passport/world');
    await page.getByRole('button', { name: /^Africa:/ }).click();
    await page.getByRole('button', { name: 'Play Pinpoint: Africa' }).click();
    // At the player's Hard, where it was always Easy.
    await expect(page).toHaveURL(/#\/pinpoint\/world\/borderless\/africa$/);
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page), 'Games is as it was').toBe('{"pinTier":{"world":"borderless"},"pinRegion":{}}');

    // Oceania has no Hard: the button says Normal, the nearest it has, and the round is at Normal, for that round alone.
    await toGames(page, '/#/passport/world');
    await page.getByRole('button', { name: /^Oceania:/ }).click();
    const oceania = page.getByRole('dialog', { name: 'Oceania', exact: true });
    await expect(oceania.locator('.region-play').getByRole('button')).toHaveText(['Normal▾', 'Play Pinpoint: Oceania']);
    await oceania.getByRole('button', { name: 'Normal, Pinpoint difficulty', exact: true }).click();
    await expect(difficulties(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Done']);
    await page.keyboard.press('Escape');
    await expect(oceania).toBeVisible();
    await oceania.getByRole('button', { name: 'Play Pinpoint: Oceania' }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/oceania$/);
    await expect(intro(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Region Oceania▾', 'Play']);
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page), 'still at Hard').toBe('{"pinTier":{"world":"borderless"},"pinRegion":{}}');

    // A difficulty pressed in the window of a Passport round is the player's from then on; the region is not Games'.
    await toGames(page, '/#/passport/world');
    await page.getByRole('button', { name: /^Asia:/ }).click();
    await page.getByRole('button', { name: 'Play Pinpoint: Asia' }).click();
    await level(page, 'Easy').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/asia$/);
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page)).toBe('{"pinTier":{"world":"easy"},"pinRegion":{}}');
    // A region chosen in the window's list is: the player chose it there.
    await toGames(page, '/#/passport/world');
    await page.getByRole('button', { name: /^Asia:/ }).click();
    await page.getByRole('button', { name: 'Play Pinpoint: Asia' }).click();
    await regionRow(page, 'Asia').click();
    await region(page, 'South America').click();
    await regions(page).getByRole('button', { name: 'Done' }).click();
    await play(page).click();
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    expect(await kept(page)).toBe('{"pinTier":{"world":"easy"},"pinRegion":{"world":"south-america"}}');
  });

  test('with “Skip this screen next time” ticked the round starts at the player’s difficulty; 中国’s regions have the button too, and the longest name fits the narrowest phone', async ({ page }) => {
    await player(page, { skipStart: { pinpoint: true }, pinTier: { world: 'hard', china: 'medium' } });
    await page.goto('/#/passport/world');
    await page.getByRole('button', { name: /^South America:/ }).click();
    await page.getByRole('button', { name: 'Play Pinpoint: South America' }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/south-america$/);
    await expect(page.locator('.quiz-card h2').first()).toHaveText('Location');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.round-bar')).toContainText('Pinpoint · Normal');
    expect(await kept(page)).toBe('{"pinTier":{"world":"hard","china":"medium"},"pinRegion":{}}');

    await toGames(page, '/#/passport/china');
    for (const [width, height] of [[390, 664], [375, 548], [360, 640], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await page.getByRole('button', { name: /^Hong Kong, Macau and Taiwan:/ }).click();
      const sheet = page.getByRole('dialog', { name: 'Hong Kong, Macau and Taiwan', exact: true });
      const [own, go] = [sheet.getByRole('button', { name: 'Normal, Pinpoint difficulty', exact: true }), sheet.getByRole('button', { name: 'Play Pinpoint: Hong Kong, Macau and Taiwan' })];
      await expectMainOnRight(go, own);
      for (const button of [own, go]) await expect(button, `at ${width} px`).toBeInViewport({ ratio: 1 });
      // Play's words are whole: on two lines, and on three on the narrowest phone beside "Normal", the longest
      // difficulty (four, before the buttons' sides gave way there). The difficulty's button is as tall.
      expect(await go.evaluate((el) => el.scrollWidth - el.clientWidth), `at ${width} px: Play is whole`).toBeLessThanOrEqual(0);
      expect((await go.boundingBox())!.height, `at ${width} px: Play’s lines`).toBeLessThanOrEqual(width > 320 ? 66 : 88);
      expect(Math.abs((await own.boundingBox())!.height - (await go.boundingBox())!.height), `at ${width} px: one height`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `at ${width} px: sideways`).toBe(0);
      await own.click();
      // 中国's difficulties say how a place is named, the same in every region.
      await expect(difficulties(page).getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Done']);
      await expect(difficulties(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAccessibleDescription('In Chinese, in full (吉林省) or short (吉).');
      await expect(difficulties(page).getByRole('button', { name: 'Done' })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
      await sheet.getByRole('button', { name: 'Close' }).click();
      await expect(sheet).toBeHidden();
    }
  });
});
