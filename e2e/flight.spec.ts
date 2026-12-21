// Capital Flight (21 Dec 2026): from its tile on Play to the summary, on the phone.
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';

const axeViolations = async (page: Page): Promise<string[]> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

/** The reveal's list of the four, furthest first: each row's distance in km. */
const distances = async (page: Page): Promise<number[]> =>
  (await page.locator('.flight-list .flight-km').allInnerTexts()).map((text) => Number(text.replace(/[^\d]/g, '')));

test.describe('capital flight', () => {
  test('pick the furthest of four: a reveal furthest first, a refresh brings a new question, and a summary', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/');
    // New on its tile until a game of it is finished; Silhouette at the far right (WM, 21 Dec 2026).
    const tile = page.locator('nav.mode-tiles .mode-flight');
    await expect(tile.locator('.mode-tile-new')).toHaveText('New');
    await expect(page.getByRole('button', { name: /^Capital Flight New\. Which capital/ })).toBeVisible();
    await expect(page.locator('nav.mode-tiles .mode-tile').last()).toHaveClass(/\bmode-silhouette\b/);
    await page.getByRole('button', { name: /^Capital Flight/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Which is furthest from / })).toBeVisible();
    // No level or points above the question (WM, 21 Dec 2026); the summary shows each question's level.
    await expect(page.locator('.quiz-card .eyebrow')).toHaveCount(0);
    await expect(page.locator('.round-bar')).toContainText('1/5');
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    await expect(choices).toHaveCount(4);
    expect(await axeViolations(page), 'axe on the question').toEqual([]);

    // Refresh before answering: the question is replaced, and says so.
    const asked = await page.getByRole('heading', { name: /^Which is furthest from / }).innerText();
    await page.reload();
    await expect(page.locator('.away-note')).toContainText('here’s a new question');
    await expect(page.locator('.round-bar')).toContainText('1/5');
    expect(asked).toBeTruthy();

    for (let i = 0; i < 5; i += 1) {
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      // The reveal: the four, furthest first, with the furthest ticked, and the points for the pick.
      await expect(page.locator('.flight-list li')).toHaveCount(4);
      const km = await distances(page);
      expect([...km].sort((a, b) => b - a)).toEqual(km);
      await expect(page.locator('.flight-list li').first()).toContainText('✓');
      await expect(page.locator('.feedback')).toContainText(/is furthest\./);
      if (i === 0) {
        await expect(page.locator('.flight-globe-hint')).toContainText('Drag to turn');
        expect(await axeViolations(page), 'axe on the reveal').toEqual([]);
      }
      if (i < 4) await page.getByRole('button', { name: 'Next question →' }).click();
      else await page.getByRole('button', { name: 'See results' }).click();
      if (i < 4) await expect(page.locator('.round-bar')).toContainText(`${i + 2}/5`);
    }

    await expect(page.getByRole('heading', { name: /\/ 5,000/ })).toBeVisible();
    await expect(page.getByText(/of 5 correct/)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Progress to level/ })).toBeVisible();
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(5);
    // Two easy, two medium, then one hard (WM, 21 Dec 2026).
    const levels = (await page.locator('.answer-rows .answer-row-what').allInnerTexts()).map((text) => text.split(' · ').pop());
    expect(levels).toEqual(['easy', 'easy', 'medium', 'medium', 'hard']);
    await rows.first().click();
    // "Your pick" only when it wasn't the furthest; the furthest always.
    await expect(page.getByRole('dialog').locator('dt').first()).toHaveText(/^(Your pick|Furthest)$/);
    await expect(page.getByRole('dialog').locator('dt').last()).toHaveText('Furthest');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    expect(await axeViolations(page), 'axe on the summary').toEqual([]);

    // Played once: no longer New.
    await page.goto('/');
    await expect(page.getByRole('button', { name: /^Capital Flight Which capital/ })).toBeVisible();
    await expect(tile.locator('.mode-tile-new')).toHaveCount(0);
  });

  test('China: zooming in on an answer leaves the next question as it was (WM, 21 Dec 2026)', async ({ page }) => {
    await page.goto('/#/flight/china');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    await expect(choices).toHaveCount(4);
    await page.waitForTimeout(400); // past the double-tap guard
    await choices.first().click();
    const zoomIn = page.getByRole('button', { name: 'Zoom in' });
    const zoomOut = page.getByRole('button', { name: 'Zoom out' });
    await expect(zoomOut).toBeDisabled();
    await zoomIn.click();
    await zoomIn.click();
    await expect(zoomOut).toBeEnabled();
    await page.getByRole('button', { name: 'Next question →' }).click();
    await expect(page.locator('.round-bar')).toContainText('2/5');
    await expect(zoomIn).toHaveCount(0);
    await page.waitForTimeout(400);
    await choices.first().click();
    // Back to the globe's own view: nothing to zoom out of.
    await expect(zoomOut).toBeDisabled();
  });
});
