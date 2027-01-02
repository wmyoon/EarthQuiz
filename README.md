# EarthQuiz

Live at **https://earthquiz.org**. It was called Geofusion, on `geofusion.pages.dev`, until December 2026. The
Cloudflare project and database names, the storage keys and the Daily's seeds keep the old name on purpose: a new one
would lose players' progress or change the Daily's questions.

A geography quiz for the browser: World countries and China's provinces (PRC ADM1), on a 3D globe
(with a flat-map fallback) or equal-area maps. The site is static, and there is no email or password to give: progress
stays in the browser (`localStorage`, key `geofusion-v3`). While the beta runs, playing on the live site means joining
it, and a small server of its own keeps the leagues and the records of play ("Beta API", below). The app itself makes
no third-party requests; Cloudflare adds its visitor counter to the pages it serves.

## Scopes

- **World**: countries and territories.
- **China** (中国): provinces, autonomous regions, municipalities and SARs.

The scope switch in the top bar changes every screen at once.

## Modes

- **Free Practice** (`classic` in the code and in its address): one question of each kind: outline, location, capital,
  population and area (five), plus Chinese name for China (six). Resumes after a refresh.
- **Daily**: one shared puzzle per scope per UTC day, one attempt, with a spoiler-free share card.
- **Pinpoint**: drop a pin on the named place; choose Well-known, All but the smallest or All countries, or Borders
  hidden (the 159 joined to another, on a map that shows no borders until you answer); 中国 asks in English, in Chinese,
  or by short names too.
- **Quick Pick**: a place is highlighted; pick its name from four.
- **Silhouette**: name the outline in six guesses, with distance and direction clues; outlines are upright, or each is
  rotated by a random amount.
- **Capital Flight**: given a capital, pick which of four capitals is furthest from it; five questions at the level
  chosen (Easy, Normal or Hard; 中国 has no Easy).
- **Size Off** (`bigger` in the code): pick the bigger of two places; the chain runs until the first miss.
- **Characters** (China only): read the full Chinese name or its one-character 简称 and find the place on the map.
- **Review**: spaced repetition (FSRS), one card per place and question type; on the Games page when cards are due.

Around the games: **Learn** (a page per place, and sortable **Tables**), **Passport** (stamps and
regional medals), **Results** (play history, level, XP and streak), and **Settings**, behind the gear
(sound, metric or imperial, the player's name, and a file to export progress to and import it from).

## Stack

- React 19 + TypeScript + Vite 7, hash router (`src/app/router.ts`), so it runs on any static host
- three.js / react-globe.gl for the globe; SVG maps elsewhere
- Static JSON registries in `public/data`, built by the Node scripts in `scripts/`

See `structure.md` for a map of the source tree.

## Run

```bash
npm install
npm run dev          # dev server
npm run build        # typecheck + production build into dist/
npm run preview      # serve dist/
```

## Tests

```bash
npm test             # unit tests (scripts/run-tests.ts): scoring, engines, data, store, router, server
npm run test:e2e     # Playwright: builds, serves on ports 4173 and 4174, runs e2e/ in every project
```

The first e2e run needs browsers: `npx playwright install chromium webkit`. The projects (`playwright.config.ts`) are
`phone`, `desktop`, `no-webgl` and `stage-build`, which GitHub runs on each pull request, and `phone-webkit`, the
phone's tests in Safari's engine, which only runs here. `--project=phone` runs one of them.

A browser test runs on the phone only, unless its title carries a tag. The layout is the same at every width
above 420px, so a second run on a computer rarely finds anything new.

- `@desktop`: on both. For what a mouse, a keyboard or a wide window changes.
- `@desktop-only`: on the computer only. For what depends on no screen at all, such as a Daily across midnight.

`SHOTS=1` ignores `@desktop`, so pictures are still taken at both sizes.

### Screenshots

A test run doesn't save pictures. To take them, set `SHOTS=1`: the pictures go to `docs/screenshots/`.

```bash
SHOTS=1 npx playwright test e2e/app.spec.ts --project=phone
```

For a pull request, don't commit them: run **Actions › Screenshots › Run workflow** on the branch and
download the `screenshots` artifact, which holds only the pictures that run made or changed.

### iOS Safari tests (Mac with Xcode only)

```bash
npm run test:ios                                   # iPhone 13 mini, iPhone 16 Pro, iPad (A16), iPad mini (6th gen)
npm run test:ios -- --device "iPhone 16 Pro"       # one simulator (repeat --device for more)
npm run test:ios -- --no-build                     # reuse dist/
```

`scripts/ios-safari/` drives real Safari in the iOS Simulator through `safaridriver`, Safari's own WebDriver
(it ships with macOS, nothing to install). It builds with the beta off, serves `dist/` on 127.0.0.1:4480,
boots each simulator and checks that home fits the screen, that tablets get the larger column (`tabletFit`),
that the tabs navigate, that a Free Practice round starts and that the app opens with the site unreachable.
Screenshots go to `test-results/ios-safari/`.

- Needs Xcode with a simulator of each device on an iOS that this Mac's safaridriver can drive. A device name
  installed on several iOS versions runs on the newest.
  - Safari 27.3 (macOS 27.3): only iOS 26. On iOS 18 the session starts but every command answers "no such
    window"; the run says so for that device and goes on to the next. (The run last passed on iOS 18 on
    14 Dec 2026, on macOS 27.2.1.)
  - No version starts a session on iOS 17.
