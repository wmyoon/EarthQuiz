// How a game starts (WM, 13 Dec 2026): Play opens the game with the Daily's see-through "How to play" window
// over it and one button, Play. Under Play, "Skip this screen next time", in every game (WM, 19 Dec 2026), and
// for that game only. A ? in the game brings the window back.
// A round left under way carries on from its tile, which says "Resume".
import { expect, Page, test } from './fixtures';

/** A game's button on Play: Classic's card, or a tile. */
const tile = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) }).first();
// Free Play's window has its own title (WM, 21 Dec 2026).
const intro = (page: Page) => page.getByRole('dialog', { name: /^(How to play|Practise the Daily)$/ });
const play = (page: Page) => intro(page).getByRole('button', { name: 'Play', exact: true });
const skipBox = (page: Page) => intro(page).getByRole('checkbox', { name: 'Skip this screen next time' });
const roundBar = (page: Page) => page.locator('.round-bar');
const help = (page: Page) => roundBar(page).getByRole('button', { name: 'How to play' });
/** What a game's window has to choose from, where it asks. */
const LEVELS: Record<string, string[]> = { Pinpoint: ['Well-known', 'Most', 'All', 'No borders'], 'Quick Pick': ['Well-known', 'Most'], Silhouette: ['Upright', 'Rotated'] };

