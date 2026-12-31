// Difficulty (WM, 28 Dec 2026): Easy, Normal and Hard in every game, each map its own. On Games, the one a game is at
// stands at the end of its name's line, on a button that opens a list over Games, so it can be changed before playing,
// also by someone who has ticked "Skip this screen next time" and never sees the game's window. With it: Quick Pick's
// Easy has no clock, and Capital Flight's globe is hidden until it is asked for, at 10 marks.
import { expect, Page, test } from './fixtures';

const STORE = 'geofusion-v3';
/** A game's row on Games, by the game's id there. */
const row = (page: Page, id: string) => page.locator(`nav.mode-tiles .mode-${id}`);
/** A press on a row's name: the button that plays. (Its press zone lies over the rest of the row, the line included.) */
const play = (page: Page, id: string): Promise<void> => row(page, id).locator('.mode-tile-play').click();
/** The button on a row that says the game's difficulty. */
const at = (page: Page, game: string, name: string) => page.getByRole('button', { name: `${name}, ${game} difficulty`, exact: true });
/** What the list a difficulty's button opens is called. Pinpoint's has its region too (WM, 30 Dec 2026; e2e/region.spec.ts). */
const called = (game: string): string => (game === 'Pinpoint' ? 'Pinpoint Difficulty and region' : `${game} Difficulty`);
/** That list. */
const list = (page: Page, game: string) => page.getByRole('dialog', { name: called(game), exact: true });
const options = (page: Page, game: string) => list(page, game).getByRole('group', { name: 'Difficulty' }).getByRole('button');
/** A game's own window, before a round. */
const intro = (page: Page, game: string) => page.getByRole('dialog', { name: new RegExp(`^${game} `) });
const settings = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate((key) => (JSON.parse(localStorage.getItem(key) ?? '{}') as { settings?: Record<string, unknown> }).settings ?? {}, STORE);
/** A player as saved, before the app starts. */
const saved = async (page: Page, store: object, home = '/#/'): Promise<void> => {
  await page.goto(home);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [STORE, JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, ...store })] as const);
  await page.reload();
  await expect(page.locator('nav.mode-tiles')).toBeVisible();
};