- On the iOS 26.2 simulator a page's process now and then dies as it loads, and Safari's session ends or stops
  answering. The run then opens Safari again and repeats the test (three times at most), and notes it on the PASS line.
- The Linux CI doesn't run it. Sideways phones stay in Playwright: the simulator can't be rotated from a script.
- Buttons are pressed from inside the page: safaridriver's taps never lift the finger in the simulator.

## Build data bundles

Generate both registries:

```bash
npm run build:data
```

Or individually:

```bash
npm run build:data:countries
npm run build:data:prc
```

Output files:

- `public/data/country-registry.json` (full resolution, ~12 MB)
- `public/data/prc-province-registry.json` (full resolution, ~4.5 MB)
- `public/data/*.min.json` (simplified for the browser, ~1.8 MB total; regenerate with `npm run build:data:min`)

### After a rebuild

`npm run build:data` starts again from the sources, so it undoes four later corrections to the shapes. Put them back
in this order, then make the browser's files again:

```bash
npm i --no-save polygon-clipping
node scripts/replace-monaco-boundary.mjs
node scripts/cut-major-lakes.mjs
node scripts/add-macau-outline.mjs
node scripts/add-china-outlines.mjs
npm run build:data:min && npm run build:data:globe
```

The first two scripts need `polygon-clipping`, which isn't one of the project's dependencies. The unit tests fail if a
correction is missing. They also say when new figures mean adding to the Daily's list of days
([The Daily's questions](#the-dailys-questions)).

### How the shapes are made

Simplification is topology-preserving: shared borders are split into arcs and each arc is simplified once,
so neighbours keep identical borders (no gaps or overlaps). Tolerance is ~2.5 km (World) / 0.8 km (China),
tighter for small shapes; any self-intersection is refined away; island states keep all their islands.

Maps are drawn in proper projections, never raw longitude/latitude: Equal Earth (World), Albers equal-area
conic 25°N/47°N, 105°E (China), and Lambert azimuthal equal-area centred on each shape (outline previews).

The app loads the `.min.json` files (the full-resolution files are only tried in dev), and a page asks only for the
chosen scope's until the other is chosen. (The offline copy then stores both:
[docs/OFFLINE-PLAN.md](docs/OFFLINE-PLAN.md).)

`npm run build:data:patch` (`scripts/patch-missing-countries.mjs`) fills gaps the World Bank build leaves:
countries with manual figures in `scripts/manual-overrides.json` (Israel, South Sudan, Kosovo) become
quizzable, and other Natural Earth territories are kept as non-quizzable context land so the map has no holes.
Everyday answer aliases and short display names live in `src/data/world-aliases.ts`.

Area answers: the World Bank surface-area series is wrong or non-standard for some countries (e.g. Canada
15.6M km², Greenland's ice-free area only, Croatia including territorial sea). `areaCorrections` in
`scripts/manual-overrides.json` replaces 18 of them with CIA World Factbook totals and 3 Chinese provinces
(Gansu, Jiangsu, Macau) with official figures; `npm run build:data:areas` applies them to existing data,
and the build scripts apply them on rebuild. Kept on purpose: US Virgin Islands (land area), Morocco
(excludes Western Sahara), Comoros (excludes Mayotte).

China's populations are in `scripts/data/china-population.json`, with their date and sources. To update them, edit that file
and run `node scripts/apply-china-population.mjs`, which changes only the populations in the data files. (The World Bank
has moved the map that `build:data:prc` downloads, so that build fails until its address is updated.)

Monaco's boundary comes from geoBoundaries (derived from OpenStreetMap, © OpenStreetMap contributors,
ODbL 1.0) because Natural Earth's polygon is 19 km² and covers parts of France;
`scripts/replace-monaco-boundary.mjs` swaps it in and returns that land to France. Norway's outline
question shows the mainland only (`outlineFrame` in `world-aliases.ts`); the map keeps Svalbard.

Screens that draw a World place on its own have more accurate shapes: `public/data/outlines/{ID}.json`, about
2 kB each, and all of them in `public/data/outlines.json`. They follow OpenStreetMap's coasts and the U.S.
Department of State's borders, joined by FieldMaps, so they have a licence of their own, the ODbL 1.0
(`public/data/outlines/LICENSE.txt`). `scripts/build-outlines.py` makes them from a 1.1 GB download; its header says
how. `scripts/share-island-outlines.mjs` then gives Sint Maarten and Saint Martin the whole of their island, each with
the other's part in grey, as Cyprus has its north.
`scripts/data/outline-fixes.json` lists where they keep the maps' line instead, such as disputed borders. The maps, the
globe and the scoring don't use them.

China's places are drawn as on its map, except five: Beijing, Tianjin, Shanghai, Hong Kong and Macau have an
`outlineGeometry` from OpenStreetMap (ODbL 1.0) in the China registry, and Hebei, Jiangsu and Zhejiang one whose edges
fit the cities'. `scripts/build-china-outlines.py` and `scripts/add-china-outlines.mjs` make them (Macau's:
`derive-macau-outline.py`, `add-macau-outline.mjs`). Both `add-` scripts are among those to run
[after a rebuild](#after-a-rebuild).

## Scoring rules

All rules are pure functions in `src/engine/`, covered by `npm test`: the table, the medals and what is shared are in
`scoring.ts`, a game's own rules in its own file, XP and levels in `levels.ts`. Every answer is marked out of
**10** (a five-question round out of 50). Behind each mark is an exact score out of 5,000: the mark is that score
over 500, rounded down. The exact score is kept, and settles league rows with the same marks. (A Daily is
posted to its leagues as its answers, without a score: the server scores them again.)

One table gives both. Each line is the furthest out an answer may be for that mark; between two lines the exact score
runs in a straight line.

| Mark | Population, area: out by up to | Location: outside the border by up to |
|---|---|---|
| 10 | 1.1 times | inside it |
| 9 | 1.15 times | 150 km |
| 8 | 1.2 times | 300 km |
| 7 | 1.3 times | 500 km |
| 6 | 1.4 times | 750 km |
| 5 | 1.5 times | 1,000 km |
| 4 | 1.75 times | 1,500 km |
| 3 | twice | 2,000 km |
| 2 | 2.5 times | 2,500 km |
| 1 | 3 times | 3,500 km |
| 0 | more (the exact score is 0 from 4 times) | further (0 from 5,000 km) |

- **Medals:** gold for 8 to 10, silver for 5 to 7, bronze for 3 and 4. A 1 or a 2 wins no medal; only a 0 is called a
  miss.
- **Estimates** go by `max(guess / true, true / guess)`, so half and double score the same.
- **Location:** on China's map the distances are two fifths of the table's (60 km to 1,400 km; 0 from 2,000 km).
  "Knew it" (for spaced repetition) needs the pin inside the border or within the 9's line. For a small place, a pin
  within 25 km of its coast counts as inside (`src/lib/smallPlaces.ts`).
- **Names (outline, capital):** picked from a list, so 10 or 0. A capital's list (`src/engine/capitals.ts`) has every
  capital, the second cities that are right too, and famous cities that are no capital. A name typed in a version
  from before the lists still gets part credit for a close spelling (outline 3,500 / 2,000, capital 4,000 / 2,500).
- **Hints** cost 2 marks (1,000). The Daily has none.
- **The other games** are totalled in the same marks, and their results, bars and bests show them:
  - **Silhouette:** 10, 9, 7, 6, 4, 3 by the guess it took. Not solved after all six: 1 if a guess was a neighbour
    (World only), else 0, as for giving up. Five outlines: out of 50.
  - **Quick Pick:** 10 in the first second and one less each second after, never under 1 for a right pick. Ten questions
    in World (out of 100), eight in 中国 (out of 80), fewer in a small region.
  - **Characters:** 10 on the first try, 5 on the second. Ten places: out of 100.
  - **Capital Flight:** out of 100 on both maps: five questions of one level, 20 each (`QUESTION_MARKS` in
    `src/engine/flight.ts`). A wrong pick earns up to half the question's marks, by how far away it was. A mark is 50
    points of the game's exact score. (A game begun before a level was chosen for all five went from easy to hard,
    worth more as it went: `LEVEL_MARKS` marks such a game to its end.)
  - **Size Off** has no marks: its score is the chain.
  - Each result but Size Off's has a link, "How scoring works", to these rules in words (`src/engine/gameScoring.ts`).
