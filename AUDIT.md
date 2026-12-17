# EarthQuiz audit, 14 December 2026

Branch `feature/summary-polish` at `cda8837`. Read-only: no code was changed. Finding IDs here (SEC-, COR-, …)
are new; they are not the A-/C-/M-/P-/S- IDs of the 13 December audit that the code comments cite.

## Executive summary

- **Overall risk: MEDIUM.** Low for confidentiality (no secrets in code or history, no injection found, IP
  addresses never stored); medium for data loss on the device and for the API going down unnoticed.
- The two findings most likely to hurt a player are in the saved-progress store: an unreadable or newer-version
  record is silently replaced by an empty one (COR-1), and an import silently discards the beta key (COR-2).
  Both were reproduced.
- The API's Daily answer keys run out 60 days after the last production deploy, and the only alarm is a
  scheduled workflow that GitHub switches off after 60 days without repository activity (OPS-1).
- One joined tester can write about 4,800 rows an hour through `/api/events`, enough to use up a free D1
  database's daily writes for everyone (SEC-1). Nothing calls the deployed API after a deploy (TST-1).
- Everything that exists passes: typecheck, 177 unit tests, 308 browser tests, and lint once a local worktree
  folder is excluded. `npm audit` reports 6 high and 1 low advisory, all in development tools; none ships.

## Architecture (as mapped)

A static single-page app (React 19, TypeScript, Vite 7) with hash routes: `index.html` → `src/main.tsx` →
`src/Root.tsx`, one lazy screen per route. Game rules are pure functions in `src/engine/`; place data is
generated JSON in `public/data/` (built by `scripts/build-*.mjs`), loaded by `src/lib/registry.ts`. All
progress lives in one `localStorage` record, `geofusion-v3` (`src/store/progress.ts`); there are no accounts.

The beta adds an API: one Cloudflare Pages Function (`functions/api/[[path]].ts` → `server/routes.ts` →
`server/api/*`) over a D1 database (`migrations/`), authenticated by a random device key whose SHA-256 is
stored. The server re-scores each Daily with the app's own engine code and answer keys built at deploy time.
`src/api/contract.ts` is shared by client and server. A separate Worker (`reports/`) serves private read-only
reports from the same database behind Cloudflare Access.

GitHub Actions: `ci.yml` (lint, typecheck, unit, build, Chromium e2e, PR previews), `deploy-staging.yml`,
`deploy.yml` (production, on `master`), `deploy-reports.yml`, `beta-retention.yml` (daily clean-up).

## What was run

Run by a subagent on this machine (Node 22.23.1); only counts and failures kept.

| Check | Result |
|---|---|
| `npm run typecheck` (three projects) | Pass, 0 errors |
| `npm run lint` | **Fails here: 324 errors**, all one parser error caused by the untracked worktree under `.claude/worktrees/` (MNT-5). With that folder ignored: 0 errors, 0 warnings in 220 files. CI has no such folder. |
| `npm test` | Pass, 177 of 177, 107 s |
| `npm audit` | 7 packages: 6 high, 1 low, 0 critical. `--omit=dev`: 0. See SEC-7. |
| `npm outdated` | 13 behind; a major behind: `vite` (7 → 8), `typescript` (5.9 → 7), `@types/node` (25 → 26). Nothing deprecated. |
| Playwright, CI's four projects | Pass: 308 passed, 0 failed, 0 flaky, 61 skipped, 6 min, no retries. Run from a scratch copy of the folder, because the suite overwrites tracked screenshots (MNT-4). |

