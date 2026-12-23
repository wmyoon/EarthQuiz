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

/** Each row of the result: its marks and what they are out of ("7 out of 20, bronze." for a screen reader). */
const rowMarks = async (page: Page): Promise<Array<[mark: number, outOf: number]>> =>
  (await page.locator('.answer-rows').getByRole('button').allInnerTexts()).map((text) => {
    const said = text.replace(/\s+/g, ' ').match(/^(\d+) \1 out of (\d+), (gold|silver|bronze|no medal|miss)\. /);
    expect(said, `a row's mark: ${text}`).not.toBeNull();
    return [Number(said![1]), Number(said![2])];
  });

test.describe('capital flight', () => {
  test('pick the furthest of four: a reveal furthest first, a refresh brings a new question, and a summary', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/#/');
    // New on its tile until a game of it is finished; Silhouette at the far right (WM, 21 Dec 2026).
    const tile = page.locator('nav.mode-tiles .mode-flight');
    await expect(tile.locator('.mode-tile-new')).toHaveText('New');
    await expect(page.getByRole('button', { name: /^Capital Flight New\. Which is further from Manila/ })).toBeVisible();
    await expect(page.locator('nav.mode-tiles .mode-tile').last()).toHaveClass(/\bmode-silhouette\b/);
    await page.getByRole('button', { name: /^Capital Flight/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();
    // No level or points above the question (WM, 21 Dec 2026); the summary shows each question's level.
    await expect(page.locator('.quiz-card .eyebrow')).toHaveCount(0);
    await expect(page.locator('.round-bar')).toContainText('1/5');
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    await expect(choices).toHaveCount(4);
    expect(await axeViolations(page), 'axe on the question').toEqual([]);

    // Refresh before answering: the question is replaced, and says so.
    const asked = await page.getByRole('heading', { name: /^Which city is furthest from / }).innerText();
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
      // The game so far, in marks out of its 100 (since 23 Dec 2026; it was points).
      await expect(page.locator('.round-score')).toHaveAttribute('aria-label', /^\d+ out of 100 so far$/);
      if (i === 0) {
        await expect(page.locator('.flight-globe-hint')).toContainText('Drag to turn');
        expect(await axeViolations(page), 'axe on the reveal').toEqual([]);
      }
      if (i < 4) await page.getByRole('button', { name: 'Next question →' }).click();
      else await page.getByRole('button', { name: 'See results' }).click();
      if (i < 4) await expect(page.locator('.round-bar')).toContainText(`${i + 2}/5`);
    }

    // The result, in marks out of 100 (it was "/ 5,000").
    const heading = page.getByRole('heading', { name: /^Round complete: \d+ out of 100\. \d of 5 correct$/ });
    await expect(heading).toBeVisible();
    const total = Number((await heading.getAttribute('aria-label'))!.match(/: (\d+) out of/)![1]);
    await expect(page.getByText(/of 5 correct/)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Progress to level/ })).toBeVisible();
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(5);
    // Two easy, two medium, then one hard (WM, 21 Dec 2026).
    const levels = (await page.locator('.answer-rows .answer-row-what').allInnerTexts()).map((text) => text.split(' · ').pop());
    expect(levels).toEqual(['easy', 'easy', 'medium', 'medium', 'hard']);
    // Each answer says what it is out of, and the five add up to the total shown.
    const marks = await rowMarks(page);
    expect(marks.map(([, outOf]) => outOf), 'what each question is out of').toEqual([10, 10, 20, 20, 40]);
    expect(marks.reduce((sum, [mark]) => sum + mark, 0), 'the answers add up to the total').toBe(total);
    // The link beside the medals won only explains: how this game is marked.
    await page.getByRole('button', { name: 'How scoring works' }).click();
    const scoring = page.getByRole('dialog', { name: 'How scoring works' });
    await expect(scoring).toContainText('A correct answer scores 10 on an easy question, 20 on a medium one and 40 on a hard one. The five questions add up to 100.');
    await expect(scoring).toContainText('A wrong pick scores up to half as much: the further away it is, the more.');
    expect(await axeViolations(page), 'axe on how scoring works').toEqual([]);
    await scoring.getByRole('button', { name: 'Close' }).click();
    await expect(scoring).toHaveCount(0);
    // The best is kept in marks, under a name of its own.
    const bests = await page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-v3')!) as { bests?: Record<string, number> }).bests ?? {});
    expect(bests['marks:flight:world'], 'the best, in marks').toBe(total);
    expect(bests['flight:world'], 'no best in points is written any more').toBeUndefined();
    await rows.first().click();
    // "Your pick" only when it wasn't the furthest; the furthest always.
    await expect(page.getByRole('dialog').locator('dt').first()).toHaveText(/^(Your pick|Furthest)$/);
    await expect(page.getByRole('dialog').locator('dt').last()).toHaveText('Furthest');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    expect(await axeViolations(page), 'axe on the summary').toEqual([]);

    // Played once: no longer New.
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Capital Flight Which is further from Manila/ })).toBeVisible();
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

    // Zoomed in, a drag moves the land with the finger, not several times faster (WM, 21 Dec 2026).
    await zoomIn.click();
    const start = page.locator('.flight-start');
    const centre = async () => {
      const b = (await start.boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const before = await centre();
    const globe = (await page.locator('.flight-globe svg.mini-globe').boundingBox())!;
    const [x, y] = [globe.x + globe.width / 2, globe.y + globe.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y + 15, { steps: 4 });
    await page.mouse.move(x + 40, y + 30, { steps: 4 });
    await page.mouse.up();
    const after = await centre();
    // About the finger's pace (it was over three times as far): the dot is off the globe's centre, where a turn moves
    // the surface less, so somewhat under is right.
    expect(after.x - before.x, 'across').toBeGreaterThan(40 * 0.5);
    expect(after.x - before.x, 'across').toBeLessThan(40 * 1.3);
    expect(after.y - before.y, 'down').toBeGreaterThan(30 * 0.5);
    expect(after.y - before.y, 'down').toBeLessThan(30 * 1.3);
  });

  test('Capital Flight is not New again for someone who finished a game before the marks (their best in points is still read)', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, bests: { 'flight:world': 3200 } }));
    });
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Capital Flight Which is further from Manila/ })).toBeVisible();
    await expect(page.locator('nav.mode-tiles .mode-flight .mode-tile-new')).toHaveCount(0);
    // In 中国 they have not played it: New there.
    await page.goto('/#/china');
    await expect(page.locator('nav.mode-tiles .mode-flight .mode-tile-new')).toHaveText('New');
  });

  test('China: three medium, then two hard, out of 100 as in World (WM, 23 Dec 2026)', async ({ page }) => {
    await page.goto('/#/flight/china');
    await expect(page.getByRole('dialog')).toContainText('Three medium, then two hard.');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    for (let i = 0; i < 5; i += 1) {
      await expect(page.locator('.round-bar')).toContainText(`${i + 1}/5`);
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      await page.getByRole('button', { name: i < 4 ? 'Next question →' : 'See results' }).click();
    }
    // Scaled to 100 (it was out of 7,000 points, which would have been 140 marks).
    const heading = page.getByRole('heading', { name: /^Round complete: \d+ out of 100\. \d of 5 correct$/ });
    await expect(heading).toBeVisible();
    const total = Number((await heading.getAttribute('aria-label'))!.match(/: (\d+) out of/)![1]);
    const levels = (await page.locator('.answer-rows .answer-row-what').allInnerTexts()).map((text) => text.split(' · ').pop());
    expect(levels).toEqual(['medium', 'medium', 'medium', 'hard', 'hard']);
    // A medium question is worth 14 and a hard one 29, so the five still add up to 100, and the answers to the total.
    const marks = await rowMarks(page);
    expect(marks.map(([, outOf]) => outOf), 'what each question is out of').toEqual([14, 14, 14, 29, 29]);
    expect(marks.reduce((sum, [mark]) => sum + mark, 0), 'the answers add up to the total').toBe(total);
    await page.getByRole('button', { name: 'How scoring works' }).click();
    await expect(page.getByRole('dialog', { name: 'How scoring works' })).toContainText('A correct answer scores 14 on a medium question and 29 on a hard one. The five questions add up to 100.');
  });
});