- **Bests** are in marks, under keys of their own (`marks:…`); Size Off's is a chain (`bigger2:…`). Nothing from before
  the marks was converted: an old best in points stays in the store, never shown. Two are still looked for, as a sign
  that the game has been played: Capital Flight's and Quick Pick's, each of which sets the level its game opens at. A
  row in Results' recent rounds keeps the scale it was played in ("30 out of 50", or "15,000 / 25,000" from before).
  What the beta records of a round stays in exact points.
- **Skip** scores 0 and shows the answer. In the Daily it is sent as an answer with nothing in it.
- **XP, Daily:** (600 + score ÷ 40) × the streak multiplier, which grows by 0.25 for every 7 days of streak, up
  to ×2 from day 28.
- **XP, practice:** per answer, gold 4, silver 2, bronze 1, no medal 0. Size Off pays 4 a right answer plus a bonus for
  a record chain, Quick Pick 4 for each right pick beyond guessing, and Review 18 a round that scored anything. After
  600 XP of practice in a UTC day, a quarter.
- **Levels:** level 2 costs 125 XP, and each level after costs 850 more than the one before.

## The Daily's questions

One Daily a day for each map, the same on every device, worked out on the device from the date
(`src/engine/daily.ts`). There are two draws.

- **Until the set day** (`DAILY_ORDER_FROM` in `src/api/contract.ts`, 11 January 2027): each day by itself. Five
  kinds of question in a shuffled order, and nothing remembered, so a place could come back days later.
