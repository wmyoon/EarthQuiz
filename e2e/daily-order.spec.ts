// From its set day the Daily asks its questions in one order (the Daily plan, package 9; WM, 22 Dec 2026): Outline,
// Capital, Population, Area, then the pin; in 中国 the pin last, after four of its five other kinds. Until that day
// the first draw runs, which shuffled them. The rules of the draw itself (no place twice in 14 days and the rest)
// are proved on three years of days in scripts/tests/daily-draw.test.ts.
import { DAILY_ORDER_FROM } from '../src/api/contract';
import { expect, Page, test } from './fixtures';

const KIND = /^(Outline|Location|Capital|Population|Area|Chinese name)$/;
const heading = (page: Page) => page.locator('.quiz-card h2').first();
const dayBefore = new Date(Date.parse(`${DAILY_ORDER_FROM}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);

/** Opens the day's Daily at noon (UTC) of that day and skips through it, saying the kind of each question in turn. */
const kindsOf = async (page: Page, scope: 'world' | 'china', day: string): Promise<string[]> => {
  await page.clock.install({ time: new Date(`${day}T12:00:00Z`) });
  await page.goto(`/#/daily/${scope}/${day}/play`);
  const kinds: string[] = [];
  for (let at = 0; at < 5; at += 1) {
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', `Question ${at + 1} of 5`);
    await expect(heading(page)).toHaveText(KIND);
    kinds.push((await heading(page).innerText()).trim());
    await page.waitForTimeout(500); // the double-tap guard
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.waitForTimeout(500); // and again on the answer
    await page.getByRole('button', { name: /Next question|See results/ }).click();
  }
  return kinds;
};

test('on the set day the World’s Daily asks Outline, Capital, Population, Area, then the pin', async ({ page }) => {
  expect(await kindsOf(page, 'world', DAILY_ORDER_FROM)).toEqual(['Outline', 'Capital', 'Population', 'Area', 'Location']);
});

test('on the set day 中国’s Daily ends on the pin, after four of Outline, Chinese name, Capital, Population and Area in that order', async ({ page }) => {
  const kinds = await kindsOf(page, 'china', DAILY_ORDER_FROM);
  const turns = ['Outline', 'Chinese name', 'Capital', 'Population', 'Area'];
  expect(kinds[4]).toBe('Location');
  expect(kinds.slice(0, 4)).toEqual(turns.filter((kind) => kinds.includes(kind)));
  expect(new Set(kinds).size).toBe(5);
});

test('the day before the set day the first draw still runs: the same five kinds, in the order it shuffled them', async ({ page }) => {
  const kinds = await kindsOf(page, 'world', dayBefore);
  expect([...kinds].sort()).toEqual(['Area', 'Capital', 'Location', 'Outline', 'Population']);
  // That day's own order (scripts/tests/daily-draw.test.ts holds it as a golden value).
  expect(kinds).toEqual(['Area', 'Location', 'Capital', 'Population', 'Outline']);
});
