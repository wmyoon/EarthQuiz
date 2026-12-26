// Playwright can't raise the on-screen keyboard, so the page is told what iOS would: a visual viewport that is
// shorter than the window, the rest of it covered (src/ui/keyboard.ts).
import type { Page } from '@playwright/test';

/** iOS 17 shrinks window.innerHeight along with the visual viewport; iOS 18 leaves it whole. `top`: how far it slid the page. */
export const raiseKeyboard = (page: Page, covered: number, ios: 17 | 18, top = 0): Promise<void> =>
  page.evaluate(
    ([height, version, slid]) => {
      const left = document.documentElement.clientHeight - height;
      Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => left });
      Object.defineProperty(window.visualViewport!, 'offsetTop', { configurable: true, get: () => slid });
      if (version === 17) Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => left });
      window.visualViewport!.dispatchEvent(new Event('resize'));
    },
    [covered, ios, top],
  );

export const lowerKeyboard = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const full = document.documentElement.clientHeight;
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => full });
    Object.defineProperty(window.visualViewport!, 'offsetTop', { configurable: true, get: () => 0 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => full });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  });

/** The page zoomed with two fingers. Chromium zooms it; WebKit can't, so the page is told what Safari would say. */
export const zoomPage = async (page: Page, scale: number): Promise<void> => {
  if (page.context().browser()?.browserType().name() === 'chromium') {
    const session = await page.context().newCDPSession(page);
    await session.send('Emulation.setPageScaleFactor', { pageScaleFactor: scale });
    await session.detach();
    return;
  }
  await page.evaluate((by) => {
    const part = document.documentElement.clientHeight / by;
    Object.defineProperty(window.visualViewport!, 'scale', { configurable: true, get: () => by });
    Object.defineProperty(window.visualViewport!, 'height', { configurable: true, get: () => part });
    window.visualViewport!.dispatchEvent(new Event('resize'));
  }, scale);
};