- **From the set day** (`src/engine/dailyDraw.ts`): always Outline, Capital, Population, Area, then the pin. In 中国
  the pin is last, after four of Outline, Chinese name, Capital, Population and Area in that order, each resting one
  day in five. The draw remembers what was asked:

  | | World | 中国 |
  |---|---|---|
  | The same place again | not within 14 days | not two days running |
  | The same question (a place and a kind) again | not within 92 days | not within 28 days |
  | Rationed places | one in any 7 days | none |

  The rationed places are the 40 under 2,500 km² and Greenland, French Polynesia, New Caledonia and Puerto Rico.
  Well-known countries are still asked more often (`unitWeight` in `picker.ts`). If a map were too small to keep a
  rule, the rules give way in a set order, the question rule first and the ration last; the unit tests play three
  years from the set day on the real data and prove that this never happens.

**The list of days asked** (`src/engine/dailyRecord.json`). A draw with a memory depends on every day before it, so
working it all out from the places' data would let one changed population figure re-draw the whole past. The days
already asked are therefore listed in a file that ships with the code, and read, never worked out again. Only the
days after the list's last one are drawn on the device, from the list and the data of the day.

- **When to add to it.** The unit tests fail when a change to the places' data changes what the draw reads (a
  population, an area across 2,500 km², a capital, a place added or removed), and say what to run:
  `git fetch origin && npx tsx scripts/build-daily-record.ts`. Commit the file with the change.
