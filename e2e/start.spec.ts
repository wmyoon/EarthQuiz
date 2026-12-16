// How a game starts (WM, 13 Dec 2026): Play opens the game with the Daily's see-through "How to play" window
// over it and one button, Play. Under Play, "Skip this screen next time", per game; a game with a setup
// (Pinpoint, Characters) has it in the window and is never skipped. A ? in the game brings the window back.
// A round left under way carries on from its tile, which says "Resume".
import { expect, Page, test } from './fixtures';

/** A game's button on Play: Classic's card, or a tile. */
const tile = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) }).first();
const intro = (page: Page) => page.getByRole('dialog', { name: 'How to play' });
const play = (page: Page) => intro(page).getByRole('button', { name: 'Play', exact: true });
const skipBox = (page: Page) => intro(page).getByRole('checkbox', { name: 'Skip this screen next time' });
const roundBar = (page: Page) => page.locator('.round-bar');
const help = (page: Page) => roundBar(page).getByRole('button', { name: 'How to play' });

test.describe('how a game starts', () => {
  test('every game opens behind the same window: how to play, Play, and nothing about scoring; put away, nothing has begun', async ({ page }) => {
    await page.goto('/');
    for (const [name, says] of [
      ['Classic', ''],
      ['Pinpoint', ''],
      ['Name It', ''],
      ['Size Off', 'Each correct answer builds your chain'],
      ['Silhouette', 'Each wrong guess gives a clue'],
    ]) {
      await tile(page, name).click();
      await expect(intro(page)).toHaveClass(/glass-dialog/);
      await expect(intro(page)).toHaveClass(/daily-intro/);
      await expect(intro(page).locator('.how-steps > li').first()).toBeVisible();
      await expect(intro(page)).toContainText(says);
      await expect(intro(page).getByRole('button')).toHaveText(name === 'Pinpoint' ? ['Easy', 'Normal', 'Hard', 'Play'] : ['Play']);
      await expect(intro(page)).not.toContainText(/5,000|points|score/i);
      // The game itself is behind it.
      await expect(roundBar(page)).toBeVisible();
      if (name === 'Pinpoint') await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
      else await expect(skipBox(page)).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/#\/$/);
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('In progress');
    }
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(intro(page)).toContainText('You get two tries.');
    await expect(intro(page).getByRole('button')).toHaveText(['Easy', 'Advanced', 'Play']);
    await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
  });

  test('Name It gives nothing away behind the window: map covered, names hidden, clock still', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Name It').click();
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

  test('the box skips that game only, and Name It then starts with a Ready beat', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Name It').click();
    await skipBox(page).check();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);

    await tile(page, 'Name It').click();
    // Straight in: no clock runs behind "Ready", and no name can be picked yet.
    await expect(page.locator('.spot-ready')).toHaveText('Ready');
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await expect(page.locator('.choice-option').first()).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/');
    await tile(page, 'Size Off').click();
    await expect(play(page)).toBeVisible();
  });

  test('the ? in a game brings the window back, with the box; a game with a setup has no box', async ({ page }) => {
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
      await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
      await page.keyboard.press('Escape');
    }
    await page.goto('/#/daily/world/play');
    // A first Daily shows how to play first.
    const first = intro(page).getByRole('button', { name: 'Play' });
    await expect(first.or(roundBar(page)).first()).toBeVisible();
    if (await first.isVisible()) await first.click();
    await help(page).click();
    await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
  });

  test('a round left under way carries on from its tile, which says Resume', async ({ page }) => {
    for (const [name, hash] of [['Size Off', 'bigger'], ['Silhouette', 'silhouette'], ['Pinpoint', 'pinpoint']] as const) {
      await page.goto('/');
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
      const over = (await page.locator('.feedback.miss').count()) > 0;
      await page.keyboard.press('Enter');
      if (over) break;
    }
    await expect(page.getByRole('heading', { name: /Chain of \d+/ })).toBeVisible();
    await page.getByRole('link', { name: 'EarthQuiz: back to Play' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test('Pinpoint’s window holds its setup, and opens at the difficulty last played', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Pinpoint').click();
    await intro(page).getByRole('button', { name: 'Hard', exact: true }).click();
    await expect(intro(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(intro(page).getByLabel('Region')).toBeVisible();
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
    await expect(intro(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Characters asks its level in the window, starts on its first question, and remembers it', async ({ page }) => {
    await page.goto('/#/characters');
    await intro(page).getByRole('button', { name: 'Advanced', exact: true }).click();
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.characters-prompt')).toBeFocused();
    await expect(roundBar(page)).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(intro(page).getByRole('button', { name: 'Advanced', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Name It keeps a round left under way, and a question left counts as time’s up', async ({ page }) => {
    for (const home of ['/', '/#/china']) {
      await page.goto(home);
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await tile(page, 'Name It').click();
      await play(page).click();
      await expect(page.locator('.choice-option')).toHaveCount(4);
      await page.waitForTimeout(450);
      await page.keyboard.press('1');
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await page.locator('.round-bar .home-link').click();
      await page.getByRole('button', { name: 'Save and leave' }).click();

      // Marked on its tile, and read out; the tile goes straight back in.
      const nameIt = tile(page, 'Name It');
      await expect(nameIt.locator('.mode-tile-paused')).toHaveText('Resume');
      await expect(nameIt).toContainText('In progress');
      await nameIt.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await expect(page.locator('.feedback')).toContainText('Time’s up');
      await expect(page.getByRole('button', { name: 'Next question →' })).toBeVisible();
      await page.evaluate(() => sessionStorage.clear());
    }
  });
});
