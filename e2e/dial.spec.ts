// An estimate is answered on a dial (the Daily plan, package 7; WM chose the dial on 22 Dec 2026): no keyboard and no
// unit buttons. A quick hand moves in round figures, a slow one in finer steps, and a hand that rests can set any
// figure of three digits. The stops and the speed rules themselves are in scripts/tests/dial.test.ts.
import AxeBuilder from '@axe-core/playwright';
import { dial, dialValue } from './dial';
import { expect, Page, test } from './fixtures';
import { expectMainOnRight } from './layout';
import { shot } from './shot';

type Kind = 'Area' | 'Population';
const heading = (page: Page) => page.locator('.quiz-card h2').first();
const readout = (page: Page) => page.locator('.dial-readout');
const figure = (page: Page) => page.locator('.dial-readout output');
const submit = '.answer-dock button[type="submit"]';
const box = async (page: Page, selector: string) => (await page.locator(selector).first().boundingBox())!;
const scroll = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
const stop = async (page: Page): Promise<number> => Number(await dial(page).getAttribute('aria-valuenow'));
/** A figure's first digits: 1.5 for 1.5 million. */
const lead = (value: number): number => Number((value / 10 ** Math.floor(Math.log10(value) + 1e-9)).toPrecision(3));
const MAIN = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8];

/** Skips Free Play's questions up to its next estimate (of one kind, if asked), and says which it is. */
const toEstimate = async (page: Page, want?: Kind): Promise<Kind> => {
  for (let at = 0; at < 5; at += 1) {
    await expect(heading(page)).toHaveText(/^(Outline|Location|Capital|Population|Area)$/);
    const kind = (await heading(page).innerText()).trim();
    await page.waitForTimeout(500); // the double-tap guard
    if ((kind === 'Area' || kind === 'Population') && (!want || kind === want)) return kind;
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /Next question|See results/ }).click();
  }
  throw new Error(`a World round has ${want ?? 'an estimate'} in it`);
};

for (const size of [
  { width: 390, height: 664 },
  { width: 375, height: 548 },
] as const) {
  test(`an estimate has a dial where the number box and its unit buttons were, right above Submit, at ${size.width}×${size.height}`, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.setViewportSize(size);
    await page.goto('/#/classic/world/play');
    const kind = await toEstimate(page);
    const [start, unit] = kind === 'Area' ? ['5 thousand', 'km²'] : ['1.5 million', 'people'];

    // Nothing to type in, and no units to press.
    await expect(page.locator('.quiz-card').getByRole('textbox')).toHaveCount(0);
    await expect(page.getByRole('group', { name: 'Unit' })).toHaveCount(0);
    await expect(dial(page)).toHaveAccessibleName(kind === 'Area' ? 'Area in km²' : 'Population');
    // Where it stands is not an answer yet, and it says so.
    await expect(figure(page)).toHaveText(start);
    await expect(readout(page)).toContainText(`${unit} · slide to answer`);
    await expect(dial(page)).toHaveAttribute('aria-valuetext', `Not set. ${start} ${unit}`);

    const fits = async (what: string): Promise<void> => {
      const [outline, entry, button] = [await box(page, '.outline-preview'), await box(page, '.answer-entry'), await box(page, submit)];
      expect(outline.y + outline.height, `${kind}, ${what}: the outline is over the dial`).toBeLessThanOrEqual(entry.y + 0.5);
      expect(entry.y + entry.height, `${kind}, ${what}: the dial is over Submit`).toBeLessThanOrEqual(button.y + 0.5);
      expect(button.y + button.height, `${kind}, ${what}: Submit is on the screen`).toBeLessThanOrEqual(size.height);
      expect(outline.height, `${kind}, ${what}: the outline keeps some room`).toBeGreaterThan(60);
      expect(await scroll(page), `${kind}, ${what}: nothing to scroll`).toBeLessThanOrEqual(0);
      await expectMainOnRight(page.locator(submit), page.locator('.answer-dock .skip'));
    };
    await fits('as asked');
    await shot(page, { path: `docs/screenshots/${info.project.name}-${kind.toLowerCase()}-question.png` });
    const where = (await box(page, submit)).y;

    // Submit before the dial is moved: what is missing, under the dial.
    await page.locator(submit).click();
    await expect(page.locator('#answer-error')).toHaveText('Slide the dial first.');
    await fits('a message');
    await page.locator('.hint-button').click();
    await expect(page.locator('.answer-form > .hint')).toBeVisible();
    await fits('hint open');
    const [hint, entry] = [await box(page, '.answer-form > .hint'), await box(page, '.answer-entry')];
    expect(hint.y + hint.height, `${kind}: the hint is above the dial`).toBeLessThanOrEqual(entry.y + 0.5);
    expect((await box(page, submit)).y, `${kind}: Submit has not moved`).toBe(where);

    // + is an answer: the message goes, and the figure is the player's.
    await page.getByRole('button', { name: 'A little more' }).click();
    await expect(page.locator('#answer-error')).toHaveCount(0);
    await expect(readout(page)).not.toContainText('slide to answer');
    await expect(dial(page)).toHaveAttribute('aria-valuetext', kind === 'Area' ? '5.5 thousand km²' : '1.6 million people');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `axe, ${scheme}`).toEqual([]);
    }
    await page.locator(submit).click();
    await expect(page.locator('.feedback')).toContainText(kind === 'Area' ? /You said\s*5,500 km²/ : /You said\s*1,600,000/);
    expect(await scroll(page), `${kind}: answered`).toBeLessThanOrEqual(0);
  });
}

