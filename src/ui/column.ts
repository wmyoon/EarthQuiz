// Phase 4 (WM, 6 Dec 2026): the app is designed for phones only. On a wider screen it shows the same
// phone column, centred, at most APP_MAX px wide, so layout decisions use the column's width, never the
// window's (CSS does the same with container queries on .app-frame).
export const APP_MAX = 480;

/** The width the app actually has: the window, capped at the phone column. */
export const appWidth = (): number => (typeof window === 'undefined' ? APP_MAX : Math.min(window.innerWidth, APP_MAX));
