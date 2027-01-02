// Capital Flight (21 Dec 2026): from its tile on Games to the summary, on the phone. Each question begins with the
// globe hidden (WM, 28 Dec 2026): that, and what showing it costs, is in e2e/difficulty.spec.ts. Here it stays hidden.
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import type { FactsFile } from '../src/data/facts';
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
    // New on its tile until a game of it is finished; Silhouette last (WM, 21 Dec 2026).
    const tile = page.locator('nav.mode-tiles .mode-flight');
    await expect(tile.locator('.mode-tile-new')).toHaveText('New');
    await expect(page.getByRole('button', { name: /^Capital Flight New\. Which is further from Manila/ })).toBeVisible();
    await expect(page.locator('nav.mode-tiles .mode-tile').last()).toHaveClass(/\bmode-silhouette\b/);
    await page.getByRole('button', { name: /^Capital Flight/ }).click();
    // The window asks how hard: all five questions are of the level chosen (WM, 26 Dec 2026). A new player starts at Easy.
    const window = page.getByRole('dialog', { name: /^Capital Flight / });
    await expect(window).toContainText('Five questions a round.');
    // Three steps, and nothing about scoring (WM, 26 Dec 2026: "A near miss still scores" is out; at Easy the second
    // furthest scores next to nothing). The third says the globe is hidden, and not what showing it costs.
    await expect(window.locator('.how-steps li')).toHaveText(['You’re given a capital, and four others', 'Pick the one furthest awayDistances are as the crow flies, over the globe.', 'The globe is hidden until you ask for it']);
    await expect(window).not.toContainText(/near miss|points|scores?\b|\bmarks?\b|medal/i);
    const levelsOffered = window.getByRole('group', { name: 'Difficulty' }).getByRole('button');
    // The middle level is Normal, and alone has no line under its name (WM, 26 Dec 2026).
    await expect(levelsOffered).toHaveText(['Easy', 'Normal', 'Hard']);
    await expect(levelsOffered.nth(0)).toHaveAccessibleDescription('One capital is furthest by a long way.');
    await expect(levelsOffered.nth(1)).toHaveAccessibleDescription('');
    await expect(levelsOffered.nth(2)).toHaveAccessibleDescription('One capital is only just furthest.');
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Easy');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();
    // No level or points above the question (WM, 21 Dec 2026); the summary says the game's level.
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
    // The level is said once, over the score; a row says only its given capital.
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · Easy · World');
    for (const text of await page.locator('.answer-rows .answer-row-what').allInnerTexts()) expect(text).toMatch(/^From [^·]+$/);
    // Each answer says what it is out of, 20 at every level, and the five add up to the total shown.
    const marks = await rowMarks(page);
    expect(marks.map(([, outOf]) => outOf), 'what each question is out of').toEqual([20, 20, 20, 20, 20]);
    expect(marks.reduce((sum, [mark]) => sum + mark, 0), 'the answers add up to the total').toBe(total);
    // The link beside the medals won only explains: how this game is marked.
    await page.getByRole('button', { name: 'How scoring works' }).click();
    const scoring = page.getByRole('dialog', { name: 'How scoring works' });
    await expect(scoring).toContainText('A correct answer scores 20. The five questions add up to 100.');
    await expect(scoring).toContainText('A wrong pick scores up to half as much: the further away it is, the more.');
    expect(await axeViolations(page), 'axe on how scoring works').toEqual([]);
    await scoring.getByRole('button', { name: 'Close' }).click();
    await expect(scoring).toHaveCount(0);
    // The best is kept in marks, one for each level.
    const bestsNow = () => page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-v3')!) as { bests?: Record<string, number> }).bests ?? {});
    const bests = await bestsNow();
    // (Under names of their own since the globe was hidden: bests began afresh then.)
    expect(bests['marks:flight2:world:easy'], 'the best at Easy, in marks').toBe(total);
    expect(bests['marks:flight2:world:medium'], 'none at Normal yet').toBeUndefined();
    expect(bests['marks:flight:world:easy'], 'nothing is written where bests were kept with the globe in view').toBeUndefined();
    expect(bests['flight:world'], 'no best in points is written any more').toBeUndefined();
    await rows.first().click();
    // "Your pick" only when it wasn't the furthest; the furthest always.
    await expect(page.getByRole('dialog').locator('dt').first()).toHaveText(/^(Your pick|Furthest)$/);
    await expect(page.getByRole('dialog').locator('dt').last()).toHaveText('Furthest');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    expect(await axeViolations(page), 'axe on the summary').toEqual([]);

    // Another level: Change difficulty is the way back to the window. Choosing Hard draws five hard questions.
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty']);
    await page.getByRole('button', { name: 'Change difficulty' }).click();
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Easy');
    await window.getByRole('button', { name: 'Hard', exact: true }).click();
    await expect(window.getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
    expect(await axeViolations(page), 'axe on the window').toEqual([]);
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-flight-round')!) as { level: string; questions: Array<{ level: string; marks: number }> });
    expect(saved.level).toBe('hard');
    expect(saved.questions.map((q) => `${q.level} ${q.marks}`)).toEqual(Array(5).fill('hard 20'));
    for (let i = 0; i < 5; i += 1) {
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      await page.getByRole('button', { name: i < 4 ? 'Next question →' : 'See results' }).click();
    }
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · Hard · World');
    const hardTotal = Number((await heading.getAttribute('aria-label'))!.match(/: (\d+) out of/)![1]);
    // A best of its own, beside Easy's: the first game at a level sets it quietly.
    expect((await bestsNow())['marks:flight2:world:hard'], 'the best at Hard').toBe(hardTotal);
    expect((await bestsNow())['marks:flight2:world:easy'], 'Easy’s is as it was').toBe(total);

    // Played, at whichever level: no longer New. And the game starts at the level last played.
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Capital Flight Which is further from Manila/ })).toBeVisible();
    await expect(tile.locator('.mode-tile-new')).toHaveCount(0);
    await page.getByRole('button', { name: /^Capital Flight/ }).click();
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Hard');
  });

  test("China: the answers give each city its own Chinese name, not its province's", async ({ page }) => {
    const { units } = JSON.parse(readFileSync('public/data/china-facts.json', 'utf8')) as FactsFile;
    await page.goto('/#/flight/china');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    await expect(choices).toHaveCount(4);
    await page.waitForTimeout(400); // past the double-tap guard
    await choices.first().click();
    const places = page.locator('.flight-list .flight-place');
    await expect(places).toHaveCount(4);
    for (const place of await places.all()) {
      const city = await place.locator('strong').innerText();
      const chinese = (await place.locator('[lang="zh-Hans"]').innerText()).trim();
      expect(units.find((unit) => unit.capital === city)!.capitalAliases, `${city} ${chinese}`).toContain(chinese);
    }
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

  test('China: Easy or Normal, its two levels, out of 100 as in World', async ({ page }) => {
    await page.goto('/#/flight/china');
    const window = page.getByRole('dialog', { name: /^Capital Flight / });
    await expect(window).toContainText('Distances are as the crow flies, between provincial capitals; Hong Kong, Macau and Taipei count as capitals too.');
    // 中国 has two: none where one capital is furthest by a long way, as the answer was nearly always Urumqi, Lhasa or
    // Harbin (WM, 23 Dec 2026). They are its Easy and Normal (WM, 28 Dec 2026; Normal and Hard until then).
    const offered = window.getByRole('group', { name: 'Difficulty' });
    await expect(offered.getByRole('button')).toHaveText(['Easy', 'Normal']);
    await expect(offered.getByRole('button', { pressed: true })).toHaveText('Easy');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    for (let i = 0; i < 5; i += 1) {
      await expect(page.locator('.round-bar')).toContainText(`${i + 1}/5`);
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      await page.getByRole('button', { name: i < 4 ? 'Next question →' : 'See results' }).click();
    }
    const heading = page.getByRole('heading', { name: /^Round complete: \d+ out of 100\. \d of 5 correct$/ });
    await expect(heading).toBeVisible();
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · Easy · China');
    const total = Number((await heading.getAttribute('aria-label'))!.match(/: (\d+) out of/)![1]);
    // Every question is worth 20, as in the World, and the answers add up to the total.
    const marks = await rowMarks(page);
    expect(marks.map(([, outOf]) => outOf), 'what each question is out of').toEqual([20, 20, 20, 20, 20]);
    expect(marks.reduce((sum, [mark]) => sum + mark, 0), 'the answers add up to the total').toBe(total);
    await page.getByRole('button', { name: 'How scoring works' }).click();
    await expect(page.getByRole('dialog', { name: 'How scoring works' })).toContainText('A correct answer scores 20. The five questions add up to 100.');
  });

  test('a game begun before there were levels to choose is played out as it was, and a best from then goes on at Normal', async ({ page }) => {
    // A best from the game that went from easy to hard: its player starts at Normal, where that best is kept.
    await page.goto('/#/');
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}') as { bests?: Record<string, number> };
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, bests: { ...store.bests, 'marks:flight:world': 60 } }));
    });
    await page.goto('/#/flight/world');
    const window = page.getByRole('dialog', { name: /^Capital Flight / });
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Normal');
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();
    // The game in progress, made as one saved before 26 Dec 2026 was: no level of its own, questions from easy to hard
    // with no marks of their own. (For the four not on screen the levels are only names: nothing redraws them.)
    await page.evaluate(() => {
      const saved = JSON.parse(sessionStorage.getItem('geofusion-flight-round')!) as { runId: string; v: number; level?: string; questions: Array<{ level: string; marks?: number }> };
      delete saved.level;
      saved.questions = saved.questions.map((question, i) => ({ ...question, level: ['easy', 'easy', 'medium', 'medium', 'hard'][i], marks: undefined }));
      saved.v += 1;
      sessionStorage.setItem('geofusion-flight-round', JSON.stringify(saved));
      localStorage.setItem(`geofusion-run:${saved.runId}`, JSON.stringify(saved));
    });
    // Its player comes back to it: the question they left is replaced by another of its level, as ever.
    await page.reload();
    await expect(page.locator('.away-note')).toContainText('here’s a new question');
    await expect(page.locator('.round-bar')).toContainText('1/5');
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    for (let i = 0; i < 5; i += 1) {
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      await page.getByRole('button', { name: i < 4 ? 'Next question →' : 'See results' }).click();
    }
    // Marked as it was begun: 10, 10, 20, 20 and 40, each row with its level (the middle one by today's name), and no
    // level over the score.
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · World');
    const levels = (await page.locator('.answer-rows .answer-row-what').allInnerTexts()).map((text) => text.split(' · ').pop());
    expect(levels).toEqual(['easy', 'easy', 'normal', 'normal', 'hard']);
    expect((await rowMarks(page)).map(([, outOf]) => outOf), 'what each question is out of').toEqual([10, 10, 20, 20, 40]);
    await page.getByRole('button', { name: 'How scoring works' }).click();
    const scoring = page.getByRole('dialog', { name: 'How scoring works' });
    await expect(scoring).toContainText('A correct answer scores 10 on an easy question, 20 on a normal one and 40 on a hard one. The five questions add up to 100.');
    await scoring.getByRole('button', { name: 'Close' }).click();
    // The next game is one of today's: all five at Normal (`medium` in the saved game).
    await page.getByRole('button', { name: 'Play again' }).click();
    const next = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-flight-round')!) as { level: string; questions: Array<{ level: string }> });
    expect(next.level).toBe('medium');
    expect(next.questions.map((q) => q.level)).toEqual(Array(5).fill('medium'));
  });
});