test('a quick hand lands on a round figure; a hand that rests gets every figure of three digits', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#/classic/world/play');
  await toEstimate(page);
  const before = await dialValue(page);

  // A flick: the whole of it inside a moment, so no machine is too slow to call it quick. It runs on, and comes to
  // rest on a main stop (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6 or 8).
  await dial(page).evaluate((node) => {
    const at = node.getBoundingClientRect();
    const y = at.y + at.height / 2;
    let x = at.x + at.width / 2;
    const fire = (type: string): boolean => node.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y }));
    fire('pointerdown');
    for (let i = 0; i < 3; i += 1) {
      x -= 12;
      fire('pointermove');
    }
    fire('pointerup');
  });
  await expect.poll(async () => Number(await dial(page).getAttribute('data-place')) % 1, 'it comes to rest on a main stop').toBe(0);
  await expect(dial(page)).toHaveAttribute('data-level', '0');
  const flicked = await dialValue(page);
  expect(MAIN, `${flicked} is a round figure`).toContain(lead(flicked));
  expect(flicked, 'pulled to the left, the figures rise').toBeGreaterThan(before);

  // A hand that rests: the scale opens for it, and then every step is one figure of three digits.
  const at = (await dial(page).boundingBox())!;
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(dial(page), 'a second of rest').toHaveAttribute('data-level', '2', { timeout: 10_000 });
  await expect(readout(page)).toContainText('· exact');
  await expect(figure(page), 'three digits, the noughts kept').toHaveText(/^(\d\.\d\d|\d\d\.\d|\d\d\d)( (thousand|million|billion))?$/);
  expect(await dialValue(page), 'resting moves nothing').toBe(flicked);
  const rested = await stop(page);
  // Ten px to a step, taken slowly: a hand that moves off (more than 24 px inside 120 ms) leaves the exact steps.
  for (const steps of [1, 2, 3]) {
    await page.mouse.move(x - 10 * steps, y);
    await expect.poll(() => stop(page), `${10 * steps} px: ${steps} exact step(s)`).toBe(rested + steps);
    await page.waitForTimeout(200);
  }
  await page.mouse.up();
  await expect(dial(page), 'once used, the exact steps stay').toHaveAttribute('data-level', '2');
  // + and − step at whatever level is open.
  await page.getByRole('button', { name: 'A little more' }).click();
  expect(await stop(page)).toBe(rested + 4);
  await page.getByRole('button', { name: 'A little less' }).click();
  expect(await stop(page)).toBe(rested + 3);
  const answer = await dialValue(page);
  expect(String(answer).replace(/\D/g, '').replace(/0+$/, '').length, `${answer} has three figures at most`).toBeLessThanOrEqual(3);

  // A hand that moves off leaves them: the finer stops again.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await expect(dial(page), 'a touch alone leaves them in').toHaveAttribute('data-level', '2');
  await page.mouse.move(x - 40, y);
  await expect(dial(page), '40 px at once').toHaveAttribute('data-level', '1');
  await page.mouse.up();

  await page.locator(submit).click();
  await expect(page.locator('.feedback')).toContainText('You said');
});