- **What that does.** It takes the live site (`origin/master`) as the measure of what was asked: the days from the
  live list's last one to a week from today are drawn with the *live* data and added, and the list is marked with
  this folder's data, which draws every day after. The week is for phones that take a few days to get a new copy.
- **At a release.** If a change to the data waits on `staging` for more than a week, run the script again on the
  release branch, so that the list reaches a week past the release. Otherwise the days in between are drawn afresh
  for the copies that update, which is what every change to the data did before there was a list.
- **Never edit the list by hand,** and never change a day that is in it. The tests check its form, not its history.

**Changing the rules themselves** changes every later day. Raise `DAILY_DRAW` in `src/api/contract.ts` and give the
new rules their own set day: a Monday at least a week after the release that carries them, because a copy of the
app from before that release would work out a different five. From that day the server refuses such a copy
(`app_outdated`) and it shows "EarthQuiz needs updating." with an Update button. Before changing the code, add to the
list with the old code, so that it reaches the new set day. **If the release that carries a set day slips, move the
set day before releasing.** The changelog line of such a release starts with **Breaking:** (`docs/VERSIONING.md`).

## Deploy (Cloudflare Pages)

This repo includes `.github/workflows/deploy.yml`, which runs the tests, builds the simplified registries and
deploys `dist/` to Cloudflare Pages on every push to `master`. The full-resolution registries are not shipped.
It then waits, up to about 3 minutes, until earthquiz.org serves the new build (its `index.html` names the commit in
a `geofusion-commit` meta tag), and fails if it doesn't: a green deploy means the live site really changed.

### Cloudflare tokens

Two Cloudflare API tokens, so code from an unmerged pull request never gets one that can change a database:

| Token | Permissions (Account) | Stored on GitHub as | Used by |
|---|---|---|---|
| **Deploy** | Cloudflare Pages Edit, D1 Edit, Workers Scripts Edit | `CLOUDFLARE_API_TOKEN` in the environments `production` (only `master` may use it) and `staging` (only `staging`) | live and staging deploys and their migrations, the reports Worker, the daily clean-up |
| **Previews** | Cloudflare Pages Edit | `CLOUDFLARE_API_TOKEN`, repository secret | PR previews and their removal (`ci.yml`) |

Cloudflare's Pages and D1 permissions cover the whole account, not one project or database, so a token for staging
alone could still change the live database. What can be limited is the token a pull request's code can reach: the
preview job installs
and builds that code before it deploys. The previews token can still publish to any branch of the Pages project, the
live one included; a rollback in Cloudflare undoes that.

A job with an environment uses that environment's `CLOUDFLARE_API_TOKEN`, or the repository's if the environment has
none. So, to set the tokens up or replace them:

1. Create each token in Cloudflare (My Profile → API Tokens → Create Token → Custom token), for the EarthQuiz account
   only.
2. On GitHub, Settings → Environments (`production` and `staging` appear after the first deploy that uses them, or
   use New environment): under "Deployment branches and tags", choose "Selected branches and tags" and add `master`
   for `production`, `staging` for `staging`. Add the deploy token to each as the secret `CLOUDFLARE_API_TOKEN`.
3. Only then, and only if `deploy.yml` on `master` already has `environment: production`, make the repository
   secret `CLOUDFLARE_API_TOKEN` the previews token. Otherwise the deploys and the daily clean-up would get the
   previews token, and every step that changes a database or the reports Worker would fail.
