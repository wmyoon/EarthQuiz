// Tablets (iPad): the app is a phone-shaped column, so on a tablet held upright it is drawn larger to
// fill the screen's width, instead of a narrow column between wide empty margins. Safari does the
// scaling itself through the viewport meta tag (a fixed layout width), so taps, the map and the globe
// all keep their own coordinates. Held sideways, the screen's height limits it to a little larger (or
// none on a short one). Phones and computers are never changed (computers ignore the tag anyway).

/** Narrowest layout width we scale to, and the height the column needs (the phone tests use 664), in CSS pixels. */
const FIT_WIDTH = 500;
const FIT_HEIGHT = 680;
/** Never larger than this (the 13-inch iPad Pro upright). */
const MAX_SCALE = 1.6;
/** Safari's own bars at the top of the screen (address bar and tabs), roughly. */
const BROWSER_BARS = 80;

export const isTablet = (): boolean => {
  const touch = navigator.maxTouchPoints > 1;
  const shortSide = Math.min(screen.width, screen.height);
  return touch && shortSide >= 700;
};

/** The layout width for a screen of this size, or null to keep the device width. */
export const fitWidth = (width: number, height: number): number | null => {
  const scale = Math.min(width / FIT_WIDTH, (height - BROWSER_BARS) / FIT_HEIGHT, MAX_SCALE);
  return scale > 1.05 ? Math.round(width / scale) : null;
};

export const installTabletFit = (): void => {
  if (!isTablet()) return;
  document.documentElement.classList.add('tablet');
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) return;
  const deviceContent = meta.content;
  const apply = (): void => {
    // iOS keeps screen.width/height in the upright orientation; the media query says which way it's held.
    const long = Math.max(screen.width, screen.height);
    const short = Math.min(screen.width, screen.height);
    const landscape = window.matchMedia('(orientation: landscape)').matches;
    const width = landscape ? fitWidth(long, short) : fitWidth(short, long);
    const content = width ? `width=${width}, viewport-fit=cover` : deviceContent;
    if (meta.content !== content) meta.content = content;
  };
  apply();
  window.matchMedia('(orientation: landscape)').addEventListener('change', apply);
};
