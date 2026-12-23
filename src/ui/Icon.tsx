// The app's own line icons, in place of emoji, which each phone draws its own way (WM, 21 Dec 2026).
// One set (WM, 8 Dec 2026): every icon's ink fills the same 18-unit box (3 to 21) in the 24-unit viewBox, centred on
// 12,12, and is drawn with the same stroke (shell.css: .icon, .tab-bar svg). Keep new icons to that box.
import { ReactNode } from 'react';

export type IconName = 'play' | 'games' | 'learn' | 'results' | 'passport' | 'calendar' | 'flame' | 'snowflake' | 'stopwatch';

export const ICON_PATHS: Record<IconName, ReactNode> = {
  play: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2 5.5 6 3.5-6 3.5Z" />,
  // Four tiles: the list of games (WM, 22 Dec 2026). The triangle above stays where it means play.
  games: <path d="M4.6 3h4.800a1.600 1.600 0 0 1 1.600 1.600v4.800a1.600 1.600 0 0 1-1.600 1.600H4.600a1.600 1.600 0 0 1-1.600-1.600V4.600A1.600 1.600 0 0 1 4.600 3ZM14.600 3h4.800a1.600 1.600 0 0 1 1.600 1.600v4.800a1.600 1.600 0 0 1-1.600 1.600h-4.800a1.600 1.600 0 0 1-1.600-1.600V4.600a1.600 1.600 0 0 1 1.600-1.600ZM4.600 13h4.800a1.600 1.600 0 0 1 1.600 1.600v4.800a1.600 1.600 0 0 1-1.600 1.600H4.600a1.600 1.600 0 0 1-1.600-1.600v-4.800a1.600 1.600 0 0 1 1.600-1.600ZM14.600 13h4.800a1.600 1.600 0 0 1 1.600 1.600v4.800a1.600 1.600 0 0 1-1.600 1.600h-4.800a1.600 1.600 0 0 1-1.600-1.600v-4.800a1.600 1.600 0 0 1 1.600-1.600Z" />,
  learn: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 2.6 15.4 0 18M12 3c-2.6 2.6-2.6 15.4 0 18" />
    </>
  ),
  // A trophy: cup, two handles, stem and foot.
  results: <path d="M6.5 3h11v6.5a5.5 5.5 0 0 1-11 0ZM6.5 5H3v2a4 4 0 0 0 3.8 4.2M17.5 5H21v2a4 4 0 0 1-3.8 4.2M12 15v3M8 21h8l-1-3H9Z" />,
  passport: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <circle cx="12" cy="10.5" r="3.5" />
      <path d="M9 17h6" />
    </>
  ),
  // A wall calendar: the sheet, its top band and two rings.
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  // A stopwatch: its crown, the stem, the dial and one hand.
  stopwatch: (
    <>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M9.5 3h5M12 3v3M12 13.5V9.5" />
    </>
  ),
  // A flame, with a smaller one inside it.
  flame: (
    <>
      <path d="M12 21a6.6 6.6 0 0 1-6.6-6.6c0-2.6 1.600-4.300 3-6C9.500 7 10.400 5.500 10.400 3c3.200 1.400 5.200 4.200 5.400 7.100.8-.6 1.300-1.400 1.500-2.400 1 1.500 1.300 3.200 1.300 4.700A6.600 6.600 0 0 1 12 21Z" />
      <path d="M12 21a2.800 2.800 0 0 1-2.800-2.800c0-1.500 1.300-2.400 2.800-4.200 1.500 1.800 2.800 2.700 2.800 4.200A2.800 2.800 0 0 1 12 21Z" />
    </>
  ),
  // Six arms, each with a pair of branches near its tip.
  snowflake: <path d="M12 12L12.0 3.0M12.0 6.4L9.7 3.8M12.0 6.4L14.3 3.8M12 12L4.2 7.5M7.2 9.2L3.7 9.9M7.2 9.2L6.0 5.9M12 12L4.2 16.5M7.2 14.8L6.0 18.1M7.2 14.8L3.7 14.1M12 12L12.0 21.0M12.0 17.6L14.3 20.2M12.0 17.6L9.7 20.2M12 12L19.8 16.5M16.8 14.8L20.3 14.1M16.8 14.8L18.0 18.1M12 12L19.8 7.5M16.8 9.2L18.0 5.9M16.8 9.2L20.3 9.9" />,
};

/** Decorative: the words beside an icon say what it means. It takes the text's colour and about its height. */
export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    {ICON_PATHS[name]}
  </svg>
);

/**
 * The tab bar's four drawings filled in, for the tab you are on (WM, 22 Dec 2026). The lines inside a filled shape are
 * cut out in the bar's own ground (.tab-cut in shell.css).
 */
export const SOLID_TAB_PATHS: Record<'games' | 'learn' | 'results' | 'passport', ReactNode> = {
  games: (
    <g className="tab-fill">
      <rect x="3.2" y="3.2" width="8" height="8" rx="1.6" />
      <rect x="12.8" y="3.2" width="8" height="8" rx="1.6" />
      <rect x="3.2" y="12.8" width="8" height="8" rx="1.6" />
      <rect x="12.8" y="12.8" width="8" height="8" rx="1.6" />
    </g>
  ),
  learn: (
    <>
      <circle className="tab-fill" cx="12" cy="12" r="9.6" />
      <path className="tab-cut" d="M3 12h18M12 3c2.6 2.6 2.6 15.4 0 18M12 3c-2.6 2.6-2.6 15.4 0 18" />
    </>
  ),
  results: (
    <>
      <path className="tab-fill tab-edge" d="M6.5 3h11v6.5a5.5 5.5 0 0 1-11 0Z" />
      <path d="M6.5 5H3v2a4 4 0 0 0 3.8 4.2M17.5 5H21v2a4 4 0 0 1-3.8 4.2M12 15v3" />
      <path className="tab-fill tab-edge" d="M8 21h8l-1-3H9Z" />
    </>
  ),
  passport: (
    <>
      <rect className="tab-fill" x="4.1" y="2.1" width="15.8" height="19.8" rx="2.6" />
      <circle className="tab-cut" cx="12" cy="10.5" r="3.4" />
      <path className="tab-cut" d="M9 17h6" />
    </>
  ),
};
