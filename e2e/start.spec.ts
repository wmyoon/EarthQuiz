// How a game starts (WM, 13 Dec 2026): its tile opens the game with the Daily's see-through "How to play" window
// over it and one button, Play. Under Play, "Skip this screen next time", in every game (WM, 19 Dec 2026), and
// for that game only. A ? in the game brings the window back. The window is named after the game and what it is
// for, and lists every difficulty with what it asks (WM, 26 Dec 2026): Easy, Normal and Hard in every game, under the
// one word "Difficulty" (WM, 28 Dec 2026; e2e/difficulty.spec.ts has the Games page's own list of them).
// A round left under way carries on from its tile, which says "Resume".
//
// Learn opens behind the same window (WM, 26 Dec 2026), shorter: what Learn is for and three things to do in it. It
// comes up each time Learn is opened unless its box is ticked or Settings switches it off, and never over a place
// opened from an answer or a link. The other specs have a tester with it switched off (fixtures.ts).
import { expect, Page, test } from './fixtures';

/** A game's row on Games: its tile. A press on it plays (all but its end, where a game's difficulty is). */
const tile = (page: Page, name: string) => page.locator('nav.mode-tiles .mode-tile').filter({ has: page.locator('.mode-tile-title', { hasText: new RegExp(`^${name}$`) }) });
// A game's window is named after the game, then what the game is for; the Daily's is "How to play".
const intro = (page: Page) => page.getByRole('dialog', { name: /^(How to play$|(Free Practice|Pinpoint|Quick Pick|Size Off|Silhouette|Capital Flight|Characters|Review) )/ });
const play = (page: Page) => intro(page).getByRole('button', { name: 'Play', exact: true });
const skipBox = (page: Page) => intro(page).getByRole('checkbox', { name: 'Skip this screen next time' });
const roundBar = (page: Page) => page.locator('.round-bar');
const help = (page: Page) => roundBar(page).getByRole('button', { name: 'How to play' });
/** What a game's window has to choose from, where it asks. */
const LEVELS: Record<string, string[]> = { Pinpoint: ['Easy', 'Normal', 'Hard'], 'Quick Pick': ['Easy', 'Normal', 'Hard'], Silhouette: ['Normal', 'Hard'] };
/** Pinpoint's window has its region too, on a row under its difficulties (WM, 30 Dec 2026; e2e/region.spec.ts has the rest). */
const REGION_ROW: Record<string, string[]> = { Pinpoint: ['Region Whole world▾'] };
/** A window's buttons: one for each level, which says the level's name and no more, Pinpoint's region, then Play. */
const expectLevels = (page: Page, levels: string[], more: string[] = []): Promise<void> => expect(intro(page).getByRole('button')).toHaveText([...levels, ...more, 'Play']);

