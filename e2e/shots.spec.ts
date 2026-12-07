// Phase 3 PR screenshots at 1280 px (desktop) and 390 px (phone). Not a check: runs only with SHOTS=1.
//   SHOTS=1 npx playwright test e2e/shots.spec.ts --project=desktop --project=phone
import { expect, Page, test } from '@playwright/test';

const DIR = 'docs/screenshots/phase3';

test.skip(!process.env.SHOTS, 'screenshots only on request (SHOTS=1)');

const shot = async (page: Page, project: string, name: string): Promise<void> => {
  await page.waitForTimeout(1200); // let the globe settle
  await page.screenshot({ path: `${DIR}/${project}-${name}.png` });
};

test('phase 3 screens', async ({ page }, info) => {
  test.setTimeout(240_000);
  const p = info.project.name;

  await page.goto('/#/sprint/world');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await shot(page, p, '3a-retired-notice');

  await page.goto('/#/learn/world/tables');
  await expect(page.getByRole('cell', { name: 'Kabul' })).toBeVisible();
  await shot(page, p, '3b-learn-tables');

  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await shot(page, p, '3c-play-world');
  await page.getByRole('group', { name: 'Region' }).getByRole('button', { name: 'Europe', exact: true }).click();
  await shot(page, p, '3c-play-europe');
  await page.goto('/#/china');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await shot(page, p, '3c-play-china');

  await page.goto('/#/classic/world/play');
  await expect(page.locator('.round-bar')).toBeVisible();
  await shot(page, p, '3d-classic-question');

  await page.goto('/#/silhouette/world/play');
  const field = page.locator('.name-picker-field');
  await expect(field).toBeVisible();
  for (const guess of ['Iceland', 'Chile']) {
    if (!(await page.locator('.guess-form').count())) break;
    await page.waitForTimeout(400);
    await field.click();
    await page.getByRole('searchbox', { name: 'Search places' }).fill(guess);
    await page.getByRole('dialog').locator('.name-picker-option').filter({ hasText: new RegExp(`^${guess}`) }).first().click();
    await page.keyboard.press('Enter');
  }
  await shot(page, p, '3e-silhouette-clues');

  await page.goto('/#/learn/world');
  await expect(page.locator('.learn-list')).toBeVisible();
  await shot(page, p, '3e-learn');

  await page.goto('/#/bigger/world/play');
  await expect(page.locator('.pair-option')).toHaveCount(2);
  await shot(page, p, '3f-bigger-question');

  await page.goto('/#/choice/world/all/play');
  await expect(page.locator('.choice-option')).toHaveCount(4);
  await shot(page, p, '3g-spot-it');
});
