# EarthQuiz offline

After one visit online, EarthQuiz opens and plays with no connection. This page says how that works, what was decided
and why. It began on 14 December 2026 as a plan for WM, which is why the file is called that; code comments still name
its three pull requests: PR 1 (the manifest and icons, #150), PR 2 (the service worker, #153) and PR 3 (what is said
offline, #155), numbered as in the project's first GitHub repository.

## What works offline

| Part | Offline | Why |
|---|---|---|
| The first visit | No | Nothing is stored until it has been online once |
| Every game, Learn, Passport, Results, Review, Settings, How to play and About | Yes | They run in the browser, from files the service worker has stored |
| The Daily | Yes | Its questions are worked out on the device from the UTC date (`src/engine/daily.ts`) |
| Saved progress | Yes | `localStorage`, under `geofusion-v3` (`src/store/progress.ts`) |
| Records of play (beta) | Kept, then sent | `src/beta/records.ts` keeps what couldn't be sent for the next try |
| A league member's Daily | Kept, then sent | The next time EarthQuiz is opened, shown again or back online, while its day can still be posted (`src/beta/send.ts`): today, or yesterday for the first hour after 00:00 UTC |
| Joining, leagues, changing a name, leaving the beta | No | They need the server, and say in place that EarthQuiz couldn't be reached |
| The public pages at their own addresses (`scripts/pages.ts`) | No | They are ordinary web pages, left to the network |

It works in a normal browser tab as well as from the Home Screen, with these limits:

- **Safari on iPhone and iPad** deletes a site's stored files, progress included, after seven days of Safari use without
  a visit. Apps on the Home Screen are exempt.
- **Chrome and desktop browsers** delete them only when the device is short of space, or when the player clears site
  data. EarthQuiz doesn't ask for persistent storage.
- **Private browsing** keeps nothing that lasts.
- **The Home Screen app and Safari don't share storage on iOS**, so someone who adds EarthQuiz to the Home Screen starts
  there with no progress. A progress file (Settings) carries it over.

## How it works

**The manifest** (`public/manifest.webmanifest`) lets Add to Home Screen open EarthQuiz as an app. It locks no
orientation: tablets play sideways too. Its icons are drawn from `docs/brand/earthquiz-logo-master.jpg` by
`docs/brand/render-icons.mjs`.

**The service worker** (`sw.js`) is made at build time by `vite-plugin-pwa`; its settings are `offlineCopy` in
`vite.config.ts`, and `src/app/serviceWorker.ts` registers it once the page has loaded.

- **What it stores:** every screen's code, the fonts and images, and both maps' simplified data: 114 files, about 2.8 MB
  compressed, at v0.8.1. Left out are the two full-resolution registries (16 MB, which production never loads), the
  outlines' single files (`outlines.json` has them all), the social preview image and `_routes.json`.
  `e2e/offline.spec.ts` checks the list.
- **What it answers:** `/` alone. `/api/*` is never cached, and the public pages, `robots.txt`, `sitemap.xml` and
  `llms.txt` open as themselves.
- **Where it runs:** the live site, staging, and a build served on this computer. Not in development, and not on pull
  request previews, where each push would otherwise show the previous version.
- **Never stale:** `public/_headers` has `sw.js` and the manifest checked with the server every time.

**The kill switch.** If a stored version ever goes bad, build with `VITE_SW=kill`: `scripts/sw/kill-switch.js` then goes
out as `/sw.js`, and each device deletes its stored files and unregisters on its next visit. An open page isn't
reloaded, and progress isn't touched.

**Updates** (`src/app/appUpdate.ts`; WM, 16 December 2026). A new version is stored in the background while the old one
keeps running, and an open tab looks for one when the player comes back to it, or opens Home or the Games page.

- **Asked for:** once it is stored, Home and the Games page show "A new version is ready", with Later and Update. The
  line under it is `public/whats-new.json`, shown only when it has changed (section 5 of
  [VERSIONING.md](VERSIONING.md)).
- **Ignored:** it takes over by itself when the player comes back after a minute or more, or refreshes, on the same
  screen. Later puts that off for an hour.
- **Never** during a round, over something being typed, or while another tab has a round under way.
- **Needed:** once the server has refused a copy as too old (`src/beta/outdated.ts`), Update fetches the new version
  first if it isn't stored yet.

Until the update an open tab keeps its own version's files, so a deploy can't break the next screen it opens. The update
is every tab's at once: another tab loads again at its next safe screen, never during a round.

**With no connection and no stored copy**, `src/ui/Recovery.tsx` says "You're offline" and doesn't reload, which would
swap the app for the browser's own error page.

## What checks it

| Check | What it covers |
|---|---|
| `e2e/offline.spec.ts` | Every screen, a round, the stored list, and the addresses left alone |
| `e2e/offline-wording.spec.ts` | What is said when there is no stored copy, and on the beta's screens |
| `e2e/update.spec.ts` | A new version: offered, put off, taken by itself, and never mid-round |
| `scripts/tests/manifest.test.ts`, `scripts/tests/headers.test.ts` | The manifest, and what is never cached |
| `npm run test:ios` | A round on real iOS Safari with the site unreachable |

A preview has no offline copy, so by hand it is tried on staging, or here with `npm run build && npm run preview`.

## What was decided

| Question | WM's answer (14 December 2026, unless dated) |
|---|---|
| Our own service worker, or `vite-plugin-pwa`? | `vite-plugin-pwa`: its list is read from the build, so it can't drift from the real files |
| When does an update take over? | At the next cold start; since 16 December also as above |
| Store China's data only once it is chosen? | No, both maps from the start |
| A hint to add EarthQuiz to the Home Screen? | Not until there are hundreds of players |
| A Daily played offline by a beta tester? | Left unsent at first. Since 22 December a league member's is kept and sent later, as above |