test.describe('how a game starts', () => {
  test('every game opens behind the same window: the game’s name, what it is for, how to play, Play, and nothing about scoring; put away, nothing has begun', async ({ page }) => {
    await page.goto('/#/');
    // The games in their order: Size Off before Quick Pick (WM, 26 Dec 2026).
    await expect(page.locator('nav.mode-tiles .mode-tile-title')).toHaveText(['Free Practice', 'Pinpoint', 'Size Off', 'Quick Pick', 'Capital Flight', 'Silhouette']);
    for (const [name, aim, round, says] of [
      ['Free Practice', 'Practise the Daily', 'five questions, each about a different country.', ''],
      ['Pinpoint', 'Find countries on the globe', 'Five countries, one at a time.', 'You’re given the name of a country'],
      ['Quick Pick', 'Name countries on the map', 'Ten countries a round.', 'Normal and Hard are against the clock'],
      ['Size Off', 'Pick the bigger country', 'A round lasts until your first wrong answer.', 'Each correct answer builds your chain'],
      ['Silhouette', 'Name countries by outline', 'Five outlines, six guesses for each.', 'Each wrong guess gives a clue'],
    ]) {
      await tile(page, name).click();
      await expect(intro(page)).toHaveClass(/glass-dialog/);
      await expect(intro(page)).toHaveClass(/daily-intro/);
      await expect(intro(page).locator('.how-steps > li').first()).toBeVisible();
      // The title has the focus: on an iPhone the text under it was outlined in blue. It says which game this is,
      // in small letters, then what the game is for; the line under it says what a round is.
      const title = intro(page).locator('.glass-body > h2');
      await expect(title).toBeFocused();
      await expect(title).toHaveText(`${name} ${aim}`);
      await expect(title.locator('.how-game')).toHaveText(name);
      await expect(intro(page).locator('.glass-body > h2 + p')).toContainText(round);
      await expect(intro(page)).toContainText(says);
      await expectLevels(page, LEVELS[name] ?? [], REGION_ROW[name]);
      await expect(intro(page)).not.toContainText(/5,000|points|score|\bmarks?\b|medal/i);
      // The game itself is behind it.
      await expect(roundBar(page)).toBeVisible();
      await expect(skipBox(page)).not.toBeChecked();
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/#\/$/);
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await expect(page.locator('main')).not.toContainText('In progress');
    }
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(intro(page).locator('.glass-body > h2')).toHaveText('Characters Read place names in Chinese');
    await expect(intro(page)).toContainText('You get two tries.');
    await expectLevels(page, ['Normal', 'Hard']);
    await expect(skipBox(page)).not.toBeChecked();
  });

  test('a game with difficulties can be skipped too: it starts at the one last played, and the list stays up while it is changed', async ({ page }) => {
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await intro(page).getByRole('button', { name: 'Hard', exact: true }).click();
    await skipBox(page).check();
    await play(page).click();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await page.goto('/#/china');
    await tile(page, 'Characters').click();
    await expect(roundBar(page)).toContainText('Characters · Hard');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await skipBox(page).check();
    // Ticked, then another level: it draws a new round, and the window is still there for Play.
    await intro(page).getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    await expect(intro(page).getByRole('button', { name: 'Normal', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(skipBox(page)).toBeChecked();
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/china');
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\//);
    await expect(roundBar(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('on the smallest iPhone, Play and the box under it are in view in a window that lists difficulties', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 548 });
    for (const [home, name] of [['/#/', 'Pinpoint'], ['/#/', 'Quick Pick'], ['/#/', 'Silhouette'], ['/#/china', 'Silhouette'], ['/#/china', 'Characters']]) {
      await page.goto(home);
      await tile(page, name).click();
      await expect(play(page)).toBeInViewport({ ratio: 1 });
      await expect(skipBox(page)).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  });

  // One test for each size: on GitHub, where the globe behind Pinpoint's window is drawn without a graphics chip, all
  // three in one test ran to the test's time limit.
  for (const [width, height] of [[390, 664], [375, 548], [320, 568]]) {
    test(`what a round asks is chosen the same way in every game: every level is listed with what it asks, each on one line, and choosing one moves nothing, at ${width} × ${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      for (const [hash, asks, press] of [
        ['#/pinpoint/world/easy/all', ['125 countries, each over 3 million people.', 'All 212 countries and territories.', 'No borders: the 159 joined to another.']],
        // One region: its own counts; territories are named only where there are some; and the longest title, which
        // takes two lines on the smaller phones. (Its window as it opens: each level pressed is one more globe to draw.)
        ['#/pinpoint/world/easy/north-america', ['10 countries, each over 3 million people.', 'All 34 countries and territories.', 'No borders: the 14 joined to another.'], 'first'],
        ['#/pinpoint/world/easy/south-america', ['10 countries, each over 3 million people.', 'All 12 countries.', 'No borders: the 12 joined to another.'], 'first'],
        ['#/pinpoint/china/easy/all', ['In English: Jilin.', 'In Chinese, in full: 吉林省.', 'In Chinese, in full (吉林省) or short (吉).']],
        // Quick Pick's Easy has no clock; its Hard asks more countries (WM, 28 Dec 2026).
        ['#/choice/world/all', ['125 countries. Untimed.', '125 countries. 10 seconds each.', '175 countries. 10 seconds each.']],
        ['#/characters', ['In full: 吉林省.', 'One character: 吉.']],
        ['#/silhouette/world', ['North is at the top.', 'Rotated by a random amount.']],
        ['#/silhouette/china', ['North is at the top.', 'Rotated by a random amount.']],
        // Capital Flight's levels are how hard its five questions are (WM, 26 Dec 2026). 中国 has two: its Easy has no
        // line under its name, as the World's Normal has none, and its row is as tall as the others.
        ['#/flight/world', ['One capital is furthest by a long way.', '', 'One capital is only just furthest.']],
        ['#/flight/china', ['', 'One capital is only just furthest.']],
      ] as ReadonlyArray<readonly [string, readonly string[], 'first'?]>) {
        // (A Characters round behind its window carries on after a reload: start each one afresh.)
        await page.goto('/#/');
        await page.evaluate(() => sessionStorage.clear());
        await page.goto(`/${hash}`);
        // One word over them in every game; each level under it is a button that says its name, and is described by
        // what it asks.
        await expect(intro(page).locator('.intro-setup .results-label')).toHaveText(['Difficulty']);
        const choice = intro(page).getByRole('group', { name: 'Difficulty' });
        await expect(choice.getByRole('button')).toHaveCount(asks.length);
        await expect(choice.locator('.level-asks')).toHaveText(asks.filter(Boolean));
        const seen: string[] = [];
        for (let i = 0; i < (press === 'first' ? 1 : asks.length); i += 1) {
          await choice.getByRole('button').nth(i).click();
          await expect(choice.getByRole('button').nth(i)).toHaveAttribute('aria-pressed', 'true');
          await expect(choice.getByRole('button', { pressed: true })).toHaveCount(1);
          await expect(choice.getByRole('button').nth(i)).toHaveAccessibleDescription(asks[i]);
          seen.push(
            await intro(page).evaluate((dialog) => {
              const box = [...dialog.querySelectorAll('button')].at(-1)!.getBoundingClientRect(); // Play
              const texts = [...dialog.querySelectorAll('.level-name, .level-asks')];
              const lines = Math.max(...texts.map((text) => Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight))));
              const cut = [...dialog.querySelectorAll('.level-list, .level-row'), ...texts].some((el) => el.scrollWidth > el.clientWidth);
              // A press on a level's line is a press on its button: the button reaches over its whole row. (A level
              // with no line: a press under its name.)
              const rows = [...dialog.querySelectorAll('.level-row')].every((row) => {
                const [box, line] = [row.getBoundingClientRect(), (row.querySelector('.level-asks') ?? row.querySelector('button')!).getBoundingClientRect()];
                return document.elementFromPoint(line.left + line.width / 2, line.top + line.height / 2) === row.querySelector('button') && document.elementFromPoint(box.right - 4, box.bottom - 4) === row.querySelector('button');
              });
              if (!rows) return 'a row is not its button’s';
              // No level is taller than another, with a line under its name or without.
              if (new Set([...dialog.querySelectorAll('.level-row')].map((row) => Math.round(row.getBoundingClientRect().height))).size > 1) return 'the rows differ in height';
              return `${lines} line, Play at ${Math.round(box.top)}, ${cut ? 'a level cut' : 'levels whole'}, ${[dialog, dialog.querySelector('.glass-body')!].some((el) => el.scrollHeight > el.clientHeight + 1) ? 'scrolls' : 'no scroll'}`;
            }),
          );
        }
        expect(new Set(seen).size, `${hash} at ${width} × ${height}: ${seen.join(' / ')}`).toBe(1);
        expect(seen[0], `${hash} at ${width} × ${height}`).toMatch(/^1 line, .+ levels whole, no scroll$/);
      }
    });
  }

  test('Pinpoint’s window says where the pins go and how one is dropped: on the globe, or on the flat map where the device or the player has that', { tag: ['@desktop', '@fallback'] }, async ({ page }, info) => {
    // A browser that can't draw the globe (the no-webgl run) is on the flat map from the start. A finger has the globe's
    // crosshair and taps the flat map; a mouse clicks either.
    const [noGlobe, mouse] = [info.project.name === 'no-webgl', !info.project.name.startsWith('phone')];
    const title = (page: Page) => intro(page).locator('.glass-body > h2');
    const drop = (page: Page) => intro(page).locator('.how-steps > li').last().locator('p');
    const onGlobe = mouse ? 'Click the country on the globe, then press Submit.' : 'Turn the globe until the country is under the crosshair, then press Drop pin.';
    const onMap = (place: string): string => `${mouse ? 'Click' : 'Tap'} the ${place} on the map, then press Submit.`;
    await page.goto('/#/pinpoint/world/easy/all');
    await expect(title(page)).toHaveText(noGlobe ? 'Pinpoint Find countries on the map' : 'Pinpoint Find countries on the globe');
    await expect(intro(page).locator('.how-steps > li > h2')).toHaveText(['You’re given the name of a country', 'Drop your pin on it']);
    await expect(drop(page)).toHaveText(noGlobe ? onMap('country') : onGlobe);
    if (!noGlobe) {
      // The player's own choice of the flat map (Map options): the ? says so at once, and so does the next round's window.
      await play(page).click();
      await page.getByRole('button', { name: 'Map options' }).click({ timeout: 60_000 });
      await page.getByRole('dialog', { name: 'Map options' }).getByRole('button', { name: 'Flat map', exact: true }).click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await help(page).click();
      await expect(title(page)).toHaveText('Pinpoint Find countries on the map');
      await expect(drop(page)).toHaveText(onMap('country'));
      await page.keyboard.press('Escape');
      await page.evaluate(() => sessionStorage.clear());
      await page.goto('/#/');
      await page.goto('/#/pinpoint/world/easy/all');
      await expect(title(page)).toHaveText('Pinpoint Find countries on the map');
      await expect(drop(page)).toHaveText(onMap('country'));
    }
    // China has one map, a flat one.
    await page.goto('/#/pinpoint/china/easy/all');
    await expect(title(page)).toHaveText('Pinpoint Find provinces on the map');
    await expect(drop(page)).toHaveText(onMap('province'));
  });

  test('Pinpoint says what leaving means in its ? on every phone, and before a round wherever its region leaves room for it', async ({ page }) => {
    const leaving = (page: Page) => intro(page).getByText('If you leave during a round, the place you were on is replaced by a new one.');
    const scrolls = (page: Page) => intro(page).locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight);
    // Three levels and the region's row leave room for it on an iPhone 13 in Safari, on both maps. On the two shortest
    // phones the line gives way to the row before a round (WM, 30 Dec 2026), as it once did to a fourth level; the ?
    // in the game, whose window has neither, says it on every phone.
    for (const [width, height] of [[390, 664], [375, 548], [320, 568]] as const) {
      await page.setViewportSize({ width, height });
      for (const scope of ['china', 'world'] as const) {
        await page.goto(`/#/pinpoint/${scope}/easy/all`);
        await expect(intro(page).locator('.level-row').first()).toBeVisible();
        await expect(intro(page).locator('.region-pick'), `${scope} at ${width} × ${height}: the region’s row`).toBeInViewport({ ratio: 1 });
        if (height >= 600) await expect(leaving(page), `${scope} at ${width} × ${height}`).toBeInViewport({ ratio: 1 });
        else await expect(leaving(page), `${scope} at ${width} × ${height}`).toBeHidden();
        await expect(play(page), `${scope} at ${width} × ${height}: Play`).toBeInViewport({ ratio: 1 });
        expect(await scrolls(page), `${scope} at ${width} × ${height}: scrolls`).toBeLessThanOrEqual(1);
      }
      await play(page).click();
      await help(page).click();
      await expect(leaving(page), `the ? at ${width} × ${height}`).toBeInViewport({ ratio: 1 });
      expect(await scrolls(page), `the ? at ${width} × ${height}: scrolls`).toBeLessThanOrEqual(1);
      // Out of the game before its round is cleared: a globe that arrives after that would save the round again, and the
      // next window wouldn't open (it did once on GitHub, 27 Dec 2026).
      await page.goto('/#/');
      await expect(tile(page, 'Pinpoint')).toBeVisible();
      await page.evaluate(() => sessionStorage.clear());
    }
  });

  test('Quick Pick gives nothing away behind the window: map covered, names hidden, clock still', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Quick Pick').click();
    await expect(play(page)).toBeVisible();
    // A new player is at Easy, which has no clock: the map is covered and the names hidden all the same.
    await expect(page.locator('.spot-ready')).toBeVisible();
    await expect(page.locator('.choice-option').first()).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await expect(page.locator('.spot-timer')).toHaveCount(0);
    // Normal has the clock, which waits for Play.
    await intro(page).getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(page.locator('.spot-ready')).toBeVisible();
    await expect(page.locator('.choice-option').first()).toHaveCSS('color', 'rgba(0, 0, 0, 0)');
    await page.waitForTimeout(1500);
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await play(page).click();
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.locator('.choice-option').first()).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^(10|9)/);
  });

  test('the box skips that game only, and Quick Pick against the clock then starts with a Ready beat', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Quick Pick').click();
    await skipBox(page).check();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);

    // At Easy there is no clock to get ready for: straight in, and a name can be picked.
    await tile(page, 'Quick Pick').click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.choice-option').first()).not.toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-ready, .spot-timer')).toHaveCount(0);
    await page.locator('.round-bar .home-link').click();
    await page.getByRole('button', { name: 'Quit round' }).click();
    await expect(page).toHaveURL(/#\/$/);
    // Normal, chosen on its row, as the window is no longer there to choose it in.
    await page.getByRole('button', { name: 'Easy, Quick Pick difficulty', exact: true }).click();
    await page.getByRole('dialog', { name: 'Quick Pick Difficulty' }).getByRole('button', { name: 'Normal', exact: true }).click();
    await page.getByRole('dialog', { name: 'Quick Pick Difficulty' }).getByRole('button', { name: 'Done' }).click();

    await tile(page, 'Quick Pick').click();
    // Straight in: no clock runs behind "Ready", and no name can be picked yet.
    await expect(page.locator('.spot-ready')).toHaveText('Ready');
    await expect(page.locator('.spot-timer-seconds')).toHaveText(/^10/);
    await expect(page.locator('.choice-option').first()).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator('.spot-ready')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/');
    await tile(page, 'Size Off').click();
    await expect(play(page)).toBeVisible();
  });

  test('the ? in a game brings the window back, with the box; not the Daily’s', async ({ page }) => {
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
      await expect(skipBox(page)).toBeVisible();
      await page.keyboard.press('Escape');
    }
    // The Daily has no window before it: its rules are behind the ? only, and there is nothing to skip.
    await page.goto('/#/daily/world/play');
    await expect(roundBar(page)).toBeVisible();
    await expect(intro(page)).toHaveCount(0);
    await help(page).click();
    await expect(intro(page).getByRole('checkbox')).toHaveCount(0);
  });

  test('a round left under way carries on from its tile, which says Resume', async ({ page }) => {
    for (const [name, hash] of [['Size Off', 'bigger'], ['Silhouette', 'silhouette'], ['Pinpoint', 'pinpoint']] as const) {
      await page.goto('/#/');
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
      const over = (await page.locator('.pair-window.miss').count()) > 0;
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
      if (over) break;
    }
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ in a row/ })).toBeVisible();
    await page.getByRole('link', { name: 'EarthQuiz: back to Games' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test('Pinpoint’s window holds its difficulties, and opens at the one last played', async ({ page }) => {
    await page.goto('/#/');
    await tile(page, 'Pinpoint').click();
    await intro(page).getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(intro(page).getByRole('button', { name: 'Normal', exact: true })).toHaveAttribute('aria-pressed', 'true');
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
    // Its row on Games says so, and the window opens there.
    await expect(page.getByRole('button', { name: 'Normal, Pinpoint difficulty', exact: true })).toBeVisible();
    await tile(page, 'Pinpoint').click();
    await expect(intro(page).getByRole('button', { name: 'Normal', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Characters asks its level in the window, starts on its first question, and remembers it', async ({ page }) => {
    await page.goto('/#/characters');
    await intro(page).getByRole('button', { name: 'Hard', exact: true }).click();
    await play(page).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.characters-prompt')).toBeFocused();
    await expect(roundBar(page)).toBeVisible();
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/china');
    await expect(page.getByRole('button', { name: 'Hard, Characters difficulty', exact: true })).toBeVisible();
    await tile(page, 'Characters').click();
    await expect(intro(page).getByRole('button', { name: 'Hard', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Quick Pick keeps a round left under way, and a question left against the clock counts as time’s up', async ({ page }) => {
    for (const home of ['/#/', '/#/china']) {
      await page.goto(home);
      await expect(page.locator('.mode-tile-paused')).toHaveCount(0);
      await tile(page, 'Quick Pick').click();
      // The World's Easy has no clock (e2e/difficulty.spec.ts has what leaving means there); 中国 has one always.
      if (home === '/#/') await intro(page).getByRole('button', { name: 'Normal', exact: true }).click();
      await play(page).click();
      await expect(page.locator('.choice-option')).toHaveCount(4);
      await page.waitForTimeout(450);
      await page.keyboard.press('1');
      await page.waitForTimeout(450); // past the double-tap guard on Next
      await page.getByRole('button', { name: 'Next question →' }).click();
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await page.locator('.round-bar .home-link').click();
      await page.getByRole('button', { name: 'Save and leave' }).click();

      // Marked on its tile, and read out; the tile goes straight back in.
      const nameIt = tile(page, 'Quick Pick');
      await expect(nameIt.locator('.mode-tile-paused')).toHaveText('Resume');
      await expect(nameIt).toContainText('In progress');
      await nameIt.click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(roundBar(page)).toContainText(/2\/(10|8)/);
      await expect(page.locator('.spot-said')).toContainText('You were away: time’s up.');
      await expect(page.getByRole('button', { name: 'Next question →' })).toBeVisible();
      await page.evaluate(() => sessionStorage.clear());
    }
  });
});

test.describe('Learn’s window', () => {
  /** As a player has it: the other specs' tester has it switched off (fixtures.ts). */
  const withWindow = (page: Page): Promise<void> =>
    page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { skipStart: { learn: false } } }));
    });
  const learnWindow = (page: Page) => page.getByRole('dialog', { name: /^Learn / });
  const start = (page: Page) => learnWindow(page).getByRole('button', { name: 'Start', exact: true });
  const box = (page: Page) => learnWindow(page).getByRole('checkbox', { name: 'Skip this screen next time' });
  const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });
  const map = (page: Page, name: RegExp) => page.getByRole('group', { name: 'World or China' }).getByRole('button', { name });
  const search = (page: Page) => page.getByRole('searchbox', { name: /Search/ });

  test('Learn opens behind a short window: its name, what it is for, three things to do, Start and the box, on every phone', async ({ page }) => {
    await withWindow(page);
    for (const size of [{ width: 390, height: 664 }, { width: 375, height: 548 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      await page.goto('/#/');
      await tab(page, 'Learn').click();
      // The games' own window, with the title in the focus.
      await expect(learnWindow(page)).toHaveClass(/glass-dialog/);
      await expect(learnWindow(page)).toHaveClass(/game-intro-dialog/);
      const title = learnWindow(page).locator('.glass-body > h2');
      await expect(title).toBeFocused();
      await expect(title).toHaveText('Learn Look up any country');
      await expect(title.locator('.how-game')).toHaveText('Learn');
      await expect(learnWindow(page).locator('.glass-body > h2 + p')).toHaveText('Its outline, capital, population, area and neighbours.');
      await expect(learnWindow(page).locator('.how-steps > li')).toHaveText(['Tap a place on the map', 'Or search by name or capital', 'Tables lists every capital, area and population']);
      await expect(learnWindow(page).getByRole('button')).toHaveText(['Start']);
      await expect(box(page)).not.toBeChecked();
      // Short: all of it is in view with nothing to scroll, and each line of it on one line but the last on the narrowest phone.
      await expect(title).toBeInViewport({ ratio: 1 });
      await expect(start(page)).toBeInViewport({ ratio: 1 });
      await expect(box(page)).toBeInViewport({ ratio: 1 });
      expect(await learnWindow(page).locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight), `${size.width} wide: the window scrolls`).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width} wide: scrolls sideways`).toBeLessThanOrEqual(0);
      // As in a game's, nothing about scoring.
      await expect(learnWindow(page)).not.toContainText(/5,000|points|score|\bmarks?\b|medal/i);
      // Learn itself is behind it, and stays when the window is put away: there is nothing to go back to.
      await expect(search(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(learnWindow(page)).toHaveCount(0);
      await expect(page).toHaveURL(/#\/learn\/world$/);
      await expect(page.getByRole('heading', { level: 1, name: 'World countries' })).toBeVisible();
    }
  });

  test('it comes back each time Learn is opened, in the words of the map chosen; not for World or 中国 inside Learn, and never over a place', async ({ page }) => {
    await withWindow(page);
    await page.goto('/#/learn/world');
    await start(page).click();
    await expect(learnWindow(page)).toHaveCount(0);
    // Moving about in Learn: a place, the tables, the other map.
    await search(page).fill('Peru');
    await page.locator('.place-option', { hasText: 'Peru' }).click();
    await expect(page.getByRole('heading', { level: 2, name: /^Peru/ })).toBeVisible();
    await page.getByRole('navigation', { name: 'Learn', exact: true }).getByRole('link', { name: 'Tables' }).click();
    await expect(page).toHaveURL(/#\/learn\/world\/tables$/);
    await map(page, /China/).click();
    await expect(page).toHaveURL(/#\/learn\/china/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Left and opened again: it is back, about provinces.
    await tab(page, 'Games').click();
    await tab(page, 'Learn').click();
    await expect(learnWindow(page).locator('.glass-body > h2')).toHaveText('Learn Look up any province');
    await expect(box(page)).not.toBeChecked();
    await start(page).click();
    await expect(page).toHaveURL(/#\/learn\/china/);

    // A place opened from an answer ("See France in Learn" is a link to this address) or from a link: the place, at once.
    await tab(page, 'Games').click();
    await page.evaluate(() => {
      window.location.hash = '#/learn/world/FRA';
    });
    await expect(page.getByRole('heading', { level: 2, name: /^France/ })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Nor when the Learn tab is pressed from there: Learn is already open.
    await tab(page, 'Learn').click();
    await expect(page).toHaveURL(/#\/learn\/world$/);
    await expect(search(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A link opened from outside the app, the same.
    await page.goto('/about');
    await page.goto('/#/learn/china/CN-GD');
    await expect(page.getByRole('heading', { level: 2, name: /Guangdong/ })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('its box switches it off, for Learn only, and Settings switches it back on', async ({ page }) => {
    await withWindow(page);
    await page.goto('/#/learn/world');
    await box(page).check();
    await start(page).click();
    await tab(page, 'Games').click();
    await tab(page, 'Learn').click();
    await expect(search(page)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A game's window is its own.
    await tab(page, 'Games').click();
    await tile(page, 'Size Off').click();
    await expect(play(page)).toBeVisible();
    await expect(skipBox(page)).not.toBeChecked();
    // Putting a game's window away goes back to the Games page: wait for it, or it can land after the next address.
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/#\/$/);

    // Settings: Learn is the last switch, after the games.
    await page.goto('/#/settings/world');
    const row = page.getByRole('button', { name: /^Instructions before a game/ });
    await expect(row).toHaveText('Instructions before a gameOff for Learn');
    await row.click();
    const sheet = page.getByRole('dialog', { name: 'Instructions before a game' });
    expect(await sheet.getByRole('switch').evaluateAll((all) => all.map((el) => el.getAttribute('aria-label')))).toEqual(['Free Practice', 'Pinpoint', 'Size Off', 'Quick Pick', 'Capital Flight', 'Characters', 'Silhouette', 'Review', 'Learn']);
    const learn = sheet.getByRole('switch', { name: 'Learn', exact: true });
    await expect(learn).toHaveAttribute('aria-checked', 'false');
    await learn.click();
    await expect(learn).toHaveAttribute('aria-checked', 'true');
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(row).toHaveText('Instructions before a gameOn for every game');
    await page.goto('/#/learn/world');
    await expect(start(page)).toBeVisible();
    await expect(box(page)).not.toBeChecked();
  });
});