test('− and + move by a finer stop, run on while held, and stop at the ends of the scale', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('/#/classic/world/play');
  await toEstimate(page, 'Population');
  const more = page.getByRole('button', { name: 'A little more' });
  const less = page.getByRole('button', { name: 'A little less' });
  await more.click();
  await expect(figure(page)).toHaveText('1.6 million');
  await less.click();
  await less.click();
  await expect(figure(page)).toHaveText('1.4 million');

  // Held: after a moment it runs on, a stop at a time and then by main stops.
  const at = (await more.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await expect.poll(() => dialValue(page), { message: 'it runs on', timeout: 10_000 }).toBeGreaterThanOrEqual(2_000_000);
  await page.mouse.up();
  const held = await dialValue(page);
  await page.waitForTimeout(400);
  expect(await dialValue(page), 'let go, it stops').toBe(held);

  // The ends: 1 thousand and 2 billion people.
  await dial(page).focus();
  await page.keyboard.press('Home');
  await expect(figure(page)).toHaveText('1 thousand');
  await expect(less).toBeDisabled();
  await page.keyboard.press('End');
  await expect(figure(page)).toHaveText('2 billion');
  await expect(more).toBeDisabled();
  await expect(less).toBeEnabled();
});

test('by keys and by the wheel: arrows a finer stop, Shift an exact step, Page Up and Down a main stop, Enter submits', { tag: '@desktop' }, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'a keyboard and a mouse');
  test.setTimeout(120_000);
  await page.goto('/#/classic/world/play');
  await toEstimate(page, 'Population');
  // With a mouse and a keyboard the dial is ready for the keys as the question appears.
  await expect(dial(page)).toBeFocused();
  await expect(dial(page)).toHaveAttribute('aria-valuetext', 'Not set. 1.5 million people');
  const says = (text: string) => expect(dial(page)).toHaveAttribute('aria-valuetext', text);
  await page.keyboard.press('ArrowRight');
  await says('1.6 million people');
  await page.keyboard.press('ArrowUp');
  await says('1.7 million people');
  await page.keyboard.press('ArrowLeft');
  await says('1.6 million people');
  await page.keyboard.press('Shift+ArrowRight');
  await says('1.61 million people');
  await expect(readout(page)).toContainText('1.61 million');
  await expect(readout(page)).toContainText('people · exact');
  await page.keyboard.press('PageUp');
  await says('2 million people');
  await page.keyboard.press('PageUp');
  await says('2.5 million people');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageDown');
  await says('1.5 million people');

  // The wheel, or two fingers on a trackpad: a step at a time, and the page stays where it is.
  await dial(page).hover();
  await page.mouse.wheel(0, 30);
  await says('1.6 million people');
  await page.mouse.wheel(0, -60);
  await says('1.4 million people');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);

  await page.keyboard.press('Enter');
  await expect(page.locator('.feedback')).toContainText(/You said\s*1,400,000/);
});