4. Check a pull request's preview, the next staging and live deploys with their reports deploys, and the next daily
   clean-up. If the preview fails on a D1 permission, the previews token needs D1 Read as well.
5. Delete the tokens they replace in Cloudflare.

The other secrets are repository secrets: `CLOUDFLARE_ACCOUNT_ID`; `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET` (Releasing, below); `REPORTS_EMAIL` (`reports/README.md`).

Wrangler, which every workflow uses to deploy and to run migrations, is a dev dependency pinned to an exact
version, so `npm ci` installs the same copy each time (locally, `npx wrangler` uses it too). The workflows call
it as `npx --no -- wrangler`, which fails rather than download a different version. To upgrade it, in a pull
request of its own: `npm install --save-dev --save-exact wrangler@<version>`.

## Releasing

1. **Pull request → preview.** Each pull request from this repository is built (`VITE_STAGE=preview`) and
   deployed to `https://pr-<number>.geofusion.pages.dev`. A comment on the pull request gives the address,
   commit and time. The preview carries a "PR #n" badge in the top bar and is not indexed by search engines.
   It is deleted when the pull request closes (merged or not).
2. **Merge into `staging`.** `.github/workflows/deploy-staging.yml` deploys it to
   `https://staging.geofusion.pages.dev` (with a "Staging" badge) and runs the `@smoke` tests there
   (`e2e/smoke.spec.ts`). Beside it, the full browser suite (`browser-tests.yml`) runs on staging's tip,
   where every merged pull request is combined. The check `staging-verified` passes only when the deploy,
   the smoke tests and the browser suite all passed for that commit; wait for it before releasing.
3. **Test by hand** on the staging address.
4. **Merge `staging` into `master`** for production, in a `Release vX.Y.Z` pull request. Numbering, tags,
   GitHub Releases and the changelog are in `docs/VERSIONING.md`.

Previews and staging sit behind Cloudflare Access (Pages → Settings → access policy for preview
deployments). Nothing is deployed to them until the repository variable `PREVIEWS_ENABLED` is `true`.
The smoke tests reach staging with an Access service token in the secrets `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET`; without them the smoke job fails.

To check the badge locally: `npx playwright test --project=stage-build` (a preview build of "PR #123").

### Letting anyone else into staging

The beta runs on the live site, so its testers never need staging, and only WM can open it. None of this is needed
unless someone else should one day try changes there first. Staging and every preview share one Access policy, so
adding people to it would also let them into every preview, unfinished work included. So, before inviting anyone:

1. **Give staging an Access application of its own** (Zero Trust → Access controls → Applications, a self-hosted
   application for `staging.geofusion.pages.dev`), with three policies: WM's own address; the people invited, as a
   *rule group* of their email addresses (Access controls → Policies → Rule groups); and the smoke tests' service
   token, in a policy of its own with the action **Service Auth** (without it the smoke tests can't reach staging, so
   `staging-verified` never passes). Cloudflare's docs don't say whether this application or the previews' one
   (`*.geofusion.pages.dev`) applies to staging, so check before inviting anyone: signed in as an address from the
   rule group, staging must open and a `pr-<number>` preview must not.
2. **Sign-in by emailed code:** the **One-time PIN** login method (Zero Trust → Integrations → Identity providers),
   so they need no account. The code comes from `noreply@notify.cloudflare.com` and lasts 10 minutes.
3. **Short sessions:** set the application's session duration to about a day. Taking someone off the list doesn't
   end a session they already have.
4. **To remove someone,** take them out of the rule group, then revoke their session (Zero Trust → Team & Resources
   → Users → the user → Revoke). The application's **Revoke existing tokens** signs everyone out of it.
5. **During a round, hold merges into `staging`,** or tell them when one goes in: each merge redeploys the site
   they're using, and may change the staging database.
6. **Tell them what stays where.** Their progress is kept in their own browser, under the staging address: it
   doesn't appear on earthquiz.org, and stays until they clear it. What they send (beta accounts, Daily scores,
   leagues) goes to the staging database, which previews share; it shows in the staging copy of the reports site,
   and the daily clean-up deletes it after 12 months.

