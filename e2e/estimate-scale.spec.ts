// The scale on an estimate's answer (WM, 23 Dec 2026, version A of the mock-ups): the answer in the middle, the medals'
// stretches either side of it, and an arrow where the player's figure fell. Its rule is in scripts/tests/estimate-scale.test.ts.
import AxeBuilder from '@axe-core/playwright';
import { dialTo } from './dial';
import { expect, Page, test } from './fixtures';

type Asked = { dimension: 'population' | 'area'; unitId: string };

/** Free Play, resumed at the first of these questions. */
const ask = async (page: Page, questions: Asked[], scope: 'world' | 'china' = 'world'): Promise<void> => {
  await page.goto('/#/');
  await page.evaluate(
    ([questions, scope]) => {
      sessionStorage.setItem('geo-fusion-round-in-progress', JSON.stringify({ scope, mode: 'classic', questions, index: 0, results: [], isRetry: false, runId: 'scale' }));
      location.hash = `#/classic/${scope}/resume`;
    },
    [questions, scope] as const,
  );
};
const answer = async (page: Page, figure: number, hint = false): Promise<void> => {
  await expect(page.getByRole('slider')).toBeVisible();
  await page.waitForTimeout(500); // the double-tap guard
  if (hint) await page.locator('.hint-button').click();
  await dialTo(page, figure);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(page.locator('.feedback')).toBeVisible();
};
const next = async (page: Page): Promise<void> => {
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: /Next question|See results/ }).click();
  await expect(page.locator('.feedback')).toHaveCount(0);
};
/** What is drawn: the arrow's and the answer's places in % of the line, and the colour under the arrow. */
const drawn = (page: Page) =>
  page.locator('.estimate-scale').evaluate((scale) => {
    const line = scale.querySelector('.estimate-line')!.getBoundingClientRect();
    const middle = (el: Element): number => {
      const box = el.getBoundingClientRect();
      return (box.left + box.right) / 2;
    };
    const arrow = scale.querySelector('.said-mark')!;
    const x = middle(arrow);
    const on = [...scale.querySelectorAll('.stretch')].filter((el) => el.getBoundingClientRect().left <= x && x <= el.getBoundingClientRect().right).at(-1);
    const words = scale.querySelector('.estimate-said span')!.getBoundingClientRect();
    const card = scale.closest('.feedback')!.getBoundingClientRect();
    return {
      arrow: ((x - line.left) / line.width) * 100,
      answer: ((middle(scale.querySelector('.answer-mark')!) - line.left) / line.width) * 100,
      on: on?.className.replace('stretch ', '') ?? 'none',
      off: arrow.className.replace('said-mark', '').replace('past', '').trim(),
      wordsInside: words.left >= card.left + 6 && words.right <= card.right,
    };
  });
const figures = async (page: Page): Promise<[said: number, answer: number]> => {
  const read = async (part: string): Promise<number> => Number((await page.locator(`${part} strong`).innerText()).replace(/[^\d.]/g, ''));
  return [await read('.estimate-said'), await read('.estimate-answer')];
};
const over = (page: Page) => page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth]);

for (const [width, height] of [[390, 664], [375, 548], [320, 568]] as const) {
  test(`${width} × ${height}: the arrow stands where the figure fell, off the end when it is worth nothing, and nothing scrolls`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await ask(page, [
      { dimension: 'area', unitId: 'CZE' },
      { dimension: 'population', unitId: 'IND' },
      { dimension: 'area', unitId: 'MCO' },
      { dimension: 'population', unitId: 'KEN' },
      { dimension: 'population', unitId: 'FRA' },
    ]);
    const steps: Array<[figure: number, hint: boolean, off: string]> = [[120_000, true, ''], [80_000_000, false, 'low'], [1_000_000, false, 'high'], [60_000_000, false, '']];
    for (const [figure, hint, off] of steps) {
      await answer(page, figure, hint);
      const [said, right] = await figures(page);
      expect(said).toBe(figure);
      const scale = await drawn(page);
      expect(scale.answer, 'the answer is in the middle').toBeCloseTo(50, 0);
      expect(scale.off, `${figure}: off the line`).toBe(off);
      expect(scale.arrow).toBeCloseTo(off === 'low' ? 0 : off === 'high' ? 100 : 50 + (Math.log(said / right) / Math.log(3)) * 50, -0.5);
      expect(scale.wordsInside, `${figure}: "You said" is on the card`).toBe(true);
      if (!off && !hint) await expect(page.locator('.feedback'), 'the medal is the colour under the arrow').toHaveClass(new RegExp(`\\b${scale.on}\\b`));
      expect(await over(page), `${figure}: nothing scrolls`).toEqual([0, 0]);
      const outline = (await page.locator('.outline-preview').boundingBox())!;
      expect(outline.height, `${figure}: the place can still be made out`).toBeGreaterThanOrEqual(60);
      // A hint's cost is beside "About this answer", which has the row to itself once opened.
      if (hint) {
        const [about, cost] = [(await page.getByText('About this answer').boundingBox())!, (await page.locator('.penalty-note').boundingBox())!];
        expect(cost.y >= about.y && cost.y + cost.height <= about.y + about.height + 1, 'on one row').toBe(true);
        expect(cost.x, 'side by side').toBeGreaterThan(about.x + 100);
        await page.getByText('About this answer').click();
        await expect(page.locator('.feedback-detail')).toHaveText('Full marks within 1.1 times. A medal up to double or half.');
        expect((await page.locator('.penalty-note').boundingBox())!.y, 'opened, it is under it').toBeGreaterThan((await page.locator('.feedback-detail').boundingBox())!.y);
      }
      await next(page);
    }
    // A question skipped has nothing to place: the answer alone.
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await expect(page.locator('.feedback')).toContainText('Skipped.');
    await expect(page.locator('.estimate-scale')).toHaveCount(0);
    await expect(page.locator('.feedback dt')).toHaveText(['Answer']);
  });
}

test('in square miles it says square miles, and stands in the same place; it passes axe in both themes', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#/settings/world');
  await page.getByRole('group', { name: 'Measurements' }).getByRole('button', { name: 'Imperial' }).click();
  await ask(page, [{ dimension: 'area', unitId: 'CZE' }, { dimension: 'area', unitId: 'KEN' }]);
  await answer(page, 40_000);
  await expect(page.locator('.estimate-said')).toHaveText(/^You said 40,000\ssq\smi$/);
  await expect(page.locator('.estimate-answer')).toHaveText(/^Answer [\d,]+\ssq\smi$/);
  const [said, right] = await figures(page);
  expect((await drawn(page)).arrow).toBeCloseTo(50 + (Math.log(said / right) / Math.log(3)) * 50, -0.5);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `axe, ${colorScheme}`).toEqual([]);
  }
});
