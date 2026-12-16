// An answer begun on whatever kind of question is showing, but not sent.
import { expect, Page } from '@playwright/test';

/** Types, picks or pins something, and says which kind of question it was. */
export const beginAnswer = async (page: Page): Promise<string> => {
  const kind = (await page.locator('.quiz-card h2').first().innerText()).trim();
  if (kind === 'Location') {
    const onGlobe = (await page.locator('.globe-canvas').count()) > 0;
    await page.locator(onGlobe ? '.globe-canvas' : '.world-map').first().focus();
    await page.keyboard.press('ArrowRight'); // on the flat map, a pin; the globe only turns (a pin dropped there is the answer)
    if (!onGlobe) await expect(page.getByText(/Pin at .*Press Enter to submit/)).toBeAttached();
  } else if (kind === 'Outline') {
    await page.locator('.name-picker-field').click();
    await page.getByRole('searchbox', { name: 'Search places' }).fill('a');
    await page.keyboard.press('Enter'); // the first match
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.name-picker-field')).not.toContainText('Tap to choose');
  } else if (kind === 'Chinese Name') {
    await page.keyboard.press('1');
    await expect(page.locator('.option-button.selected')).toHaveCount(1);
  } else {
    await page.locator('.answer-entry input').fill(kind === 'Capital' ? 'Atlantis' : '2m');
  }
  return kind;
};