Not run: the `phone-webkit` project (CI doesn't run it either, TST-2), the staging smoke tests, and the iOS
Safari tests.

## Findings

Severity is for the code as it stands today; "latent" means it needs a later change to become reachable.
Effort: S under half a day, M a day or two, L more.

| ID | Severity | Area | File:line | Issue | Why it matters | Suggested fix | Effort |
|---|---|---|---|---|---|---|---|
| COR-1 | medium | Correctness / data | `src/store/progress.ts:478-482`, `:622-652` | When `geofusion-v3` exists but can't be read (bad JSON) or has a `version` other than 3, `loadStore` builds an empty store from the old v1/v2 keys and **writes it over the record**. Reproduced: a version-4 record with XP and a beta key came back as an empty version-3 record. | Progress exists only on the device, so this is total, silent loss, including the beta key (the account can then never be left or renamed). It triggers the first time `STORE_VERSION` is raised and a tab or cached bundle still runs the old code, which the app already expects to happen (`src/main.tsx:15-19`). | If the raw record exists and doesn't parse as version 3: don't write. Copy the raw text to a side key (`geofusion-v3-unreadable`), call `stopSaving()` when `version > STORE_VERSION`, and show the Reload message. Add a unit test for both cases. | S |
| COR-2 | medium | Correctness / data | `src/ui/ProgressFile.tsx:28-43`, `src/store/progress.ts:1005-1013` | Import replaces the whole store at once, including `beta`. A joined tester who imports a file with no key, or another key, loses their device key with no warning (reproduced). Reset asks first (`ProgressFile.tsx:60-84`); Import doesn't. | The server account is orphaned: its name and scores stay on league boards for up to 12 months and its owner can no longer leave the beta, which the data policy promises deletes everything at once. The tester is then asked to join again and becomes a second player. | Keep the device's own `beta` when the file has none; when both have different keys, ask which to keep before writing. Add a confirm step like Reset's. | S |
| OPS-1 | medium | Ops | `scripts/build-answer-keys.ts:16`, `server/answerKeys.ts:148-149`, `.github/workflows/beta-retention.yml:10-11`, `:58-70` | Answer keys cover 60 days from the last production deploy; after that every Daily post fails with `server_error`. The only warning is a step in the scheduled clean-up workflow. The repository is public, and GitHub disables scheduled workflows in public repositories after 60 days without activity: the same condition. | The feature and its alarm stop together, and so does the 12-month retention clean-up that the data policy relies on. | Make the scheduled job re-run the production deploy when fewer than 14 days are left (`gh workflow run`), or build keys for a year; and add a check from outside GitHub (any uptime monitor) on `/api/health` `dailyKeys.to`. | S |
| SEC-1 | medium | Security (abuse) | `server/rateLimit.ts:29-33`, `server/api/events.ts:13`, `:131-141` | `/api/events` is limited by requests (240 an hour per key), not events: 20 events a request is 4,800 rows an hour per key, about 115,000 a day, and error events have no de-duplication. Joining is open (20 an hour per address). Every limit check also writes a counter row even for a refused request (`rateLimit.ts:78-84`). | On D1's free plan (the code targets Workers Free: `server/answerKeys.ts:5`, `server/rateLimit.ts:1`) one misbehaving tester or a client bug in a loop can use up the day's row writes, after which joins and posts fail for everyone until midnight UTC. Plan limits were not verified. | Count events, not requests: a per-key daily cap in line with real play (a round sends a start, a progress every 10 s at most, and an end). Refuse without writing once a counter is over its limit. | S |
| TST-1 | medium | Tests / ops | `e2e/smoke.spec.ts:1-47`, `.github/workflows/deploy.yml:77-81`, `server/routes.ts:29`, `e2e/beta.spec.ts:104` | Nothing automated calls the deployed API. The staging smoke test has three UI checks and none touches `/api`; production has no check after deploy; the browser tests answer `/api/*` with a mock; the API unit tests run on a `node:sqlite` stand-in. `/api/health` answers `ok` without touching the database. | A missing D1 binding, a migration that didn't apply or a Function that fails to bundle shows up only as 503s to testers. | Make `/api/health` read one row; add a smoke test on staging that joins, starts, and leaves; `curl` health at the end of `deploy.yml`. | S |
| TST-2 | medium | Tests | `playwright.config.ts:77`, `.github/workflows/ci.yml:107` | The `phone-webkit` (iPhone Safari) project is defined but CI runs only `desktop`, `phone`, `no-webgl` and `stage-build`, all Chromium. | The app is made for upright phones, and Safari-specific fixes are in the code (`vite.config.ts` modulePreload note). A Safari regression reaches staging untested unless someone runs the suite by hand. | Add `--project=phone-webkit` to CI (cache the WebKit download as Chromium's is), at least on pull requests that touch `src/`. | S |
| OPS-2 | medium | Ops | `server/routes.ts:90`, `reports/src/app.ts:69`, `src/beta/records.ts:219-220` | Server errors are only `console.error`: nothing stores or reports them, and nothing in the repository turns on log retention. Client errors are recorded only for joined testers, so with the beta off, or before joining, there is no error reporting at all. | A 500 on post or join is invisible unless someone is watching the live log at that moment. | Write server failures to a small `server_errors` table (route, message, day, count) shown on the reports' Errors page; or enable Workers Logs for the project. Unverified: whether log retention is on in the Cloudflare dashboard. | S–M |
| MNT-1 | medium | Maintainability | `src/App.tsx:85-1027`, `scripts/run-tests.ts` (2,329 lines), `e2e/app.spec.ts` (2,114 lines), `src/styles.css` (2,495 lines) | One 940-line component runs Classic, Daily, Pinpoint and Review, including the multi-tab rules (over a dozen refs, one of them a hand-kept `adoptRef`). Its logic is reachable only through browser tests. All unit tests are one file with a home-made runner. | The Daily's "one attempt, first answer stands" rules are the hardest code in the app and the costliest place to change; a failure in the single test file is slow to place. | Move the multi-tab adoption and end-of-round scoring into pure functions beside `src/app/roundReducer` and unit-test them; split `run-tests.ts` by engine module (it already imports eight suites from `scripts/tests/`). | L |
| SEC-2 | low now, medium once public boards open | Security (integrity) | `server/api/daily.ts:116-121`, `public/data/*.min.json`, `src/api/contract.ts:28` | The Daily's questions and every answer can be worked out from the public registry files, and per-question times are the client's own. The server's only timing check is that at least 10 s passed since the start token. | A script can post a full score every day. Harmless among friends in a league; it decides the public boards and weekly points once `PUBLIC_BOARDS_FROM` is set. README "The public boards" doesn't list it. | Accept and say so, or add cheap checks before opening the boards: device seconds must roughly match server elapsed time; flag full scores posted in under a set time in the reports. | M |
| PERF-1 | low now, medium as the beta grows | Performance | `reports/src/data.ts:40-43`, `:80-88`, `:205-228`, `:293-295`, `reports/src/assets.ts:102` | Every reports page reads the whole `players` table and 28 to 90 days of `events` into the Worker and joins them in JavaScript; `accounts()` filters all events once per player (players × events). Overview is polled every 30 s. | Fine at tens of testers; at a few thousand players the page will exceed a Worker's CPU time and D1's row-read allowance. | Aggregate in SQL (`GROUP BY player_id`), page the accounts list, find previous/next account with two indexed queries. | M |
| SEC-3 | low | Security | `public/_headers:1-10`, `src/store/progress.ts:566` | The app is served with no Content-Security-Policy, `frame-ancestors`, `Referrer-Policy` or `nosniff`; the reports Worker has all of them (`reports/src/app.ts:12-18`). The device key, a bearer credential, sits in `localStorage`. | No HTML-injection sink exists in `src/` today (searched), so this is a second line of defence: one future `innerHTML`, or a compromised dependency, could read the key, and the page can be framed by another site. | Add a `/*` rule to `_headers`: `default-src 'self'`, `worker-src 'self' blob:`, `img-src 'self' data: blob:`, `style-src 'self' 'unsafe-inline'`, `frame-ancestors 'none'`, plus the two other headers; extend `scripts/tests/headers.test.ts`. Needs a pass over the 3D globe. | M |
| SEC-4 | low | Security (supply chain) | `.github/workflows/deploy.yml:75,81`, `deploy-staging.yml:76,82`, `ci.yml:187`, `beta-retention.yml:51,54` | `npx wrangler` with no version: wrangler isn't in `package.json` or the lockfile, so each run downloads whatever is latest and runs it with `CLOUDFLARE_API_TOKEN`. Only the reports deploy pins a major (`deploy-reports.yml:49`). | A bad or breaking wrangler release goes straight into a production deploy or a migration; deploys aren't repeatable. | Add `wrangler` to `devDependencies` so `npm ci` installs the locked version. | S |
| SEC-5 | low (latent) | Security (abuse) | `server/api/boards.ts:21-24`, `server/boards.ts:28-32` | A public board asked for without a key isn't rate-limited at all (only keyed requests are counted), and each request ranks the whole day's scores. Not reachable today: `PUBLIC_BOARDS_FROM` is `null`, so the route answers 404 first. | Once the boards open, an anonymous loop reads every score row per request; the 30 s `Cache-Control` only helps well-behaved browsers. | Count unkeyed requests by address too, or store the answer with the Cache API for 30 s. Add it to README "The public boards". | S |
| SEC-6 | low | Security / ops | `server/rateLimit.ts:53-58` | If the Pages secret `IP_HASH_SECRET` isn't set, address limits silently fall back to a random key per isolate, so they reset whenever an isolate is recycled. Nothing logs or reports which mode is running. | The join and invite limits can be much looser than written with no sign of it. | Report `ipSecret: true/false` from `/api/health` and check it in the clean-up workflow. | S |
| SEC-7 | low | Security (dependencies) | `package.json:48` (`vite ^7.3.1`), `package-lock.json` | `npm audit`: 6 high and 1 low, all development-only (`vite` 7.3.1 with 10 advisories, mostly dev-server file reads; `rollup` 4.57.1 path-traversal file write; `postcss`, `nanoid`, `source-map-js`, `picomatch`; `esbuild` low). None is in the shipped bundle (`--omit=dev` is clean). | They matter on the machine that runs `npm run dev` and in CI builds. Two local launch entries start the dev server with `--host` (`.claude/launch.json`, untracked), which is the setting the Vite file-read advisories need. | `npm audit fix`: every one has a fix inside the current ranges (`vite` 7.3.8). Drop `--host` unless testing from a phone. | S |
| COR-3 | low | Correctness | `server/api/daily.ts:116`, `:121`, `src/app/PostScore.tsx:2` | The timed window runs from question 1 to the Post request, and posting is never automatic. Time spent reading the summary, and on the first post choosing a name, counts towards the 300 s; over it, the post is "untimed (it took too long)" and left out of weekly points. | A tester who answers in two minutes and posts four minutes later is told they took too long. May be intended ("the server's own clock from question 1 to the post"); if so the message is wrong for this case. | Either stop the server clock when the last answer is given (a second token), or say in the summary how long is left to post. | M |
| COR-4 | low | Correctness | `server/api/events.ts:15-20`, `src/beta/records.ts:100-104` | An event whose device time is more than a day ahead is refused as `bad_request`; the client then drops the whole batch (up to 20 events), good ones included. | A tester whose clock is wrong sends nothing, for ever, with no trace. The reports already use `MIN(at, received_at)`. | Clamp `at` to the server's time instead of refusing it. | S |
| COR-5 | low | Correctness | `src/beta/daily.ts:79`, `src/store/progress.ts:95-112`, `server/answerKeys.ts:152`, `public/_headers:7-8` | The data version sent with a post is that of the registry loaded now, not the one the Daily was played with (the record doesn't keep it), and the server checks only that each answer's question type matches. After a data deploy between playing and posting, answers can be scored against different places. Also, "reload and try again" (`stale_data`) can return the same cached file for up to an hour. | Rare (needs a registry change that alters the day's places, mid-day), but the result is a wrong score with no error. | Store `dataVersion` and the unit ids with the Daily when it is played; send both; refuse on mismatch. | S |
| PERF-2 | low | Performance / correctness | `src/app/scoreRound.ts:67-121`, `src/store/progress.ts:747-770`, `:568` | Finishing a round is four to six separate read-change-write cycles of the whole store (stats, XP, cards, best, the Daily's record, its saved attempt), and each write clears the parse cache, so the record is parsed, sanitised and stringified each time. The steps are not all-or-nothing. | Small today, but it grows with history, cards and Dailies, on the main thread as the summary appears. A tab closed between two of the writes leaves a Daily whose stats are saved but whose record isn't, so resuming it counts the stats twice. | Load once, apply every change, write once, in `scoreRound` and `recordScoredRound`. | M |
| DAT-1 | low | Data | `migrations/0003_visits.sql:4-12`, `README.md:245-248`, `.github/workflows/deploy.yml:70-75` | No export or backup step exists in the repository; recovery relies on Cloudflare's own point-in-time restore (not verified; `docs/REPORTING-PLAN.md:193` says 7 days). Migrations are forward-only, one already drops and recreates a table, and name review is hand-typed `UPDATE`s on production. | A wrong statement on production is only recoverable inside Cloudflare's window, and nobody has rehearsed it. | Write down the restore command in README and try it once on staging; put the two review `UPDATE`s in a script that takes an id. | S |
| MNT-2 | low | Maintainability (docs) | `structure.md:1`, `:11`, `:72`, `migrations/0001_init.sql:4` | `structure.md` is still titled Geofusion and omits `src/beta/` (11 files), `reports/`, 20 of the 21 files in `src/app/`, `src/store/savedRuns.ts` and 9 of the 11 e2e specs. Migration comments point to `server/routes.ts leave`, which moved to `server/api/membership.ts:73`. | The map a newcomer (or an assistant) reads first no longer matches the code. | Regenerate the tree; fix the two comments in a later migration's header or the README. | S |
| MNT-3 | low | Maintainability | `src/beta/daily.ts:11`, `src/engine/passport.ts:37`, `src/engine/daily.ts:14`, `server/rateLimit.ts:51`, `server/api/context.ts:43`, `scripts/answer-keys.ts:28` | Day and hex helpers are still written out several times after the 13 December consolidation into `src/lib/days.ts`. | Small, but the Daily's day boundary is exactly where two copies must never differ. | Import from `src/lib/days.ts`; export one `hex`. | S |
| MNT-4 | low | Maintainability / tests | `e2e/app.spec.ts:4-7` (30 `screenshot(` calls), `e2e/beta.spec.ts:35`, `docs/screenshots/` (396 files, 58 MB) | An ordinary `npm run test:e2e` writes PNGs into tracked folders: these calls aren't behind the `SHOTS` switch that `shots.spec.ts` and `consistency.spec.ts` use. One run rewrites about 100 tracked files; 131 are modified and uncommitted on this branch now, 96 commits touch the folder, and the repository pack is 55 MB. There are also 253 branches (126 on the remote). | Running the tests dirties the working tree, real changes hide among image churn, and clones and CI checkouts get slower. | Put every screenshot behind `SHOTS`, or write them to `test-results/`; keep PR screenshots as workflow artifacts; prune merged branches. | S |
| MNT-5 | low (this machine only) | Maintainability | `eslint.config.js:9-22`, `tsconfig.json:22`, `src/engine/results 2.ts` | Two local-only traps. `npm run lint` fails with 324 parser errors whenever a worktree exists under `.claude/worktrees/` (as now): the config neither ignores `.claude/**` nor sets `tsconfigRootDir`. And 20 iCloud conflict copies sit in the folder; ESLint skips them but `tsconfig.json` includes all of `src`, so the local typecheck compiles a stale `results 2.ts`. | Local checks disagree with CI, so a red lint here gets ignored, which is how a real one gets missed. | Add `.claude/**` to ESLint's ignores and `"exclude": ["src/**/* [2-9].*"]` to `tsconfig.json`; delete the copies. | S |
| TST-3 | low | Tests | `e2e/app.spec.ts` (40), `e2e/consistency.spec.ts` (17), `e2e/beta.spec.ts` (14), `playwright.config.ts:23` | 82 fixed waits (`waitForTimeout`) across the browser tests, with one silent retry on CI. | Timing-dependent tests pass or fail with machine load; the retry turns a real intermittent bug into a "flaky" note. This run had none flaky in 308 with retries off, so it isn't biting now. | Replace waits with assertions on the state being waited for, starting with the ones before clicks. | M |
| TST-4 | low | Tests | `e2e/app.spec.ts:1680-1685`, `e2e/tablet.spec.ts:16-17` | Two tests never run in CI. The Learn crosshair test skips itself when the crosshair button isn't visible the instant after `goto`, with no wait; in this run it skipped on the phone project although the globe works there. The iPad column test is WebKit-only, and CI has no WebKit project. | Both report as skipped, not failed, so the gap is invisible; the layout they guard (WM, 9 Dec 2026) is unprotected. | Wait for the globe or its fallback before deciding to skip; see TST-2 for WebKit. | S |
| TST-5 | low | Tests | `tsconfig.tests.json:9`, `tsconfig.server.json:21-31`, `e2e/*.ts`, `playwright.config.ts`, `vite.config.ts`, `scripts/ios-safari/*.ts` | 18 tracked TypeScript files are in none of the three projects `npm run typecheck` checks: all of `e2e/`, both config files and the iOS Safari runner. ESLint does parse `e2e/`. | A wrong type in a browser test or in the build config is caught only when it runs. The 13 December audit fixed this for the unit tests only (C-05). | Add them to `tsconfig.tests.json` (or a fourth project). | S |
| OPS-3 | low | Ops | `.github/workflows/deploy.yml:16-81` | The production deploy job has no `timeout-minutes` (the others do), and its concurrency group never cancels. | A hung step holds every later production deploy for up to six hours. | `timeout-minutes: 20`. | S |

### Checked and found sound

- **Secrets:** none in tracked files or in any commit on any branch (pattern search over full history);
  `wrangler.toml` and the answer keys were never committed; database ids come from repository variables.
- **Injection:** every SQL statement in `server/` and `reports/` binds its values; composed SQL uses constants
  only. The app has no `innerHTML`-style sink; the reports escape by default (`reports/src/html.ts`) and its few
  raw uses are constants.
- **Authn/authz:** each route resolves the player from the key hash; league routes check membership
  (`server/api/leagues.ts:155`); the reports site verifies the Access token's signature, issuer, audience,
  expiry and email itself (`reports/src/access.ts:36-61`) and refuses when unset.
- **CORS/CSRF:** the API sends no CORS headers and uses an `Authorization` header, not cookies.
- **Input validation:** bodies are capped at 4 KB, every field is checked and unknown fields refused.
- **PII:** addresses are only ever an HMAC in a one-day counter; leaving deletes from every table in one
  transaction and a test checks no table is missed (`scripts/tests/api.test.ts:790`).
- **Releases:** `master` has a ruleset requiring a pull request and the `checks` status; PR previews use
  `pull_request`, so forks get no secrets.
- **Queries:** no N+1 in the API; indexes match the queries read.

## Top 5 fixes, in order

1. **COR-1**: never write over a `geofusion-v3` record that can't be read. A few lines, and it removes the only
   way the app can erase a player's whole history by itself.
2. **COR-2**: keep the device key through an import, and ask before replacing.
3. **OPS-1**: stop the answer keys and their alarm from expiring together (auto-redeploy or longer keys, plus
   one outside check).
4. **SEC-1**: cap events per key per day and stop writing counters for refused requests.
5. **TST-1**: a health check that reads the database, called after each deploy, and one real API round trip in
   the staging smoke test.

## What wasn't checked, and why

- **Cloudflare's own settings** (Access policies, the API token's scope, Pages secrets, whether
  `IP_HASH_SECRET` is set, log retention, D1 plan limits and restore window): not visible from the repository.
  Findings that depend on them say so.
- **The live and staging sites**: no requests were made to them.
- **The real D1 and Workers runtime**: the API was read and its tests run on the `node:sqlite` stand-in only;
  CPU-time claims in comments were not measured.
- **Game rules and geography**: scoring curves, the question picker, spaced repetition and the place data
  (borders, capitals, figures) were not reviewed for correctness beyond what the unit tests assert.
- **Most screen code**: `src/screens/*`, `src/surfaces/*`, `src/components/*` and the CSS were searched for
  specific risks (HTML sinks, storage, navigation) but not read line by line. `src/App.tsx` was read in part.
- **Accessibility and visual layout**: only whatever the existing axe and layout tests cover.
- **Data build scripts** (`scripts/build-*.mjs`, `derive-macau-outline.py`): they run on a developer machine,
  not in production; not reviewed.
- **iOS Safari tests** (`npm run test:ios`): need Xcode and a simulator; not run.
- **WebKit, smoke and unpublished previews**: the `phone-webkit` and `smoke` Playwright projects were not run
  (the first to match CI, the second needs the staging site and its Access token).
- **Dependency licences and the three.js stubs** (`src/surfaces/stubs/`): not reviewed.

## Fixes, 14 December 2026

Branch `fix/audit-2026-12-14`, cut from `origin/staging` (`51162bf`), not `master`: switching to the local
`master` would have collided with 47 of the uncommitted screenshots on `feature/summary-polish`, and both
`master`s are 21–49 commits behind the audited code (WM chose staging). `origin/staging` is 2 commits behind
`cda8837`; every cited line was re-read there before changing it. Nothing was pushed, deployed or run against
staging or production while fixing, and no D1 migration was needed. Pushed and merged into `staging` through
draft PR #142, in the old repository (`docs/VERSIONING.md`, section 9), once its checks passed (WM, 14 Dec 2026).
One commit per finding, tests in the same commit; each
new unit test was seen failing before its fix (COR-2's and TST-1's e2e/smoke parts excepted, see below).

| ID | Commit | What changed | Covered by | Left open / unverified |
|---|---|---|---|---|
| COR-1 | `53f1b74` | `loadStore` never writes over a `geofusion-v3` record it can't use. A record with `version > STORE_VERSION`: `stopSaving()`, and the save note becomes "EarthQuiz has been updated. Reload to carry on; nothing is saved until you do." with a Reload button. Anything else unreadable (cut-off JSON, bad shape) is first copied to `geofusion-v3-unreadable`; only then may a fresh store replace it. If it can't be copied (storage full, or a different earlier copy is already there), nothing is saved in that page. | Unit: "COR-1: an unreadable geofusion-v3 record is copied aside…" and "COR-1: a geofusion-v3 record from a newer version is never written over…" | Nothing reads `geofusion-v3-unreadable` back: recovery is by hand. The bad-JSON case shows no note. The note's wording is new and wasn't reviewed by WM. |
| COR-2 | `0063395` | `importProgress(text, keep?)`: a file with no beta key keeps this device's key. A file with a different key writes nothing and returns `clash`. Results' backup card then asks (WM's choice) **Keep ‹device name›** / **Use ‹file name›** / **Cancel**, and notes that using the file's account leaves the device account's scores on league boards. Imports with no key clash are one step, as before (WM). | Unit: "COR-2: Import keeps the device key when the file has none…". E2E (`e2e/beta.spec.ts`): "export and import" now also does Keep, "an imported backup whose key…" now does Cancel then Use. | The account that isn't kept is still not deleted on the server; the note only tells the tester. |
| COR-5 | `751fdac` | A finished Daily stores the registry `dataVersion` it was played with (`loadedDataVersion`, recorded in `scoreRound`). Post my score sends that version (older records: the one loaded now) plus the Daily's `unitIds` (`dailyPostBody`). The server takes optional `unitIds` and answers `stale_data` when they differ from the day's questions. When unit ids are sent, a version mismatch says "This Daily was played with older data, so it can't be posted." instead of "reload". Clients that don't send unit ids behave as before. | Unit (API): "COR-5: a Daily post with the unit ids it was played with…". Unit (client): "COR-5: a Daily keeps the data version it was played with…" | Refusing on any version mismatch is stricter than before: after a data deploy, Dailies played earlier that day can't be posted, even when their places didn't change. The `_headers` one-hour cache half of the finding wasn't touched. |
| PERF-2 | `da20bf7` | New `inOneWrite(apply)` in `progress.ts`: every `loadStore`/save inside shares one working copy, written once at the end, and nothing is written if `apply` throws. `scoreRound` and `recordScoredRound` run inside it. Finishing a Daily went from 5 writes to 1; a Silhouette/Name It round from 3 to 1. | Unit: "PERF-2: a finished Daily is saved in one write: a tab closed after the first write keeps all of it or none"; "PERF-2: … recordScoredRound … saved in one write; nothing is written if a step throws" | Main-thread time wasn't measured. Other multi-write paths (e.g. Review screens outside `scoreRound`) are unchanged. |
| SEC-1 | `67977ea` | New per-key daily limit `eventRows`: 5,000 events (WM's choice; real play is ≤ 2 + one per question per round, about 1,000 on a very busy day). It is counted per event, checked before anything else is written, and the whole request is refused with `rate_limited` when it would go over. Every rate counter now stops updating once over its limit (`… DO UPDATE … WHERE count <= max`; no row back means over), so refused requests write no rows. | Unit (API): "SEC-1: events are capped per key per day, counted by event; over a limit, nothing is written, not even the counter" | D1 plan limits still not verified. Error events are still not de-duplicated. Joining is still open at 20 an hour per address, so many keys can each use their own 5,000. |
| TST-1 | `e3edf32` | `/api/health` reads one row (`SELECT id FROM players LIMIT 1`) and adds `db: 'ok'`; no tables means 503. `deploy.yml` ends with "Check the live API", which polls `https://earthquiz.org/api/health` for up to about 3 minutes until it answers ok with this run's answer keys (only when the D1 binding was configured). The `smoke` project gains "@smoke the API: health reads the database; join, start a Daily, leave". | Unit (API): "Beta API: routing, methods, health…" (one query; 503 without tables) | **Not run:** the smoke test (needs staging and the Access token, as instructed) and the deploy step. The smoke test adds 1 to staging's daily joined/left totals per run. Health is unauthenticated and un-rate-limited (one row read per call). |
| OPS-1 | `d251920` | `KEY_DAYS_AHEAD` 60 → 365, moved to `scripts/answer-keys.ts` (WM chose year-long keys over auto-redeploy). The clean-up now warns at < 60 days left and fails at < 14. README updated. Keys: 0.50 → 0.99 MB gzipped (2.94 MB raw). | Unit: "Beta API: the deploy window of keys fits Workers Free (a year of keys under 1.5 MB gzipped…)", which now also fails under 365 days | Not verified: the Function's total size against the plan's limit, and isolate start-up time with a 2.9 MB module (warm-up only parses nearby days). The audit's outside monitor on `/api/health` `dailyKeys.to` still needs setting up outside GitHub. The retention clean-up still stops if GitHub disables the schedule. |

**Checks.** After each commit: typecheck and unit tests (and lint with `.claude/**` ignored), by a test-runner
subagent on a clean copy of the commit, or inline right before committing on the identical tree. All passed.
Final counts at `d251920`: typecheck 0 errors, unit tests 185 of 185 (177 before plus 8 new), lint 0 problems. Playwright, CI's four projects (`desktop`, `phone`, `no-webgl`, `stage-build`) at
`d251920`, run in a separate worktree so no tracked screenshot in this folder changed: **308 passed, 0 failed,
0 flaky, 61 skipped** (6.0 min), the same as the audit's run. The 131 uncommitted screenshots on the working tree
were checked byte for byte against a backup afterwards: unchanged.

**CI on PR #142.** The first full run at `f2fc286` failed one test: "every route lights the right tab" on
desktop, a known timing-dependent test (a round has no tab bar, and it passed or failed with how fast the round
loaded). Its fix, `cda8837` from `feature/summary-polish` (PR #141, not yet on `staging`), was cherry-picked
unchanged as `7b0299e`; the test then passed 6 of 6 locally (desktop and phone, 3 runs each). The same run had
one flaky test, "bigger or smaller › keyboard chain…" on phone (one box measured 101 px wide, not 94; passed on
retry). It isn't touched by these fixes and was left alone.

## Fixes, 14 December 2026 (2)

| ID | Commit | What changed | Covered by | Left open / unverified |
|---|---|---|---|---|
| MNT-4 | `a8c988d` | The 30 page and locator screenshots in `e2e/app.spec.ts` and `e2e/beta.spec.ts` go through `shot()` (`e2e/shot.ts`), which saves only with `SHOTS=1`, like `shots.spec.ts` and `consistency.spec.ts`. The tests around them run unchanged. Calls already behind `SUMMARY_SHOTS` or `STAGE_SHOTS` are unchanged. The 96 screenshots a test run had rewritten, and 35 untracked WebKit pictures, were discarded from the working tree first (WM). | CI's four Playwright projects in a clean worktree: 308 passed, 0 failed, 61 skipped, and `git status` clean afterwards. One test with `SHOTS=1` still rewrote `phase1-4a/desktop-home.png`. | See the next row. |
| MNT-4 (rest) | this PR | **Branches:** 117 merged branches deleted on GitHub (127 → 10) and 118 locally (130 → 12), each first checked to be in `origin/staging`; their last commits are listed in `docs/maintenance/pruned-branches-2026-12-14.txt`, so any can be restored with `git push origin <sha>:refs/heads/<name>`. Kept: `master`, `staging`, branches with open PRs or in worktrees, and the unmerged ones. **PR pictures:** a new on-request workflow, `.github/workflows/screenshots.yml`, takes them with `SHOTS=1` and uploads only the new and changed ones as an artifact; README says how. **History:** left as it is (WM): screenshots are about 95 MB of the history's 133 MB of file contents, and the pack is 55 MB; rewriting it would break every clone, worktree and open PR. | YAML parsed; the collect step was tested locally on one changed and one new picture. | The workflow hasn't run: GitHub only lets you start a hand-run workflow once it's on the default branch (`master`), so its first run waits for a release. The 55 MB pack stays; it now grows only when pictures are committed on purpose. |

## Fixes, 17 December 2026

| ID | Commit | What changed | Covered by | Left open / unverified |
|---|---|---|---|---|
| SEC-4 | this PR | `wrangler` 4.175.0, the version the workflows had been downloading since it came out on 16 December, is an exact dev dependency, so `npm ci` installs the locked copy. Every workflow calls it as `npx --no -- wrangler`, which fails rather than download another version. `deploy-reports.yml` and `beta-retention.yml` now run `npm ci` first, and the reports deploy no longer asks for `wrangler@4`. | actionlint on every workflow. A dry run of the reports Worker with the pinned copy builds the same 50.28 KiB as the last real deploy of the same commit. The pull request's preview deploys with it. | The staging, production and reports deploys and the daily clean-up first use it after the merge. Upgrades are now by hand (README, "Deploy"). `node_modules` grows from 344 MB to 645 MB; `npm ci` with a warm cache takes about a second longer. |

## MNT-1 refactor, 14 December 2026

Branch `refactor/mnt-1`, cut from `fix/audit-2026-12-14` (`f2fc286`) rather than `master` (WM's choice: neither
`master` had this file or PERF-2's `scoreRound`; `src/App.tsx` was byte-identical on `origin/master` and `f2fc286`).
Behaviour-preserving: no change to what players see or what is saved, posted or scored. Not pushed or deployed.

**`src/App.tsx`: 1,028 → 939 lines** (940 after merging `staging`, whose Classic "your best" adds a line). The line count fell less than the logic moved: App still holds the
answer checking, rendering and effects, and now has the wiring for each plan.

### New modules
| Module | Owns |
|---|---|
| `src/app/roundSync.ts` (pure) | `RoundMeta` (run id, start day, the Daily's answers as given and shown-at; one ref in App instead of four) and its transitions; `planAdoption` (everything another tab can do to the round on screen: follow it further, take its hint or penalised answer, end on a run scored elsewhere or a Daily finished elsewhere, refresh the Daily's intro/summary), `adopted`; `hintCounts`; `mergeWithShared`; `roundSnapshot` and `publishedRun` (the save after every change); `savedRoundHere`, `initialSavedRound`; `planDailyStart` (one attempt, rollover); `sharedRunIdOf`, `planResume`. |
| `src/app/roundEnd.ts` (pure) | `planFinish` (score here, practice, or a Daily finished elsewhere; the summary and "new best"), `afterScoring`, `summaryFromDailyRecord`, `practiceMisses`. `scoreRound.ts` is unchanged and stays the storage side. |
| `src/app/useSharedRoundSync.ts` | `useOnSharedChange(handler)`: the storage and visibility listeners, added once, always calling the latest handler. Replaces App's hand-kept `adoptRef`. |
| `src/app/roundHelpers.ts` (added to) | `readSharedView`: the only storage read the plans need (the Daily's record and attempt, or a run's shared copy and whether it was dropped). |
| `scripts/tests/harness.ts` | The test shape, `assert`/`assertEqual`, the in-memory localStorage, sample units and the shipped data, shared by every suite. |

`progress.ts`, `round.ts`, `sharedRun.ts`, `scoreRound.ts` and the API contract are unchanged.

### Tests added
18 unit tests, written before any code moved and passing at every commit after (185 → 203 in all):
- `scripts/tests/round-sync.test.ts` (12): D1 one attempt; D7 rollover; which saved round belongs to the screen; practice
  passes and C/P/R runs scored elsewhere or dropped; D5 the Daily's intro/summary refresh and a finish elsewhere; D2/D5
  following a tab further along (index clamped); D3 hints across tabs and N13; D2 `mergeWithShared`; D4 the snapshot
  (start day, R2-1 over midnight, clock, beta answers, run version); D4 resuming (incl. a run scored elsewhere, U2);
  `metaForBegin` (U7); and two "tabs" sharing the real store (`saveDailyProgress`, `mergeForward`, `recordDaily`).
- `scripts/tests/round-end.test.ts` (6): who scores and "new best"; a Daily finished elsewhere (U1); `afterScoring`; the
  Daily summary from its record (U2); practice misses; a tab under a newer-version store (U3). The U3 test sets a flag
  that lasts for the run (`hasNewerStore`), so it is kept apart (`roundEndNewerStoreTests`) and runs after COR-1's.

**The test split.** `scripts/run-tests.ts`: 2,437 → 94 lines; it keeps the runner (`npm test` unchanged) and takes an
optional suite name (`npx tsx scripts/run-tests.ts store`). The 109 tests that lived in it moved, unchanged, to 20 files
under `scripts/tests/` by engine module (`scoring`, `questions`, `geo`, `data`, `daily`, `store`, `levels`, `srs`,
`shared-run`, `pinpoint`, `silhouette`, `bigger`, `sprint`, `characters`, `passport`, `name-it`, `results`, `routes`,
`study`, `ui`), with the shared helpers in `harness.ts`. 203 tests before and after the split; each of the 30 suites
passes run alone. One ordering rule carried over: `sound.ts` reads `window` when it loads, so the runner imports the
`ui` suite before the worker window stub, as the single file did (commented in `run-tests.ts`).

### The Daily's rules, as the code behaves (file:line at `f2fc286`)
- **D1 One attempt.** A finished Daily offers nothing to resume (App.tsx:122). Play returns if a record exists in state or storage (:251); a started attempt only resumes (:252–256). `recordDaily` keeps the first record (progress.ts:954–955). Links: finished → summary, started in this tab → resume, otherwise Home's dialog (`dailyLink.ts` `dailyLinkTarget`). Now: `initialSavedRound`, `planDailyStart`.
- **D2 First answer stands.** Every snapshot is merged into the shared attempt with `mergeForward` (progress.ts:936): the further question wins, stored results overwrite incoming ones, a submitted answer is never cleared. On Next the shared copy's results replace the tab's (App.tsx:575–578, now `mergeWithShared`). Beta raw answers: the first per question is kept in the tab (:546) and in the merge.
- **D3 A hint seen anywhere costs.** At submit the shared copy's hint on this question applies (:501–502, `hintCounts`); following another tab marks the hint (:460); a tab that scored without the hint another tab took takes the penalised result (N13, :462–465); the merge penalises a hint-less submitted result and the raw answer (C-13).
- **D4 Resuming.** Saved after every change in play (:645–677, now `roundSnapshot`), to sessionStorage and the store's `dailyProgress`. Resume restores the question, results, hint, submitted answer (index clamped), start day, raw answers and when the question appeared (:697–699, now `planResume`). The clock keeps running while away. Yesterday's started Daily can still be finished and count (`pendingYesterdayDaily`, `recordDaily` :957).
- **D5 Two tabs on one Daily.** Each tab re-checks on a store or run storage event and on becoming visible (:481–494, now `useOnSharedChange`), and before submit (:499) and Next (:564). Further along in storage: jump there with that answer shown (:466–477). Finished elsewhere: show that record (:449–455; summary rebuilt from the record, no XP shown). On the intro or summary: refresh record and saved round (:441–446). All now `planAdoption`.
- **D6 A tab closing mid-round.** Nothing is lost beyond the current keystrokes: the attempt is in the store after every change. Finishing is one store write (PERF-2, scoreRound.ts:74). C/P/R runs are marked scored before the write (scoreRound.ts:69–72).
- **D7 Stale bundle, data or day.** A missing chunk after a deploy reloads once (main.tsx:15–19). A store saved by a newer version: the page stops saving (progress.ts:664–669, 585). A screen opened as today's Daily after 00:00 UTC goes to the new one (App.tsx:259–262). The record keeps the registry `dataVersion` loaded at finish (scoreRound.ts:132) for COR-5's check.

### Looked unintended (pinned by tests as they are; U2, U3 and U7 since fixed)
- **U1** `proceed`'s "finished elsewhere" branch (App.tsx:591–598, now `planFinish`'s `elsewhere`) can't be reached: the adoption check just before it (:564) already ends the round on a record. If it were reached, the summary's average and "new best" would be this tab's while the results shown are the other tab's.
- **U2** A saved round or finished Daily naming a place that isn't in the loaded data is dropped without a word (:708–711, :741–743): after a data deploy that renames a place, the Daily can't be resumed or reviewed; the attempt stays in storage.
  *Fixed 14 Dec 2026 (`fix/u2`, WM's choices):* a started Daily starts again from the first question with a note (the server still takes one post a day); a finished Daily shows its score and a note, without the questions; any other round is dropped with a note and Play. Not changed: a Daily whose details were pruned after 60 days (D4c) still rebuilds no summary; whether its page can be opened wasn't checked.
- **U3** (latent until `STORE_VERSION` rises) A tab whose store was saved by a newer version sees an empty store and saves nothing, so it offers the Daily again, and scoring returns a record that Post my score could send. Only the server's `already_posted` stops it.
  *Fixed 14 Dec 2026 (`fix/u3-u7`):* Play on the Daily reloads the page instead (`planDailyStart` → `reload`), so the newer version loads. Correction: Post my score could not in fact be offered, because the beta membership is kept in the same store and such a tab sees none; `canPost` now also says no outright.
- **U4** "New best" compares with the progress loaded when the screen opened (:118, :626), not refreshed when another tab plays.
- **U5** Two tabs finishing the same Daily in the same instant can both score: `recordDaily` reads then writes, and `inOneWrite` is atomic only within a tab.
- **U6** `dataVersion` is the one loaded at finish, not at start (scoreRound.ts:132); a Daily resumed after a data deploy records the new version (the unit-id check covers it).
- **U7** Starting a new round keeps the previous round's start day unless something cleared it (`beginRound` never reset it; now `metaForBegin`): after a run ends in another tab and Play starts another, a Review can count for the earlier day.
  *Fixed 14 Dec 2026 (`fix/u3-u7`):* `metaForBegin` clears the start day, so the round's first save gives it today's.

### Left in App.tsx for later
- Answer checking in `submitAnswer` (the five `evaluate…` calls, the empty-answer messages, the beta raw answer): a pure `checkAnswer` would make it testable.
- The timing guards (`submittedAtRef`, `questionShownAtRef`, `proceededFrom`, `submitOnPin`) and the autoStart effect.
- `startRound`'s per-mode question building, and the render split by mode (out of scope here).
- The `RoundSummaryView`/share wiring for the Daily.

### Checks
Every commit was checked on a clean copy of itself, by a test-runner subagent: typecheck (three projects) 0 errors,
lint (`.claude/**` ignored) 0 problems, `npm test`, `npm run build`. Unit tests: 185 at `f2fc286`, 203 at every MNT-1
commit (one early run of the first commit failed 3 tests because the U3 test ran before COR-1's; fixed in that commit
before anything was built on it). Playwright, CI's four projects (`desktop`, `phone`, `no-webgl`, `stage-build`), on a
separate checkout so no screenshot in either working folder changed (the 96 the run rewrites were restored):
- after the App.tsx work (`80e3179`): **308 passed, 0 failed, 0 flaky, 61 skipped** (8.2 min), as in the audit's run;
- at the end (`e71ca03`, the last code commit; this section is the only change after it): **308 passed, 0 failed, 0 flaky, 61 skipped** (7.7 min);
- after merging `staging` into the branch (`da00455`, PR #141's Classic best and PR #142's CI note; only this file
  conflicted): typecheck, lint, 203/203 unit tests, build, and **308 passed, 0 failed, 0 flaky, 61 skipped** (7.7 min).

No e2e test was edited. Not run: `phone-webkit`, `smoke`, the iOS Safari tests (as in the audit).