## Beta API (Pages Functions + D1)

The beta's server. Its contract, shared with the app, is `src/api/contract.ts`; what it records and why is
listed for testers in the data policy (`src/beta/text.ts`, `src/beta/kept.ts`). Same origin, JSON only, under `/api/*`
(`public/_routes.json` keeps every other path static and free).

- `functions/api/[[path]].ts` mounts `server/routes.ts`, which routes every request to `server/api/` (one file per
  topic). Errors are always
  `{ error, message }`. Requests with a key send `Authorization: Device <key>`; the server stores only
  SHA-256 of the key. Bodies are capped at 4 KB and validated strictly (unknown fields are rejected).
- **Database:** D1, binding `DB`; schema in `migrations/` (numbered, applied by the deploy workflows).
  Production uses `geofusion`, staging and every PR preview share `geofusion-staging`.
- **Daily re-scoring:** each deploy builds answer keys for yesterday to 365 days ahead
  (`scripts/build-answer-keys.ts`, from the exact `dist/data/*.min.json` bytes, by the app's own draw: "The
  Daily's questions" above) into
  `server/generated/answer-keys.js`, which is bundled into the Function only and git-ignored. The server
  scores with the app's own `src/engine/questions.ts`; the parity tests prove identical scores for a
  year of Dailies. Parsing the full registry per request would take ~37 ms of CPU, over Workers Free's
  10 ms; with the keys a post takes ~1–5 ms. A Daily past the last key day can't be posted until the
  next deploy: the daily clean-up workflow warns two months ahead, and fails in the last two weeks.
- **Start token:** a Daily finished in under `DAILY_MIN_SECONDS` (a server constant in the contract) is
  refused. There is no longest time, and a post needs no start (since 22 Dec 2026; before, a Daily over five
  minutes, with a question over 60 seconds, or with no start was stored as untimed).
- **A copy of the app too old for the server:** every call carries the number of the Daily's draw rules the
  copy plays by (`DAILY_DRAW`, in the `X-EarthQuiz-Draw` header). A copy that is behind is refused, and
  says it needs updating; so is one that doesn't know of a newer beta text that the server asks its tester to accept
  (`src/beta/outdated.ts`, `src/ui/OutdatedNote.tsx`).
- **One copy plays** (27 Dec 2026): an account is played in one copy of EarthQuiz at a time, so that Safari and
  the app on the Home Screen of one iPhone, which keep their progress apart, can't both play as one player. The
  server counts an account's moves (`players.moves`); each copy holds the count it last took and sends it with
  its own key (`X-EarthQuiz-Move`; `src/beta/moved.ts`). Importing a file's account, or Play here, takes the
  account (`POST /api/beta/claim`): one more move, which that copy then holds. A copy that sends an older count
  has been left behind: `GET /api/beta/me` tells it where the account went, everything else is refused with
  `moved` (409), and it shows `src/screens/Moved.tsx` and sends nothing more. It may still accept a league's
  invitation, giving a first name if the account has none, because on an iPhone a link opens Safari and never the
  app. The count is never in a progress file. A preview whose database hasn't the columns yet (migration 0008)
  takes the account and counts nothing, so no copy there is told anything.
- **Rate limits** use the `rate_counters` table (`server/rateLimit.ts`). The IP address is never stored:
  the counter key is an HMAC of the day and the address with the Pages secret `IP_HASH_SECRET`.
- **Retention:** `.github/workflows/beta-retention.yml` runs `scripts/retention.sql` daily on both
  databases (12 months), once the repository variable `BETA_API_ENABLED` is `true`; on the live one, `BETA_LIVE` too.

### Configuration

`wrangler.toml` is never committed. The deploy workflows write it from `wrangler.template.toml` with
`node scripts/write-wrangler-config.mjs`, using the repository variables `D1_PRODUCTION_ID` and
`D1_STAGING_ID`. Without them nothing is written: the site deploys as before and every `/api` route
answers 503 "The beta isn't open yet."

**The live site's beta switch:** until the repository variable `BETA_LIVE` is `true`, the production
deploy builds the app with `VITE_BETA=off` (no join prompt, no beta section, the beta's screens open
the Games page, nothing sent), writes no `wrangler.toml` and runs no production migration, so the live `/api`
answers 503. Staging and PR previews always have the beta. Set `BETA_LIVE` to `true` and redeploy
(Actions → Deploy to Cloudflare Pages → Run workflow) to open it on the live site. Migrations run in `deploy.yml`
(production) and
`deploy-staging.yml` (staging) only; PR previews never run them.

The deploy token needs **Account → D1 → Edit** as well as Pages edit, for the migrations and the daily clean-up;
the previews token has Pages edit only (see "Cloudflare tokens").

### Local testing

`npm test` runs the handlers end to end in Node against `node:sqlite` (`scripts/tests/d1-shim.ts`), with
no wrangler. With wrangler available, `npm run build`, `npx tsx scripts/build-answer-keys.ts`, write a
`wrangler.toml`, then `npx wrangler d1 migrations apply geofusion --local` and
`npx wrangler pages dev dist --port 4410`.

### The public boards

Hidden since 11 December 2026, until there are enough players: scores are posted to leagues only, and
`/api/board/*` answers 404. One date, `PUBLIC_BOARDS_FROM` in `src/api/contract.ts`, opens them for the app
and the server together. To open them:

1. Check there are players enough: "Dailies finished" in the reports. WM's yardstick is about 40 people
   finishing the same Daily, each day for two weeks, World and 中国 counted apart.
2. Set `PUBLIC_BOARDS_FROM` to a **coming Monday**, and deploy before it. Scores from before that Monday were
   posted to leagues only, and stay off the public boards for good.
3. In the same change, as more people will see names and scores: raise `BETA_TERMS_VERSION`, add to
   `TERMS_CHANGES`, and update `TERMS_DATE`, so testers are asked again. The other words change by themselves
   (`boardWords` in `src/beta/text.ts`).
4. Bring back the browser tests for posting to a public board and for the Boards screen (`e2e/beta.spec.ts`,
   before the change that hid them).
5. Give a league's page and the boards a way to report a name (WM, 24 Dec 2026: left out until now, as a league's
   members all hold its code). The server has taken reports since the start (`POST /api/report-name`); no screen
   sends one. Offer only names a player chose, since a made-up one can't need reporting; let the reporter say why;
   and give the reports site buttons to keep or replace a name, in place of the commands below. The data
   policy's full list (`src/beta/kept.ts`) must then say "A player name you report", and the unit test that keeps
   `reportName` out of every screen (in `scripts/tests/api.test.ts`) must change with it.