test.describe('how a game starts', () => {
  test('every game opens behind the same window: how to play, Play, and nothing about scoring; put away, nothing has begun', async ({ page }) => {
    await page.goto('/#/');
    for (const [name, says] of [
      ['Free Play', ''],
      ['Pinpoint', ''],
      ['Quick Pick', ''],
      ['Size Off', 'Each correct answer builds your chain'],
      ['Silhouette', 'Each wrong guess gives a clue'],
    ]) {
      await tile(page, name).click();
      await expect(intro(page)).toHaveClass(/glass-dialog/);
      await expect(intro(page)).toHaveClass(/daily-intro/);
      await expect(intro(page).locator('.how-steps > li').first()).toBeVisible();
      // The title has the focus: on an iPhone the text under it was outlined in blue.
      await expect(intro(page).locator('.glass-body > h2')).toBeFocused();
      await expect(intro(page)).toContainText(says);
      await expect(intro(page).getByRole('button')).toHaveText([...(LEVELS[name] ?? []), 'Play']);
      await expect(intro(page)).not.toContainText(/5,000|points|score|\bmarks?\b|medal/i);
      // The game itself is behind it.
      await expect(roundBar(page)).toBeVisible();
      await expect(skipBox(page)).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/#\/$/);
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('In progress');
    }
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(intro(page)).toContainText('You get two tries.');
    await expect(intro(page).getByRole('button')).toHaveText(['Full names', 'Short names', 'Play']);
    await expect(skipBox(page)).not.toBeChecked();
  });

  test('a game with a setup can be skipped too: it starts at the level last played, and the setup stays up while it is changed', async ({ page }) => {
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await intro(page).getByRole('button', { name: 'Short names', exact: true }).click();
    await skipBox(page).check();
    await play(page).click();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(roundBar(page)).toContainText('Short names');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await skipBox(page).check();
    // Ticked, then another level: it draws a new round, and the window is still there for Play.
    await intro(page).getByRole('button', { name: 'All', exact: true }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    await expect(intro(page).getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(skipBox(page)).toBeChecked();
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/china');
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    await expect(roundBar(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('on the smallest iPhone, Play and the box under it are in view in a window with a setup', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 548 });
    for (const [home, name] of [['/#/', 'Pinpoint'], ['/#/', 'Quick Pick'], ['/#/', 'Silhouette'], ['/#/china', 'Silhouette'], ['/#/china', 'Characters']]) {
      await page.goto(home);
      await tile(page, name).click();
      await expect(play(page)).toBeInViewport({ ratio: 1 });
      await expect(skipBox(page)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  });

  test('what a round asks is chosen the same way in every game: its line stays on one line, and nothing in the window moves', async ({ page }) => {
    for (const [width, height] of [[390, 664], [375, 548], [320, 568]]) {
      await page.setViewportSize({ width, height });
      for (const [hash, label, levels] of [
        ['#/pinpoint/world/easy/all', 'Countries', 4],
        ['#/pinpoint/china/easy/all', 'Names', 3],
        ['#/choice/world/all', 'Countries', 2],
        ['#/characters', 'Names', 2],
        ['#/silhouette/world', 'Outlines', 2],
        ['#/silhouette/china', 'Outlines', 2],
      ] as const) {
        // (A Characters round behind its window carries on after a reload: start each one afresh.)
        await page.goto('/#/');
        await page.evaluate(() => sessionStorage.clear());
        await page.goto(`/${hash}`);
        const choice = intro(page).getByRole('group', { name: label });
        await expect(choice.getByRole('button')).toHaveCount(levels);
        const seen: string[] = [];
        for (let i = 0; i < levels; i += 1) {
          await choice.getByRole('button').nth(i).click();
          await expect(choice.getByRole('button').nth(i)).toHaveAttribute('aria-pressed', 'true');
          seen.push(
            await intro(page).evaluate((dialog) => {
              const line = dialog.querySelector('.setup-help')!;
              const box = [...dialog.querySelectorAll('button')].at(-1)!.getBoundingClientRect(); // Play
              const lines = Math.round(line.getBoundingClientRect().height / parseFloat(getComputedStyle(line).lineHeight));
              // (A switch wider than the window cuts its last name, though each has all its room.)
              const cut = [...dialog.querySelectorAll('.seg, .seg > button')].some((el) => el.scrollWidth > el.clientWidth);
              return `${lines} line, Play at ${Math.round(box.top)}, ${cut ? 'a name cut' : 'names whole'}, ${[dialog, dialog.querySelector('.glass-body')!].some((el) => el.scrollHeight > el.clientHeight + 1) ? 'scrolls' : 'no scroll'}`;
            }),
          );
        }
        expect(new Set(seen).size, `${hash} at ${width} × ${height}: ${seen.join(' / ')}`).toBe(1);
        expect(seen[0]).toMatch(/^1 line, .+ names whole, no scroll$/);
      }
    }
  });

  test('Quick Pick gives nothing away behind the window: map covered, names hidden, clock still', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Quick Pick').click();
    await expect(play(page)).toBeVisible();
    await expect(page.locator('.spot-ready')).toBeVisible();
    await expect(page.locator('.choice-option').first()).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await page.waitForTimeout(1500);
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await play(page).click();
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.locator('.choice-option').first()).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^(10|9)/);
  });

  test('the box skips that game only, and Quick Pick then starts with a Ready beat', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Quick Pick').click();
    await skipBox(page).check();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);

    await tile(page, 'Quick Pick').click();
    // Straight in: no clock runs behind "Ready", and no name can be picked yet.
    await expect(page.locator('.spot-ready')).toHaveText('Ready');
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await expect(page.locator('.choice-option').first()).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await tile(page, 'Size Off').click();
    await expect(play(page)).toBeVisible();
  });

  test('the ? in a game brings the window back, with the box; not the Daily’s', async ({ page }) => {
    await page.goto('/#/bigger/world/play');
    await expect(page.locator('.pair-option')).toHaveCount(2);
    await help(page).click();
    await expect(intro(page)).toContainText('Each correct answer builds your chain');
    await expect(intro(page).getByRole('button')).toHaveText(['Back to the game']);
    await skipBox(page).check();
    await intro(page).getByRole('button', { name: 'Back to the game' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.pair-option')).toHaveCount(2);

    for (const hash of ['#/classic/world/play', '#/choice/world/all/play', '#/silhouette/world/play']) {
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`/${hash}`);
      await help(page).click();
      await expect(intro(page).getByRole('checkbox', { name: 'Skip this screen next time' })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(roundBar(page)).toBeVisible(); // still in the game
    }
    for (const hash of ['#/pinpoint/world/easy/all/play', '#/characters/play']) {
      await page.evaluate(() => sessionStorage.clear());
      await page.goto(`/${hash}`);
      await help(page).click();
      await expect(intro(page).getByRole('button')).toHaveText(['Back to the game']);
      await expect(skipBox(page)).toBeVisible();
      await page.keyboard.press('Escape');
    }
    // The Daily has no window before it: its rules are behind the ? only, and there is nothing to skip.
    await page.goto('/#/daily/world/play');
    await expect(roundBar(page)).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    await help(page).click();
    await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
  });

  test('a round left under way carries on from its tile, which says Resume', async ({ page }) => {
    for (const [name, hash] of [['Size Off', 'bigger'], ['Silhouette', 'silhouette'], ['Pinpoint', 'pinpoint']] as const) {
      await page.goto('/#/');
      await tile(page, name).click();
      await play(page).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.locator('.round-bar .home-link').click();
      await page.getByRole('button', { name: 'Save and leave' }).click();
      await expect(tile(page, name).locator('.mode-tile-paused')).toHaveText('Resume');
      await tile(page, name).click();
      await expect(page).toHaveURL(new RegExp(`#/${hash}`));
      await expect(roundBar(page)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.evaluate(() => sessionStorage.clear());
    }
  });

  test('the arrow goes back to Play from a summary', async ({ page }) => {
    await page.goto('/#/bigger/world/play');
    await expect(page.locator('.pair-option')).toHaveCount(2);
    for (let i = 0; i < 80; i += 1) {
      await page.waitForTimeout(400);
      await page.keyboard.press('1');
      await expect(page.locator('.pair-value')).toHaveCount(2);
      const over = (await page.locator('.pair-window.miss').count()) > 0;
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
      if (over) break;
    }
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ in a row/ })).toBeVisible();
    await page.getByRole('link', { name: 'EarthQuiz: back to Games' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test('Pinpoint’s window holds its setup, and opens at the level last played', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await intro(page).getByRole('button', { name: 'All', exact: true }).click();
    await expect(intro(page).getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await play(page).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    // The ← asks first, the same in every game; nothing under the question quits.
    await expect(page.getByRole('button', { name: 'Quit round' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await expect(page.getByRole('dialog', { name: 'Leave this round?' }).getByRole('button')).toHaveText(['Keep playing', 'Save and leave', 'Quit round']);
    await page.getByRole('button', { name: 'Keep playing' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Quit round' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
    await tile(page, 'Pinpoint').click();
    await expect(intro(page).getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Characters asks its level in the window, starts on its first question, and remembers it', async ({ page }) => {
    await page.goto('/#/characters');
    await intro(page).getByRole('button', { name: 'Short names', exact: true }).click();
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.characters-prompt')).toBeFocused();
    await expect(roundBar(page)).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(intro(page).getByRole('button', { name: 'Short names', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Quick Pick keeps a round left under way, and a question left counts as time’s up', async ({ page }) => {
    for (const home of ['/#/', '/#/china']) {
      await page.goto(home);
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await tile(page, 'Quick Pick').click();
      await play(page).click();
      await expect(page.locator('.choice-option')).toHaveCount(4);
      await page.waitForTimeout(450);
      await page.keyboard.press('1');
      await page.waitForTimeout(450); // past the double-tap guard on Next
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await page.locator('.round-bar .home-link').click();
      await page.getByRole('button', { name: 'Save and leave' }).click();

      // Marked on its tile, and read out; the tile goes straight back in.
      const nameIt = tile(page, 'Quick Pick');
      await expect(nameIt.locator('.mode-tile-paused')).toHaveText('Resume');
      await expect(nameIt).toContainText('In progress');
      await nameIt.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await expect(page.locator('.spot-said')).toContainText('You were away: time’s up.');
      await expect(page.getByRole('button', { name: 'Next question →' })).toBeVisible();
      await page.evaluate(() => sessionStorage.clear());
    }
  });
});
