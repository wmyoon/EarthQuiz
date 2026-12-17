# EarthQuiz offline: what it would take

14 Dec 2026. Based on `fix/mnt-4-screenshots` at `17ac607`. WM chose the recommended answers to the
decisions below (14 Dec 2026), and no Add to Home Screen hint for now (3). PR 1 (manifest and icons) is merged (#150),
and so is PR 2 (service worker, with its offline e2e tests from item 5: #153). PR 3 (offline wording, #155) is merged too,
without the optional Offline chip. The iOS Simulator run now has an offline check.

## Summary

Most of the work is already done. Every game, Learn, Passport, Results, Review and the Daily puzzle run in the
browser. The Daily is picked from the UTC date on the device, and progress lives in `localStorage`. What's
missing is a way to **load** the app with no connection. That means a **service worker** that keeps a copy of
the app's files, plus a **web app manifest** so it can be added to the Home Screen and opened like an app.

About 2.3 MB (gzipped) would be stored on the device. The estimate is **1.5–2 days over 3–4 PRs**. Only the
beta's online features (Post my score, boards, leagues, joining) can't work offline, and they would say so.

## Where it stands today

| Part | Offline today | Why |
|---|---|---|
| First visit | ✗ | Nothing is stored yet (no service worker). |
| Coming back later | ✗ | `index.html` has no cache rule, so the browser always asks the server for it. Hashed files are cached for a year, but nothing loads them without `index.html`. |
| A tab left open, then offline | Partly | The current screen keeps working. The next lazily loaded screen (Learn, Passport, the 3D globe…) or the first load of a scope's data fails. **Worse:** `reloadOnce()` (`src/ui/Recovery.tsx:27`) treats the failed file as a deploy and reloads the page. Offline, that swaps the app for the browser's "You're not connected" page. |
| Game logic, scoring, Daily seed, Review (FSRS) | ✓ | All in the browser (`src/engine/*`, `utcDay()` in `src/engine/daily.ts`). |
| Progress | ✓ | `localStorage` (`geofusion-v3`). |
| Beta: records of play | ✓ (queued) | `src/beta/records.ts` keeps unsent events for the next try. |
| Beta: Daily start, Post my score, boards, leagues, join, rename, leave | ✗ | They need `/api/*`. Errors already come back as `ApiError('offline')` with a plain message. A Daily started offline already posts as untimed (`PostScore.tsx:109`). |
| Reporting plan (email, downloads, AI) | ✗ | Server features, online only by nature. |

## What a device would store

Measured from the current `dist/`:

| Files | Gzipped | Notes |
|---|---|---|
| `index.html`, all 67 files in `assets/` (every lazy screen, three.js, the globe chunk, land worker, fonts, tile images) | ~1.1 MB | All hashed, never change under the same name. |
| `data/*.min.json` registries, `*-globe.json`, `*-graph.json`, `*-facts.json` for both scopes | ~1.1 MB | |
| Icons | ~0.1 MB | |
| **Total** | **~2.3 MB** | |

**Left out:** the full-resolution `country-registry.json` (12 MB) and `prc-province-registry.json` (4 MB),
which production never loads, and `og-image.png`. A unit test should fail the build if either full registry
ends up in the precache list, or if the total goes over a set budget (3 MB gz, say).

## The plan

### 1. Web app manifest and icons (S)

- `public/manifest.webmanifest`: name and short name EarthQuiz, `start_url: "/"`, `display: "standalone"`,
  theme and background `#fff1e5` (a manifest has one theme colour; the light and dark `theme-color` meta tags
  in `index.html` still apply on top). **No orientation lock:** tablets play sideways too, and a phone held
  sideways already gets the "turn your phone upright" screen. (Done in PR 1.)
- Icons: the existing 192 px `favicon.png`, plus a new 512 px one and a 512 px maskable one, rendered from
  `docs/brand/earthquiz-logo-master.jpg` with `docs/brand/render-icons.mjs`.
- `<link rel="manifest">` in `index.html`.
- This is also **B5 (a)** in `docs/IMPROVEMENTS-PLAN.md`. Home Screen web apps on iOS are exempt from
  Safari's 7-day storage deletion, so it protects progress even without offline support.

### 2. Service worker (M)

**Recommendation: `vite-plugin-pwa` (Workbox) in `generateSW` mode.** It reads Vite's build output, so the
precache list can't drift from the real files, and it handles cache versioning and old-cache cleanup. Everything
runs on our own origin, so "no third-party requests" stays true. The alternative is our own ~150-line worker
listed by a Vite plugin, like the two already in `vite.config.ts`. That means no new dependency, but we'd own
the edge cases Workbox already handles.

Rules:

- **Precache** everything in the table above, at install.
- **Navigation:** any page request gets the cached `index.html`. The hash router (`src/app/router.ts`) means
  `/` is the only real page.
- **`/api/*`: network only, never cached.** Answers carry personal data and are already sent `no-store`.
- **`/data/*`:** precached with a content hash, so a deploy that changes a registry replaces it. The beta's
  `dataVersion` hash (`src/lib/registry.ts`) is worked out from the same bytes, so it still matches.
- **Not in development** (`npm run dev`), so the cache never gets in the way of HMR.
- `public/_headers`: `/sw.js` and `/manifest.webmanifest` get `Cache-Control: no-cache`, so a new deploy is
  always noticed. Extend `scripts/tests/headers.test.ts`.
- **Kill switch:** keep a ready-made "unregister and clear caches" worker in the repo. If a cached
  version ever goes bad, deploying it gets every device back to plain online loading on its next visit.
  **How (PR 2):** build with `VITE_SW=kill` (`scripts/sw/kill-switch.js` becomes `/sw.js`). It deletes
  the caches and unregisters on each device's next visit, without reloading an open page. Progress isn't touched.

### 3. Updates (S)

We deploy several times a day, so this matters. A new version downloads in the background while the old one
keeps running. **Recommended:** it takes over at the next cold start (the app closed and reopened), and never
mid-round. A **"New version — Reload"** button on Home is the alternative (**WM**).

**WM, 16 Dec 2026: both.** An open tab now looks for a new version when the player comes back to it or opens Play.
Once it's stored, Play shows "A new version is ready" with **Later** and **Update** (`src/app/appUpdate.ts`). Ignored,
it takes over by itself when the player comes back after a minute or more, or refreshes: on the same screen, never
during a round or while something is being typed, and not for an hour after Later. Both wait while another tab has a
round under way. The notice's second line is `public/whats-new.json`: change it in a release players would notice;
left as it is, nothing extra is shown.

A side effect: once the worker is live, **B1 goes away** ("Failed to fetch dynamically imported module" after a
deploy), because the old version's files stay in the cache until the tab is closed.

### 4. Offline behaviour in the app (S–M)

- `reloadOnce()` / `vite:preloadError` (`src/main.tsx:17`): with no connection (`navigator.onLine === false`),
  don't reload. Show the Recovery message with "You're offline" wording.
- Beta screens (Boards, leagues, join, rename, Leave the beta): the existing offline error message is right.
  Check that each one shows it in place, not as a blank screen. Leave the beta must say nothing was deleted.
  `LeaveBeta.tsx:34` already does this.
- Join overlay: a new visitor's first visit is always online, so it can't come up offline. A tester who's
  already joined and opens the app offline goes straight to Home.
- Optional: a small "Offline" chip in the top bar while `navigator.onLine` is false, so the greyed-out
  beta features make sense.

### 5. Tests (M)

- Playwright (`e2e/offline.spec.ts`), on Chromium and WebKit: visit once, wait for the worker, call
  `context.setOffline(true)`, reload. Then open every mode in both scopes, finish a Classic round and the Daily,
  and check that progress was saved. Also: offline Boards shows the message, and an offline reload doesn't
  show the browser's error page.
- Update test: build A, visit, build B, check that the version switches at the next load, not mid-round.
- iOS Safari (`npm run test:ios`): the same offline reload on a real Safari, because WebKit's service-worker
  storage limits and its eviction differ from Chromium's.
- Unit: precache list budget and exclusions; `_headers` for `sw.js`.

## Things to know before deciding

- **Offline works in a normal browser tab too.** The Home Screen isn't needed. Once a visit online has
  finished storing the files, typing earthquiz.org, or opening a bookmark or a tab, loads the stored copy with
  no connection. This holds in Safari, Chrome and Firefox, on phones and computers. The limits:
  - **iPhone/iPad Safari** deletes the stored copy (and progress) after 7 days of Safari use without a visit
    to EarthQuiz. Then the next visit has to be online. Home Screen apps are exempt, and that's the main
    reason to add one.
  - **Chrome/Android and desktop browsers** delete it only when the device runs short of space, or when the
    player clears site data.
  - **Private browsing** stores nothing that lasts, so there's no offline copy.
  - **The first visit** has to stay online until the ~2.3 MB has downloaded (a few seconds on wifi).

- **iOS keeps Home Screen apps separate from Safari.** A player who adds EarthQuiz to the Home Screen starts
  with **empty progress** there. Export/Import progress (moving to Results under B5 (c)) is the only bridge.
  A one-line note in the "Add to Home Screen" hint would avoid a nasty surprise.
- **Staging and PR previews sit behind Cloudflare Access.** A cached copy would open even after the Access
  sign-in has run out. API calls already handle that (`SIGNED_OUT_MESSAGE`), so it's harmless. Still, I'd turn
  the worker on for staging (to test it) and off for `pr-<n>` previews, where it's easier to see an unchanged
  page.
- **The beta's Daily, played offline:** it already scores locally and posts as untimed. It can be posted
  later only within `postableDay` (today, or yesterday for an hour after midnight UTC). Holding the post and
  sending it on reconnect is possible, but it changes the server's fairness rules, so it's **WM's** call. I'd
  leave it as is.
- **Storage:** 2.3 MB is well under every browser's quota. `navigator.storage.persist()` (B5 (b)) makes
  eviction less likely on Chromium; it does nothing on iOS.

## Suggested PRs

1. Manifest + icons (B5 (a)). Useful by itself, no risk.
2. Service worker + `_headers` + kill switch + update rule, on staging first.
3. Offline wording: Recovery, beta screens, optional Offline chip.
4. Offline e2e + iOS Safari checks (could ride with 2).

## Decisions for WM

1. Updates: take over at next cold start (recommended), or a "New version — Reload" button?
2. `vite-plugin-pwa` (recommended) or our own small service worker?
3. Show an "Add to Home Screen" hint (with the separate-progress note), or leave it to people who know?
   **WM, 14 Dec 2026: no hint until there are hundreds of players.**
4. Store both scopes up front (recommended, +0.4 MB for China), or China only after it's first chosen?
5. Beta Daily played offline: keep as is (recommended), or queue the post for reconnect?
