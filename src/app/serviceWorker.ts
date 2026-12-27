// The service worker (docs/OFFLINE-PLAN.md, PR 2): it keeps a copy of the app and its data on the device, so
// EarthQuiz opens and plays with no connection. It is made at build time by vite-plugin-pwa (vite.config.ts).
//
// VITE_SW is fixed at build time: 'on' for the live site and staging; 'off' for development, PR previews
// (each push would otherwise show the previous version until the app is closed) and when asked for; 'kill'
// for the kill switch (scripts/sw/kill-switch.js), which also unregisters from the page.
//
// Updates: a new deploy downloads in the background, then waits. It takes over once every EarthQuiz tab or Home
// Screen app has been closed, when the player presses Update (UpdateNotice), or by itself as they come back or refresh
// (src/app/appUpdate.ts, WM, 16 Dec 2026), never mid-round. Until then the open app keeps its own version's files, so a deploy can't break the next
// screen it opens (B1).
import { watchForUpdates } from './appUpdate';

const MODE = import.meta.env.VITE_SW;

export const registerServiceWorker = (): void => {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  if (MODE === 'kill') {
    void navigator.serviceWorker
      .getRegistrations()
      .then((all) => Promise.all(all.map((registration) => registration.unregister())))
      .catch(() => undefined);
    return;
  }
  if (MODE !== 'on') return;
  // After the page has loaded, so storing the copy never competes with the first screen.
  const register = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(watchForUpdates)
      .catch(() => {
        // No worker (private browsing, storage off): the app still works online, as before.
      });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
};
