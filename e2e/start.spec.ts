// Start screens (WM, 13 Dec 2026): Play always opens a game's start screen, each game's can be skipped
// ("Skip this screen next time"), every round bar has a ? with the rules and the same box, a round under
// way is never thrown away unasked, and the way back to Play is the same arrow at every stage.
import { expect, Page, test } from './fixtures';

/** A game's button on Play: Classic's card, or a tile. */
const tile = (page: Page, name: string) => page.locator('main').getByRole('button', { name: new RegExp(`^${name}`) }).first();
const play = (page: Page) => page.getByRole('button', { name: 'Play', exact: true });
const skipBox = (page: Page) => page.getByRole('checkbox', { name: 'Skip this screen next time' });
const roundBar = (page: Page) => page.locator('.round-bar');

test.describe('start screens', () => {
  test('every game opens at its start screen from Play, with Play and an unticked box', async ({ page }) => {
    for (const name of ['Classic', 'Pinpoint', 'Name It', 'Size Off', 'Silhouette']) {
      await page.goto('/');
      await tile(page, name).click();
      await expect(play(page)).toBeVisible();
      await expect(skipBox(page)).not.toBeChecked();
      await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
      await expect(roundBar(page)).toHaveCount(0);
    }
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(play(page)).toBeVisible();
    await expect(skipBox(page)).not.toBeChecked();
  });

  test('the box skips that game only, and Name It then starts with a Ready beat', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Name It').click();
    await skipBox(page).check();
    await page.getByRole('link', { name: 'EarthQuiz: back to Play' }).click();
    await expect(page).toHaveURL(/#\/$/);

    await tile(page, 'Name It').click();
    // Straight in: no clock runs behind "Ready", and no name can be picked yet.
    await expect(page.locator('.spot-ready')).toBeVisible();
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await expect(page.locator('.choice-option').first()).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.locator('.choice-option').first()).toHaveAttribute('aria-disabled', 'false');

    await page.locator('.round-bar .home-link').click();
    await tile(page, 'Silhouette').click();
    await expect(play(page)).toBeVisible();
    await expect(skipBox(page)).not.toBeChecked();
  });

  test('the ? in a round bar opens the rules, with the box that brings the start screen back', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Size Off').click();
    await skipBox(page).check();
    await play(page).click();
    await expect(page.locator('.pair-option')).toHaveCount(2);

    await roundBar(page).getByRole('button', { name: 'How it works' }).click();
    const sheet = page.getByRole('dialog', { name: 'How Size Off works' });
    await expect(sheet).toContainText('One wrong answer ends the chain');
    const box = sheet.getByRole('checkbox', { name: 'Skip the start screen next time' });
    await expect(box).toBeChecked();
    await box.uncheck();
    await sheet.getByRole('button', { name: 'Close' }).click();

    // Finish the chain (a chain under way would show the start screen whatever the box says).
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
    await tile(page, 'Size Off').click();
    await expect(play(page)).toBeVisible();
    await expect(skipBox(page)).not.toBeChecked();
  });

  test('every game has the ? in its round bar; the Daily keeps its own, with no box', async ({ page }) => {
    for (const hash of ['#/classic/world/play', '#/pinpoint/world/easy/all/play', '#/choice/world/all/play', '#/bigger/world/play', '#/silhouette/world/play', '#/characters/play']) {
      await page.goto(`/${hash}`);
      await roundBar(page).getByRole('button', { name: 'How it works' }).click();
      await expect(page.getByRole('dialog').getByRole('checkbox', { name: 'Skip the start screen next time' })).toBeVisible();
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    }
    await page.goto('/#/daily/world/play');
    // A first Daily shows how to play first.
    const first = page.getByRole('dialog', { name: 'How to play' }).getByRole('button', { name: 'Play' });
    await expect(first.or(roundBar(page))).toBeVisible();
    if (await first.isVisible()) await first.click();
    await roundBar(page).getByRole('button', { name: 'How to play' }).click();
    await expect(page.getByRole('dialog', { name: 'How to play' }).getByRole('checkbox')).toHaveCount(0);
  });

  test('a round under way shows the start screen even when it is skipped, and offers it', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Silhouette').click();
    await skipBox(page).check();
    await play(page).click();
    await expect(page.locator('.name-picker-field')).toBeVisible();
    await page.locator('.round-bar .home-link').click();
    await expect(page).toHaveURL(/#\/$/);

    await tile(page, 'Silhouette').click();
    await expect(page.getByRole('button', { name: /^Resume \(outline 1 of 5\)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Start a new round' })).toBeVisible();
    await expect(roundBar(page)).toHaveCount(0);
  });

  test('the arrow goes back to Play from a start screen and from a summary', async ({ page }) => {
    await page.goto('/#/china');
    await tile(page, 'Size Off').click();
    await expect(page.locator('.site-bar .logo')).toHaveCount(0);
    await page.getByRole('link', { name: 'EarthQuiz: back to Play' }).click();
    await expect(page).toHaveURL(/#\/china$/);
    await expect(page.locator('.site-bar .logo')).toBeVisible();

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
    await page.locator('.site-bar').getByRole('link', { name: 'EarthQuiz: back to Play' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test('Pinpoint opens at the difficulty last played', async ({ page }) => {
    await page.goto('/');
    await tile(page, 'Pinpoint').click();
    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    await play(page).click();
    await expect(roundBar(page)).toContainText('Hard');
    await page.locator('.round-bar .home-link').click();
    await tile(page, 'Pinpoint').click();
    await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });
});
