# EarthQuiz

Live at **https://earthquiz.org** (formerly Geofusion, on `geofusion.pages.dev`; the Cloudflare project and
database names, storage keys and Daily seeds keep the old name on purpose: docs/RENAME-EARTHQUIZ.md).


A geography quiz for the browser: World countries and China's provinces (PRC ADM1), on a 3D globe
(with a flat-map fallback) or equal-area maps. Static site, no accounts: progress stays in the browser
(`localStorage`, key `geofusion-v3`), and the app makes no third-party requests.

## Scopes

- **World**: countries and territories.
- **China** (中国): provinces, autonomous regions, municipalities and SARs.

The scope switch in the top bar changes every screen at once.

## Modes

- **Classic**: one question of each kind: outline, location, capital, population and area (five),
  plus Chinese name for China (six). Resumes after a refresh.
- **Daily**: one shared puzzle per scope per UTC day, one attempt, with a spoiler-free share card.
- **Pinpoint**: drop a pin on the named place; Easy/Medium/Hard tiers and region filters.
- **Name It**: a place is highlighted; pick its name from four.
- **Silhouette**: name the outline in six guesses, with distance and direction clues.
- **Bigger or Smaller**: pick the bigger of two places; the chain runs until the first miss.
- **Characters** (China only): read the Chinese name or its 简称 and find the place on the map.
- **Review**: spaced repetition (FSRS), one card per place and question type; on Home when cards are due.

Around the games: **Learn** (a page per place, and sortable **Tables**), **Passport** (stamps and
regional medals), and **Results** (play history, level, XP and streak). Progress can be exported to
a file and imported again from the Classic page.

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
npm test             # unit tests (scripts/run-tests.ts): scoring, engines, store, router
npm run test:e2e     # Playwright: builds, serves on port 4173, runs e2e/ on desktop, phone and no-WebGL
```

The first e2e run needs browsers: `npx playwright install chromium`.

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

- `public/data/country-registry.json` (full resolution, ~44 MB)
- `public/data/prc-province-registry.json` (full resolution, ~11 MB)
- `public/data/*.min.json` (simplified for the browser, ~1.9 MB total; regenerate with `npm run build:data:min`)

Simplification is topology-preserving: shared borders are split into arcs and each arc is simplified once,
so neighbours keep identical borders (no gaps or overlaps). Tolerance is ~2.5 km (World) / 0.8 km (China),
tighter for small shapes; any self-intersection is refined away; island states keep all their islands.

Maps are drawn in proper projections, never raw longitude/latitude: Equal Earth (World), Albers equal-area
conic 25°N/47°N, 105°E (China), and Lambert azimuthal equal-area centred on each shape (outline previews).

The app loads the `.min.json` files (the full-resolution files are only tried in dev). The selected scope
loads first; the other is fetched in the background.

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

Monaco's boundary comes from geoBoundaries (derived from OpenStreetMap, © OpenStreetMap contributors,
ODbL 1.0) because Natural Earth's polygon is 19 km² and covers parts of France;
`scripts/replace-monaco-boundary.mjs` swaps it in and returns that land to France. Norway's outline
question shows the mainland only (`outlineFrame` in `world-aliases.ts`); the map keeps Svalbard.

## Scoring rules

All rules are pure functions in `src/engine/scoring.ts`, covered by `npm test`. Every question is worth up to
**5,000** points (a five-question round 25,000).

- **Location:** 5,000 anywhere inside the border; otherwise `round(5000 × e^(−10·d/D))`, where `d` is the
  distance to the border in km and `D` the diagonal of the scope's bounding box, computed from the data
  (World ≈ 15,518 km, China ≈ 6,508 km). "Knew it" (for spaced repetition) needs the pin inside or within 1%
  of `D`.
- **Estimates (population, area):** a smooth, monotone curve on the symmetric ratio
  `max(guess / true, true / guess)`, so half and double score the same: ×1.1 → 5,000, ×1.25 → 3,750,
  ×1.5 → 2,500, ×2 → 1,500, ×3 → 500, ×4 → 0.
- **Names (outline, capital):** exact or alias match 5,000; close spellings get partial credit (outline 3,500
  / 2,000, capital 4,000 / 2,500); another place's exact name (e.g. Hebei for Hubei) scores 0.
- **Hints** cost 750 (15% of 5,000).
- **XP** = round score ÷ 100; each level needs 15% more XP than the last.

## Deploy (Cloudflare Pages)

This repo includes `.github/workflows/deploy.yml`, which runs the tests, builds the simplified registries and
deploys `dist/` to Cloudflare Pages on every push to `master`. The full-resolution registries are not shipped.

Required GitHub repository secrets:

1. `CLOUDFLARE_API_TOKEN`
2. `CLOUDFLARE_ACCOUNT_ID`

Token scope should include Cloudflare Pages edit permissions for the target account.

## Releasing

1. **Pull request → preview.** Each pull request from this repository is built (`VITE_STAGE=preview`) and
   deployed to `https://pr-<number>.geofusion.pages.dev`. A comment on the pull request gives the address,
   commit and time. The preview carries a "PR #n" badge in the top bar and is not indexed by search engines.
   It is deleted when the pull request closes (merged or not).
2. **Merge into `staging`.** `.github/workflows/deploy-staging.yml` deploys it to
   `https://staging.geofusion.pages.dev` (with a "Staging" badge) and runs the `@smoke` tests there
   (`e2e/smoke.spec.ts`).
3. **Test by hand** on the staging address.
4. **Merge `staging` into `master`** for production.

Previews and staging sit behind Cloudflare Access (Pages → Settings → access policy for preview
deployments). Nothing is deployed to them until the repository variable `PREVIEWS_ENABLED` is `true`.
The smoke tests reach staging with an Access service token in the secrets `CF_ACCESS_CLIENT_ID` and
`CF_ACCESS_CLIENT_SECRET`; without them the smoke job is skipped.

To check the badge locally: `npx playwright test --project=stage-build` (a preview build of "PR #123").
