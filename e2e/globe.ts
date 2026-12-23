// Home's globe in the browser tests: where it is and what it says of itself, a hand on it, and the colours of points of
// the page. The box says where it faces (data-facing, data-latitude, and data-near: how many times nearer than the whole
// globe) and what it is doing (data-motion).
import type { Page } from './fixtures';

export const globe = (page: Page) => page.locator('.front-stage .hero-globe-box');

/** A longitude brought into -180 to 180, and the short way from one to another. */
export const wrap = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;
export const round = (from: number, to: number): number => wrap(to - from);
export const facing = async (page: Page): Promise<number> => Number(await globe(page).getAttribute('data-facing'));

/**
 * One press on the page: down at the first point, through the rest, and up at the last. `gap`: ms between its moves
 * (none: all at one moment, which is the fastest push there is). `hold`: ms the finger rests before it lifts (a finger
 * that has rested has not pushed). `cancel`: the browser takes the press for its own instead of the finger lifting.
 * Returns where the globe faced just before.
 */
export const hand = (page: Page, points: Array<[number, number]>, how: { gap?: number; hold?: number; cancel?: boolean } = {}): Promise<number> =>
  page.evaluate(
    async ([path, gap, hold, cancel]) => {
      const before = Number(document.querySelector('.front-stage .hero-globe-box')!.getAttribute('data-facing'));
      const [x0, y0] = path[0];
      const target = document.elementFromPoint(x0, y0)!;
      const send = (type: string, [x, y]: [number, number]): boolean =>
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, isPrimary: true, pointerType: 'touch', clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
      send('pointerdown', path[0]);
      for (const point of path.slice(1)) {
        if (gap) await wait(gap);
        send('pointermove', point);
      }
      if (hold) await wait(hold);
      send(cancel ? 'pointercancel' : 'pointerup', path[path.length - 1]);
      return before;
    },
    [points, how.gap ?? 0, how.hold ?? 0, how.cancel ?? false] as const,
  );

/** The colours of points of the page ([x, y] in CSS px), read from a picture of it: [red, green, blue] for each. */
export const coloursAt = async (page: Page, points: Array<[number, number]>): Promise<number[][]> => {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ([picture, at]) => {
      const bytes = Uint8Array.from(atob(picture as string), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return (at as Array<[number, number]>).map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
    },
    [png, points] as const,
  );
};
export const apart = (a: number[], b: number[]): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
