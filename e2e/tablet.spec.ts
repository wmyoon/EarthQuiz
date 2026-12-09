// Tablets and phones held sideways (src/app/tabletFit.ts, the .turn-upright screen in index.html).
// The real check is Safari in the iOS Simulator (iPad A16, iPad mini 6th gen and iPhone 13 mini, upright
// and sideways); these
// guard the rules in a test browser. Playwright's WebKit reports no touch points, so the tablet test
// sets navigator.maxTouchPoints the way iPadOS Safari does.
import { expect, test } from './fixtures';

const ipad = (width: number, height: number) => ({
  baseURL: test.info().project.use.baseURL,
  viewport: { width, height: height - 100 },
  screen: { width, height },
  hasTouch: true,
  isMobile: true,
});

test('an iPad draws the column larger to fill the screen: upright up to the width, sideways only as much as the height allows', async ({ browser, browserName }) => {
  test.skip(browserName !== 'webkit', 'the viewport meta tag needs mobile WebKit');
  for (const [width, height, expected] of [
    [820, 1180, 513], // iPad (A16), upright: the largest scale, 1.6
    [744, 1133, 500], // iPad mini (6th gen), upright
  ] as const) {
    const context = await browser.newContext(ipad(width, height));
    await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveClass(/\btablet\b/);
    await expect.poll(() => page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content)).toBe(`width=${expected}, viewport-fit=cover`);
    await context.close();
  }
  // Sideways (iPad A16): the height (820) limits it to a little larger.
  const context = await browser.newContext({ ...ipad(1180, 820), screen: { width: 820, height: 1180 } });
  await context.addInitScript(() => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { get: () => 5 }));
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\btablet\b/);
  expect(await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name="viewport"]')?.content)).toBe('width=1084, viewport-fit=cover');
  await context.close();
});

test('a phone held sideways asks to be turned upright; upright, the app shows', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'phone', 'pointer: coarse needs Chromium mobile emulation; once is enough');
  // iPhone 15 and iPhone 13 mini, sideways then upright.
  for (const [width, height] of [[844, 390], [812, 375]] as const) {
    const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width, height }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.getByText('Turn your phone upright to play EarthQuiz.')).toBeVisible();
    await expect(page.locator('#root')).toHaveCSS('visibility', 'hidden');
    await page.setViewportSize({ width: height, height: width });
    await expect(page.getByText('Turn your phone upright to play EarthQuiz.')).toBeHidden();
    await expect(page.locator('#root')).toHaveCSS('visibility', 'visible');
    await context.close();
  }
});

test('a computer with a short window never sees the turn-upright screen', async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'a computer: the desktop project');
  const context = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 1000, height: 450 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByText('Turn your phone upright to play EarthQuiz.')).toBeHidden();
  await context.close();
});