### Reading feedback and reported mistakes

A tester can write feedback in Settings, and report a mistake in a question from an answer's window after a round
(`server/api/feedback.ts`, tables `feedback` and `question_reports`). The reports site lists both on its Feedback
page, and says on Overview how many came in the last 7 days; a question's reports can be deleted there once its
mistake has been put right (`reports/README.md`). From the command line:

```bash
npx wrangler d1 execute geofusion --remote --command "SELECT at, player_id, text FROM feedback ORDER BY at DESC LIMIT 50"
npx wrangler d1 execute geofusion --remote --command "SELECT mode, scope, place, asking, COUNT(*) AS testers, group_concat(NULLIF(note, ''), ' | ') AS notes FROM question_reports GROUP BY mode, scope, place, asking ORDER BY testers DESC"
```

### Reviewing reported names

A reported own name shows as a made-up stand-in on boards until reviewed:

```bash
npx wrangler d1 execute geofusion --remote --command "SELECT p.id, p.name, COUNT(*) AS reports FROM name_reports r JOIN players p ON p.id = r.player_id WHERE p.reported = 1 GROUP BY p.id"
# Keep the name:   UPDATE players SET reported = 0 WHERE id = '<id>'
# Replace it:      UPDATE players SET name = '<a made-up name>', name_kind = 'madeup', reported = 0 WHERE id = '<id>'
```
