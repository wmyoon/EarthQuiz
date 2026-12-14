// The service worker kill switch (docs/OFFLINE-PLAN.md). A build with VITE_SW=kill ships this file as
// /sw.js instead of the real worker. Every device that has the real one picks this up on its next visit
// (sw.js is never cached: public/_headers), and this deletes EarthQuiz's caches and unregisters itself.
// The open page is left as it is (never a reload mid-round): it just loads from the network from now on.
// Progress is in localStorage, which this doesn't touch.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) await caches.delete(key);
      await self.registration.unregister();
    })(),
  );
});