test.describe('difficulty on Games', () => {
  test('each game that has difficulties says the one it is at, on a button of one width; its list has each one with its line, and Done', async ({ page }) => {
    await page.goto('/#/');
    // The World: four games have one. Free Practice and Size Off have none.
    const WORLD: Array<[game: string, at: string, names: string[], lines: string[]]> = [
      ['Pinpoint', 'Easy', ['Easy', 'Normal', 'Hard'], ['125 countries, each over 3 million people.', 'All 212 countries and territories.', 'No borders: the 159 joined to another.']],
      ['Quick Pick', 'Easy', ['Easy', 'Normal', 'Hard'], ['125 countries. Untimed.', '125 countries. 10 seconds each.', '175 countries. 10 seconds each.']],
      ['Capital Flight', 'Easy', ['Easy', 'Normal', 'Hard'], ['One capital is furthest by a long way.', '', 'One capital is only just furthest.']],
      ['Silhouette', 'Normal', ['Normal', 'Hard'], ['North is at the top.', 'Rotated by a random amount.']],
    ];
    // 中国: Quick Pick has its clock and no choice; Capital Flight has two; Characters is its own.
    const CHINA: typeof WORLD = [
      ['Pinpoint', 'Easy', ['Easy', 'Normal', 'Hard'], ['In English: Jilin.', 'In Chinese, in full: 吉林省.', 'In Chinese, in full (吉林省) or short (吉).']],
      ['Capital Flight', 'Easy', ['Easy', 'Normal'], ['', 'One capital is only just furthest.']],
      ['Characters', 'Normal', ['Normal', 'Hard'], ['In full: 吉林省.', 'One character: 吉.']],
      ['Silhouette', 'Normal', ['Normal', 'Hard'], ['North is at the top.', 'Rotated by a random amount.']],
    ];
    for (const [home, games] of [['/#/', WORLD], ['/#/china', CHINA]] as const) {
      await page.goto(home);
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await expect(page.locator('nav.mode-tiles .mode-tile-difficulty')).toHaveCount(games.length);
      for (const id of ['classic', 'bigger']) await expect(row(page, id).locator('.mode-tile-difficulty, .mode-tile-at')).toHaveCount(0);
      if (home === '/#/china') await expect(row(page, 'choice').locator('.mode-tile-difficulty, .mode-tile-at')).toHaveCount(0);
      // One width, the width "Normal" takes (WM: "All four difficulty buttons one width").
      await page.evaluate(() => document.fonts.ready);
      const widths = await page.locator('nav.mode-tiles .mode-tile-difficulty').evaluateAll((all) => all.map((button) => Math.round(button.getBoundingClientRect().width * 10) / 10));
      expect(new Set(widths).size, `${home}: one width, not ${widths.join()}`).toBe(1);
      expect(widths[0]).toBe(67);
      for (const [game, name, names, lines] of games) {
        await expect(at(page, game, name)).toHaveAttribute('aria-haspopup', 'dialog');
        await at(page, game, name).click();
        // Over Games: the game's name small, "Difficulty", each one with what it asks, and one button.
        await expect(list(page, game).locator('.glass-body > h2')).toHaveText(called(game));
        await expect(list(page, game).locator('.how-game')).toHaveText(game);
        const region = game === 'Pinpoint' ? [home === '/#/' ? 'Region Whole world▾' : 'Region All of China▾'] : [];
        await expect(list(page, game).getByRole('button')).toHaveText([...names, ...region, 'Done']);
        for (const [index, line] of lines.entries()) await expect(options(page, game).nth(index)).toHaveAccessibleDescription(line);
        await expect(options(page, game).and(page.locator('[aria-pressed="true"]'))).toHaveText([name]);
        await expect(list(page, game)).not.toContainText(/level|setup/i);
        await expect(page).toHaveURL(home === '/#/' ? /#\/$/ : /#\/china$/);
        await list(page, game).getByRole('button', { name: 'Done' }).click();
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
    }
  });

  test('a choice is kept as it is pressed and the row says it; a press anywhere else on the row plays, at that difficulty', async ({ page }) => {
    await page.goto('/#/');
    await at(page, 'Pinpoint', 'Easy').click();
    await options(page, 'Pinpoint').nth(2).click();
    // Kept at once, with the list still open, and the row behind it already says so.
    await expect(options(page, 'Pinpoint').nth(2)).toHaveAttribute('aria-pressed', 'true');
    expect((await settings(page)).pinTier).toEqual({ world: 'borderless' });
    await expect(row(page, 'pinpoint').locator('.mode-tile-difficulty')).toContainText('Hard');
    await expect(page).toHaveURL(/#\/$/);
    // Esc puts the list away as Done does; nothing has begun.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
    await expect(at(page, 'Pinpoint', 'Hard')).toBeVisible();
    // The rest of the row plays: its picture, its name and its line. (Pressed as a finger does, at a point: the name's
    // button lies over all three.)
    for (const part of ['.mode-tile-art', '.mode-tile-title', '.mode-tile-line']) {
      const box = (await row(page, 'pinpoint').locator(part).boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(page, `a press on ${part}`).toHaveURL(/#\/pinpoint\/world\/borderless\//);
      await expect(intro(page, 'Pinpoint').getByRole('button', { pressed: true })).toHaveText('Hard');
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/#\/$/);
    }
    // It is still there after a reload.
    await page.reload();
    await expect(at(page, 'Pinpoint', 'Hard')).toBeVisible();
  });

  test('the difficulty takes a press over the row’s whole height, from 8 px before its button to the row’s end; left of that, the row plays', async ({ page }) => {
    for (const [width, height] of [[390, 844], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/#/china');
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      const whole = (await row(page, 'pinpoint').boundingBox())!;
      const button = (await at(page, 'Pinpoint', 'Easy').boundingBox())!;
      // 75 px wide, where a finger needs 44, and as tall as the row, which is never under 44.
      expect(whole.x + whole.width - (button.x - 8)).toBeGreaterThanOrEqual(44);
      expect(whole.height).toBeGreaterThanOrEqual(43);
      for (const [x, y] of [
        [whole.x + whole.width - 2, whole.y + 2],
        [whole.x + whole.width - 2, whole.y + whole.height - 2],
        [button.x - 6, whole.y + 2],
        [button.x - 6, whole.y + whole.height - 2],
      ]) {
        await page.mouse.click(x, y);
        await expect(list(page, 'Pinpoint'), `a press at ${Math.round(x)}, ${Math.round(y)} of ${width} px`).toBeVisible();
        await expect(page).toHaveURL(/#\/china$/);
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);
      }
      await page.mouse.click(button.x - 11, whole.y + whole.height / 2);
      await expect(page).toHaveURL(/#\/pinpoint\/china\/easy\//);
    }
  });

  test('with “Skip this screen next time” ticked, the difficulty can still be changed on Games, and the round starts at it with no window', async ({ page }) => {
    await saved(page, { settings: { skipStart: { silhouette: true, choice: true, flight: true } } });
    // Silhouette: Hard is drawn turned, and the round bar says so.
    await at(page, 'Silhouette', 'Normal').click();
    await options(page, 'Silhouette').nth(1).click();
    await list(page, 'Silhouette').getByRole('button', { name: 'Done' }).click();
    await play(page, 'silhouette');
    await expect(page).toHaveURL(/#\/silhouette/);
    await expect(page.locator('.round-bar')).toContainText('Silhouette · Hard');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
    // Quick Pick: Normal has the clock that Easy hasn't.
    await page.goto('/#/');
    await at(page, 'Quick Pick', 'Easy').click();
    await options(page, 'Quick Pick').nth(1).click();
    await page.keyboard.press('Escape');
    await play(page, 'choice');
    await expect(page.locator('.round-bar')).toContainText('Quick Pick · Normal');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('timer')).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    // Capital Flight: its questions are of the level chosen.
    await page.goto('/#/');
    await at(page, 'Capital Flight', 'Easy').click();
    await options(page, 'Capital Flight').nth(2).click();
    await page.keyboard.press('Escape');
    await play(page, 'flight');
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const round = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-flight-round') ?? '{}') as { level?: string; questions?: Array<{ level: string }> });
    expect(round.level).toBe('hard');
    expect(round.questions?.map((question) => question.level)).toEqual(['hard', 'hard', 'hard', 'hard', 'hard']);
  });

  test('each map keeps its own: what is chosen in the World leaves 中国 as it was, and the other way', async ({ page }) => {
    await page.goto('/#/');
    for (const [game, from, pick] of [['Pinpoint', 'Easy', 1], ['Capital Flight', 'Easy', 2], ['Silhouette', 'Normal', 1]] as const) {
      await at(page, game, from).click();
      await options(page, game).nth(pick).click();
      await list(page, game).getByRole('button', { name: 'Done' }).click();
    }
    for (const [game, name] of [['Pinpoint', 'Normal'], ['Quick Pick', 'Easy'], ['Capital Flight', 'Hard'], ['Silhouette', 'Hard']]) await expect(at(page, game, name)).toBeVisible();
    // 中国 has none of it.
    await page.getByRole('button', { name: '中国' }).click();
    await expect(page).toHaveURL(/#\/china$/);
    for (const [game, name] of [['Pinpoint', 'Easy'], ['Capital Flight', 'Easy'], ['Characters', 'Normal'], ['Silhouette', 'Normal']]) await expect(at(page, game, name)).toBeVisible();
    for (const [game, from, pick] of [['Pinpoint', 'Easy', 2], ['Capital Flight', 'Easy', 1], ['Characters', 'Normal', 1]] as const) {
      await at(page, game, from).click();
      await options(page, game).nth(pick).click();
      await list(page, game).getByRole('button', { name: 'Done' }).click();
    }
    for (const [game, name] of [['Pinpoint', 'Hard'], ['Capital Flight', 'Normal'], ['Characters', 'Hard'], ['Silhouette', 'Normal']]) await expect(at(page, game, name)).toBeVisible();
    // And the World is as it was left.
    await page.getByRole('button', { name: 'World' }).click();
    await expect(page).toHaveURL(/#\/$/);
    for (const [game, name] of [['Pinpoint', 'Normal'], ['Capital Flight', 'Hard'], ['Silhouette', 'Hard']]) await expect(at(page, game, name)).toBeVisible();
    expect(await settings(page)).toMatchObject({
      pinTier: { world: 'hard', china: 'hard' },
      flightLevel: { world: 'hard', china: 'hard' },
      outlineLevels: { world: 'rotated' },
      charLevel: 'advanced',
    });
  });

  test('someone who played before goes on where they were: Silhouette’s Rotated is Hard on both maps, Pinpoint’s “All but the smallest” is Normal, Quick Pick is told by its bests', async ({ page }) => {
    await saved(page, { settings: { outlineLevel: 'rotated', pinTier: { world: 'medium', china: 'medium' }, flightLevel: { world: 'medium', china: 'medium' } }, bests: { 'marks:nameit:world:all:easy': 70 } });
    for (const [game, name] of [['Pinpoint', 'Normal'], ['Quick Pick', 'Normal'], ['Capital Flight', 'Normal'], ['Silhouette', 'Hard']]) await expect(at(page, game, name)).toBeVisible();
    // Pinpoint's row plays the Normal there is now: every country.
    await play(page, 'pinpoint');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    await expect(intro(page, 'Pinpoint').getByRole('button', { pressed: true })).toHaveText('Normal');
    await expect(intro(page, 'Pinpoint').getByRole('button', { pressed: true })).toHaveAccessibleDescription('All 212 countries and territories.');
    await page.keyboard.press('Escape');
    // 中国: Capital Flight's `medium` is its Easy, Pinpoint's is its Normal still.
    await page.getByRole('button', { name: '中国' }).click();
    for (const [game, name] of [['Pinpoint', 'Normal'], ['Capital Flight', 'Easy'], ['Silhouette', 'Hard']]) await expect(at(page, game, name)).toBeVisible();
    // A best made before Quick Pick had a choice asked what Hard asks now.
    await saved(page, { bests: { 'marks:nameit:world:all': 60 } });
    await expect(at(page, 'Quick Pick', 'Hard')).toBeVisible();
  });

  test('no row changes height for its difficulty, each line stays on one line and nothing scrolls, down to the narrowest phone', async ({ page }) => {
    for (const [width, height] of [[390, 844], [375, 548], [320, 568]] as const) {
      for (const home of ['/#/', '/#/china']) {
        await page.setViewportSize({ width, height });
        await page.goto(home);
        await expect(page.locator('nav.mode-tiles .mode-tile-difficulty').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const fit = await page.evaluate(() => {
          const rows = [...document.querySelectorAll<HTMLElement>('nav.mode-tiles .mode-tile')];
          const faults: string[] = [];
          for (const each of rows) {
            const head = each.querySelector<HTMLElement>('.mode-tile-head')!;
            const title = each.querySelector<HTMLElement>('.mode-tile-title')!;
            const button = each.querySelector<HTMLElement>('.mode-tile-difficulty');
            const line = each.querySelector<HTMLElement>('.mode-tile-line')!;
            if (line.scrollWidth > line.clientWidth + 1) faults.push(`cut off: ${line.textContent}`);
            if ([...line.querySelectorAll('.mode-tile-sentence')].some((part) => part.getClientRects().length > 1)) faults.push(`broken: ${line.textContent}`);
            if (title.getClientRects().length > 1) faults.push(`name on two lines: ${title.textContent}`);
            if (button) {
              const [name, level, whole] = [title.getBoundingClientRect(), button.getBoundingClientRect(), each.getBoundingClientRect()];
              // On its name's line, at the row's end, clear of the name, and inside the row.
              if (level.left < name.right + 4) faults.push(`on the name: ${title.textContent}`);
              if (Math.abs(level.top + level.height / 2 - (name.top + name.height / 2)) > 4) faults.push(`not on the name’s line: ${title.textContent}`);
              if (level.top < whole.top || level.bottom > whole.bottom || level.right > whole.right + 0.5) faults.push(`outside its row: ${title.textContent}`);
              // The button adds nothing to the height of the line it is on.
              if (head.getBoundingClientRect().height > name.height + 0.5) faults.push(`a taller line: ${title.textContent}`);
            }
          }
          // (The first row has no line over it, so it is a pixel shorter than the others.)
          const heights = rows.slice(1).map((each) => Math.round(each.getBoundingClientRect().height));
          const stage = document.querySelector('.games-stage')!;
          return { faults, heights: [...new Set(heights)].length, list: stage.scrollHeight - stage.clientHeight, page: document.documentElement.scrollHeight - window.innerHeight, across: document.documentElement.scrollWidth - window.innerWidth };
        });
        expect(fit, `${home} at ${width} by ${height}`).toEqual({ faults: [], heights: 1, list: 0, page: 0, across: 0 });
      }
    }
  });

  test('a round left under way says its own difficulty in plain words, with no button, until it is finished or quit', async ({ page }) => {
    await saved(page, { settings: { skipStart: { silhouette: true } } });
    await play(page, 'silhouette');
    await expect(page.locator('.round-bar')).toContainText('Silhouette · Normal');
    await page.locator('.round-bar .home-link').click();
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await expect(row(page, 'silhouette').locator('.mode-tile-paused')).toHaveText('Resume');
    // Changed in another tab meanwhile, say: the round is still at the one it was begun at, and the row says that.
    await page.evaluate((key) => {
      const store = JSON.parse(localStorage.getItem(key)!) as { settings: Record<string, unknown> };
      store.settings.outlineLevels = { world: 'rotated' };
      localStorage.setItem(key, JSON.stringify(store));
    }, STORE);
    await page.reload();
    await expect(row(page, 'silhouette').locator('.mode-tile-at')).toHaveText('Difficulty: Normal');
    await expect(row(page, 'silhouette').locator('.mode-tile-difficulty')).toHaveCount(0);
    await expect(row(page, 'silhouette').getByRole('button')).toHaveCount(1);
    // The other rows keep their buttons.
    await expect(at(page, 'Pinpoint', 'Easy')).toBeVisible();
    // Where the button was, a press now plays, as on the rest of the row.
    const whole = (await row(page, 'silhouette').boundingBox())!;
    await page.mouse.click(whole.x + whole.width - 20, whole.y + whole.height / 2);
    await expect(page).toHaveURL(/#\/silhouette/);
    await expect(page.locator('.round-bar')).toContainText('Silhouette · Normal');
    // Quit: the row has its button again, at what is kept.
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Quit round' }).click();
    await expect(at(page, 'Silhouette', 'Hard')).toBeVisible();
  });
});

test.describe('Quick Pick at Easy', () => {
  test('no clock: a correct pick scores 10 however long it takes, and the result says Easy, with its own best', async ({ page }) => {
    test.setTimeout(90_000);
    await page.goto('/#/');
    // A new player is at Easy, and the row's line doesn't promise a clock.
    await expect(row(page, 'choice').locator('.mode-tile-line')).toHaveText('Can you tell Chad from Mali?');
    await play(page, 'choice');
    const window = intro(page, 'Quick Pick');
    await expect(window.locator('.glass-body > h2 + p')).toHaveText('Ten countries a round.');
    await expect(window.locator('.how-steps li')).toHaveText(['One country is filled in on the map', 'Pick its name from four choices', 'Normal and Hard are against the clock10 seconds a question. The clock starts when you press Play.']);
    await expect(window).toContainText('If you leave during a round, the question you were on counts as a miss.');
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Easy');
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-bar')).toContainText('Quick Pick · Easy');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    // No clock beside the question, no bar on the map, and no "Ready" before it.
    await expect(page.getByRole('timer')).toHaveCount(0);
    await expect(page.locator('.spot-timer, .spot-ready')).toHaveCount(0);
    // Well past the ten seconds a question has against the clock: still open, and still worth all its marks.
    await page.waitForTimeout(11_000);
    await expect(page.locator('.choice-option').first()).toBeEnabled();
    await expect(page.locator('.spot-answer')).toHaveCount(0);
    const answer = await page.evaluate(() => {
      const round = JSON.parse(sessionStorage.getItem('geofusion-choice-round') ?? '{}') as { level?: string; round: Array<{ unitId: string; options: string[] }>; index: number };
      const now = round.round[round.index];
      return { level: round.level, right: now.options.indexOf(now.unitId) + 1 };
    });
    expect(answer.level).toBe('untimed');
    await page.keyboard.press(String(answer.right));
    await expect(page.locator('.spot-answer')).toContainText('10 out of 10, gold.');
    // The answer says nothing of time.
    await expect(page.locator('.spot-answer')).not.toContainText(/\d s\b|second|time/i);
    await expect(page.locator('.round-score')).toHaveAttribute('aria-label', '10 out of 100 so far');
    // A wrong pick scores nothing; the rest are picked at once.
    for (let asked = 1; asked < 10; asked += 1) {
      await page.waitForTimeout(450); // past the double-tap guard on Next
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(page.locator('.round-bar')).toContainText(`${asked + 1}/10`);
      const wrong = await page.evaluate(() => {
        const round = JSON.parse(sessionStorage.getItem('geofusion-choice-round') ?? '{}') as { round: Array<{ unitId: string; options: string[] }>; index: number };
        const now = round.round[round.index];
        return now.options.findIndex((id) => id !== now.unitId) + 1;
      });
      await page.waitForTimeout(450);
      await page.keyboard.press(String(wrong));
      await expect(page.locator('.spot-answer')).toContainText('0 out of 10, miss.');
    }
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'See results' }).click();
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Quick Pick complete · Easy · World');
    await page.waitForTimeout(400); // the results' buttons ignore the second half of a double tap on See results
    await expect(page.locator('.quiz-card')).toContainText('10 out of 100');
    await expect(page.locator('.quiz-card')).toContainText('Your best at this difficulty: 10');
    // The rows have no times; "How scoring works" says how Easy is marked.
    await expect(page.locator('.answer-rows')).not.toContainText(/\d s\b|time’s up/);
    await page.getByRole('button', { name: 'How scoring works' }).click();
    await expect(page.getByRole('dialog')).toContainText('A correct pick scores 10. A wrong pick scores 0.');
    await expect(page.getByRole('dialog')).not.toContainText(/second/);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Easy's best is its own: Normal has none yet.
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty', /^Study /]);
    await page.getByRole('button', { name: 'Change difficulty' }).click();
    await intro(page, 'Quick Pick').getByRole('button', { name: 'Normal', exact: true }).click();
    await intro(page, 'Quick Pick').getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-bar')).toContainText('Quick Pick · Normal');
    await expect(page.getByRole('timer')).toBeVisible();
    expect(await page.evaluate((key) => (JSON.parse(localStorage.getItem(key)!) as { bests: Record<string, number> }).bests, STORE)).toEqual({ 'marks:nameit:world:all:untimed': 10 });
  });

  test('a question left counts as a miss, and says so', async ({ page }) => {
    await saved(page, { settings: { skipStart: { choice: true } } });
    await play(page, 'choice');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await page.locator('.round-bar .home-link').click();
    // What leaving costs is said before it is done.
    await expect(page.getByRole('dialog', { name: 'Leave this round?' })).toContainText('counts as a miss');
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await expect(row(page, 'choice').locator('.mode-tile-paused')).toHaveText('Resume');
    await expect(row(page, 'choice').locator('.mode-tile-at')).toHaveText('Difficulty: Easy');
    await play(page, 'choice');
    await expect(page.locator('.spot-said')).toContainText('You left: it counts as a miss.');
    await expect(page.locator('.spot-answer')).toContainText('0 out of 10, miss.');
    await expect(page.getByRole('button', { name: 'Next question →' })).toBeVisible();
  });
});

test.describe('Capital Flight’s hidden globe', () => {
  /** The four capitals of the question on screen, and which is furthest, from the round as kept. */
  const question = (page: Page): Promise<{ from: string; right: number; wrong: number }> =>
    page.evaluate(() => {
      const round = JSON.parse(sessionStorage.getItem('geofusion-flight-round') ?? '{}') as { index: number; questions: Array<{ from: { capital: string }; answerId: string; choices: Array<{ id: string }> }> };
      const now = round.questions[round.index];
      const right = now.choices.findIndex((choice) => choice.id === now.answerId);
      return { from: now.from.capital, right, wrong: right === 0 ? 1 : 0 };
    });
  const choices = (page: Page) => page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');

  test('a plane where the globe was, from the question’s capital; “Show globe −10” shows it for that question and takes 10 marks off the pick', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/#/flight/world');
    const window = intro(page, 'Capital Flight');
    await expect(window.locator('.how-steps li')).toHaveText(['You’re given a capital, and four others', 'Pick the one furthest awayDistances are as the crow flies, over the globe.', 'The globe is hidden until you ask for it']);
    await expect(window).not.toContainText(/near miss|points|scores?\b|\bmarks?\b|medal|−/i);
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();

    // Question 1: the globe is hidden. A plane flies from a point named as the question's capital.
    const first = await question(page);
    await expect(page.locator('.flight-globe .flight-plane')).toBeVisible();
    await expect(page.locator('.flight-plane-name')).toHaveText(first.from);
    await expect(page.locator('.flight-plane-mark')).toHaveText('?');
    await expect(page.locator('.flight-globe .mini-globe, .flight-globe canvas')).toHaveCount(0);
    // The button is the app's Hint button, at the lower right corner of the globe's space, 44 px high.
    const show = page.getByRole('button', { name: 'Show globe −10', exact: true });
    await expect(show).toHaveClass(/\bhint-button\b/);
    const [space, button] = [(await page.locator('.flight-globe').boundingBox())!, (await show.boundingBox())!];
    expect(Math.round(button.height)).toBe(44);
    expect(Math.abs(button.x + button.width - (space.x + space.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(button.y + button.height - (space.y + space.height))).toBeLessThanOrEqual(1);
    // Picked with the globe hidden: a correct answer is worth all 20, and nothing is said of the globe.
    await page.waitForTimeout(450); // past the double-tap guard
    await choices(page).nth(first.right).click();
    await expect(page.locator('.flight-list li')).toHaveCount(4);
    await expect(page.locator('.feedback')).toContainText('20 out of 20, gold.');
    await expect(page.locator('.feedback .penalty-note')).toHaveCount(0);
    // After the pick the button has gone, and the globe is there, as it always was.
    await expect(page.getByRole('button', { name: /globe/i })).toHaveCount(0);
    await expect(page.locator('.flight-plane')).toHaveCount(0);

    // Question 2: hidden again. One press shows the globe, with no question asked; the button stays, greyed.
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'Next question →' }).click();
    const second = await question(page);
    await expect(page.locator('.flight-plane-name')).toHaveText(second.from);
    const height = (await page.locator('.flight-globe').boundingBox())!.height;
    await page.waitForTimeout(450);
    await show.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.flight-plane')).toHaveCount(0);
    await expect(page.locator('.flight-globe svg').first()).toBeVisible();
    const shown = page.getByRole('button', { name: 'Globe shown', exact: true });
    await expect(shown).toBeDisabled();
    // Nothing moves: the globe has the plane's square, and the button its place and width.
    expect(Math.abs((await page.locator('.flight-globe').boundingBox())!.height - height)).toBeLessThanOrEqual(1);
    expect(Math.abs((await shown.boundingBox())!.width - button.width)).toBeLessThanOrEqual(1);
    // A refresh doesn't hide it again, or give the marks back.
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Which city is furthest from / })).toBeVisible();
    const again = await question(page);
    if (again.from === second.from) await expect(shown).toBeDisabled();
    else await page.getByRole('button', { name: 'Show globe −10', exact: true }).click(); // left unanswered: a new question, hidden again
    // A correct answer with the globe: 10 of the 20, silver, and the answer says why.
    await page.waitForTimeout(450);
    await choices(page).nth(again.right).click();
    await expect(page.locator('.feedback')).toContainText('10 out of 20, silver.');
    await expect(page.locator('.feedback .penalty-note')).toHaveText('Globe shown: −10 marks.');
    await expect(page.locator('.round-score')).toHaveAttribute('aria-label', '30 out of 100 so far');

    // Question 3: a wrong pick with the globe scores nothing, however near it was.
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'Next question →' }).click();
    const third = await question(page);
    await expect(page.locator('.flight-plane-name')).toHaveText(third.from);
    await page.waitForTimeout(450);
    await show.click();
    await page.waitForTimeout(450);
    await choices(page).nth(third.wrong).click();
    await expect(page.locator('.feedback')).toContainText('0 out of 20, miss.');
    await expect(page.locator('.feedback .penalty-note')).toHaveText('Globe shown: −10 marks.');
    await expect(page.locator('.round-score')).toHaveAttribute('aria-label', '30 out of 100 so far');

    // Questions 4 and 5, hidden; then the result.
    for (let asked = 3; asked < 5; asked += 1) {
      await page.waitForTimeout(450);
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(page.locator('.flight-plane')).toBeVisible();
      await page.waitForTimeout(450);
      await choices(page).nth((await question(page)).right).click();
      await expect(page.locator('.feedback')).toContainText('20 out of 20, gold.');
    }
    await page.waitForTimeout(450);
    await page.getByRole('button', { name: 'See results' }).click();
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · Easy · World');
    await expect(page.locator('.quiz-card')).toContainText('70 out of 100');
    await expect(page.locator('.quiz-card')).toContainText('Your best at this difficulty: 70');
    // The rows say which answers had the globe.
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(5);
    await expect(rows.filter({ hasText: 'globe shown' })).toHaveCount(2);
    await expect(rows.nth(0)).not.toContainText('globe shown');
    await expect(rows.nth(1)).toContainText('globe shown');
    await expect(rows.nth(2)).toContainText('globe shown');
    // What it costs is said with the result, under "How scoring works".
    await page.getByRole('button', { name: 'How scoring works' }).click();
    await expect(page.getByRole('dialog')).toContainText('Showing the globe costs 10 marks.');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty']);
    // Bests began afresh with the hidden globe: under a name of their own.
    expect(await page.evaluate((key) => (JSON.parse(localStorage.getItem(key)!) as { bests: Record<string, number> }).bests, STORE)).toEqual({ 'marks:flight2:world:easy': 70 });
  });

  test('bests made with the globe in view are not shown or beaten; 中国 has Easy and Normal, and the same hidden globe', async ({ page }) => {
    await saved(page, { bests: { 'marks:flight:china': 90, 'marks:flight:china:hard': 80, 'marks:flight:world': 95 } }, '/#/china');
    // Played before, so not New; at the Easy that the middle level became.
    await expect(row(page, 'flight').locator('.mode-tile-new')).toHaveCount(0);
    await expect(at(page, 'Capital Flight', 'Easy')).toBeVisible();
    await play(page, 'flight');
    const window = intro(page, 'Capital Flight');
    const offered = window.getByRole('group', { name: 'Difficulty' }).getByRole('button');
    await expect(offered).toHaveText(['Easy', 'Normal']);
    await expect(offered.nth(0)).toHaveAccessibleDescription('');
    await expect(offered.nth(1)).toHaveAccessibleDescription('One capital is only just furthest.');
    await offered.nth(1).click();
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.flight-plane')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show globe −10', exact: true })).toBeVisible();
    const round = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-flight-round') ?? '{}') as { level?: string });
    expect(round.level).toBe('hard');
    for (let asked = 0; asked < 5; asked += 1) {
      await page.waitForTimeout(450);
      await choices(page).nth((await question(page)).wrong).click();
      await expect(page.locator('.flight-list li')).toHaveCount(4);
      await page.waitForTimeout(450);
      await page.getByRole('button', { name: asked < 4 ? 'Next question →' : 'See results' }).click();
    }
    await expect(page.locator('.quiz-card .eyebrow')).toHaveText('Capital Flight complete · Normal · China');
    // A first best at this difficulty, though 80 was scored at it with the globe in view.
    await expect(page.locator('.quiz-card')).not.toContainText('80');
    const bests = await page.evaluate((key) => (JSON.parse(localStorage.getItem(key)!) as { bests: Record<string, number> }).bests, STORE);
    expect(bests['marks:flight:china:hard']).toBe(80);
    expect(bests['marks:flight2:china:hard']).toBeLessThan(80);
  });

  test('with Reduce Motion the plane stands still, part of the way there', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await saved(page, { settings: { skipStart: { flight: true } } });
    await play(page, 'flight');
    await expect(page.locator('.flight-plane')).toBeVisible();
    await expect(page.locator('.flight-plane-still')).toBeVisible();
    await expect(page.locator('.flight-plane-moving')).toBeHidden();
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(page.locator('.flight-plane-moving')).toBeVisible();
    await expect(page.locator('.flight-plane-still')).toBeHidden();
  });

  test('on the smallest phones the longest capital’s name is whole, at 15 px, and clear of the button', async ({ page }) => {
    for (const [width, height] of [[375, 548], [320, 568], [390, 664]] as const) {
      await page.setViewportSize({ width, height });
      await saved(page, { settings: { skipStart: { flight: true } } });
      await play(page, 'flight');
      await expect(page.locator('.flight-plane')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // The longest capital there is, where the question's own is written.
      await page.locator('.flight-plane-name').evaluate((name) => {
        name.textContent = 'Bandar Seri Begawan';
      });
      const fit = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        const [name, button, space, mark] = [box('.flight-plane-name'), box('.flight-show-globe'), box('.flight-globe'), box('.flight-plane-to')];
        const apart = name.right <= button.left || name.bottom <= button.top;
        return {
          size: Math.round(name.height) >= 17 && Math.round(name.height) <= 22, // a line of 15 px letters
          inside: name.left >= space.left && name.right <= space.right && name.bottom <= space.bottom + 0.5,
          apart,
          markClear: mark.bottom <= button.top || mark.right <= button.left,
          page: document.documentElement.scrollHeight - window.innerHeight,
        };
      });
      expect(fit, `${width} by ${height}`).toEqual({ size: true, inside: true, apart: true, markClear: true, page: 0 });
      await page.evaluate(() => sessionStorage.clear());
    }
  });
});

test.describe('difficulty in the round’s own words', () => {
  test('Results lists a Pinpoint round by its difficulty as it is called now, whatever it was recorded as', async ({ page }) => {
    const round = (at: string, more: object) => ({ at, scope: 'world', mode: 'pinpoint', score: 30000, xp: 5, ...more });
    await saved(page, {
      history: [
        round('2026-12-28T10:00:00.000Z', { level: 'hard', note: 'Europe' }),
        round('2026-12-27T10:00:00.000Z', { note: 'Well-known' }),
        round('2026-12-26T10:00:00.000Z', { note: 'Borders hidden · Africa' }),
        round('2026-12-25T10:00:00.000Z', { note: 'All but the smallest' }),
        round('2026-12-24T10:00:00.000Z', { note: 'All' }),
      ],
    });
    await page.goto('/#/results/world');
    const rows = page.locator('.history-list li');
    await expect(rows).toHaveCount(5);
    await expect(rows).toContainText(['Pinpoint · Normal · Europe', 'Pinpoint · Easy', 'Pinpoint · Hard · Africa', 'Pinpoint · All but the smallest', 'Pinpoint · Normal']);
  });
  // (Characters' "Change difficulty", where "Try short names" was, is in e2e/app.spec.ts, with the rest of its round.)
});
