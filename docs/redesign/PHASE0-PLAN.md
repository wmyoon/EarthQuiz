# Geofusion redesign: Phase 0 plan

Status: **Gate 0 in progress.** Decided 30 Nov 2026: D1 identity **B**; D2 **UTC midnight**; D5 **stricter "knew it"**; D6 **4 regions + SARs & Taiwan**; D7 follows from B; D9 **WM installs `gh`**. D3, D4, D8 take the recommendation as default unless WM overrules. Nothing in `src/` has changed.

Companion file: [identity-mockups.html](identity-mockups.html) (open in a browser): identity A and identity B, each drawn as home, round reveal and match summary.

---

## 1. Baseline (measured 30 Nov 2026, `master` @ a213e98)

| Item | Today |
| --- | --- |
| Stack | React **19.2** (the spec says 18), TypeScript 5.8, Vite 7, no runtime deps beyond React |
| Tests | `npm test`: 15/15 pass (scoring, aliases, confusion, projections, outline framing) |
| Initial JS | 81 KB gzip (one chunk); CSS 4 KB gzip |
| Data | World `.min.json` **958 KB gzip** (212 quizzable units, 141k points + 45 context-land shapes); China 278 KB gzip (34 units, 38k points) |
| App shape | `App.tsx` 1,438 lines: round building, weighted picking, phase machine, resume, panels and all screens |
| Location score | 100 inside or within 40 km of the border (60 km for areas < 5,000 km²), then linear to 0 at 1,200 km (World) / 400 km (China) |
| Repetition | `historyWeight` in `App.tsx`: ×1.8 if last score < 75, ×0.4 if mastered and seen in the last 4 days |
| Streak | Any completed round on a local calendar day |
| Fonts | Loaded from Google Fonts (a third-party request) |

## 2. Where the spec and the code disagree

1. **React 18 vs 19.** The repo is on React 19. Plan: stay on 19 and check that `react-globe.gl` works with it in the first Phase 1 PR.
2. **213 vs 212 world units.** The shipped data has 212 quizzable countries. The share text and the Passport will use the real count from the data, not a fixed number.
3. **Today's daily marked on the home globe.** A pulsing ring on today's challenge would show where today's answer is. Plan: ring yesterday's answer instead, as in the mock-ups.
4. **First paint vs data size.** On Lighthouse's throttled mobile network (≈1.6 Mbps), downloading the 958 KB world file takes about 5 s, so the 2.5 s budget can't be met while the first screen waits for it. Plan:
   - a coarse globe set (≈20–25k points, quantised arcs, target ≤ 180 KB gzip) built by `simplify-registries.mjs` with the same topology-preserving method;
   - a small facts file (names, capitals, figures, neighbours; about 30 KB);
   - the detailed set fetched in the background, needed only for scoring, zoom and outlines, and loaded before the first submit.
5. **Speed bonus vs the 5,000 ceiling.** A bonus of up to 500 on top of 5,000 breaks "25,000 is perfect". See D3.
6. **Estimate curve beyond ×3.** A smooth curve that is 500 at ×3 and 0 just past it still has a cliff. See D4.
7. **World decay is gentle at country scale.** With D = 15,518 km (World bounding-box diagonal), a pin in the neighbouring country still scores above 4,000. That counts as "Good" for FSRS and qualifies for the speed bonus. See D5.
8. **China's "seven regions".** The data only has four (`East`, `Central`, `West`, `Northeast`). The seven-region grouping also has to place Hong Kong, Macau and Taiwan, which are quizzable in the China scope and non-quizzable context land in the World scope. See D6.
9. **Embedded diagrams missing.** The "target architecture" and "delivery plan" diagrams didn't come through in the brief. §4 and §5 below are my proposal for both.
10. **Streak rule change.** Today any round extends the streak. The spec counts only a Daily or a Review session. Existing streaks carry over unchanged in the migration.

## 3. Decisions needed from WM (Gate 0)

| # | Decision | My recommendation |
| --- | --- | --- |
| **D1** | **Identity: A (brutalist, evolved) or B (paper & serif)** — **Decided: B** | (Recommended A.) It keeps continuity for existing players, inverts cleanly to a dark theme, and suits the arcade modes. B is the better fit if Learn and the Passport are the heart of the app. |
| D2 ✅ UTC midnight | Daily rollover: UTC midnight (spec) or the player's local midnight (Wordle)? | **Decided: UTC midnight** (as the brief). The home screen shows a countdown to the next UTC midnight; streak days also follow the UTC daily number so a Daily always counts for exactly one streak day. |
| D3 (default) | Speed bonus: on top (round max 5,500) or inside the 5,000? | On top, shown as a separate "+speed" line, and only in timed modes. Daily and Classic stay untimed, so 25,000 stays perfect there. |
| D4 (default) | Estimates past ×3: cliff to 0, or taper? | Monotone curve (PCHIP in log-ratio) through the spec's points, tapering 500 → 0 between ×3 and ×4 |
| D5 ✅ stricter | Location: what counts as "knew it" (FSRS Good, speed bonus)? | Keep the spec's decay for the score, but rate FSRS Good only if the pin is inside the target or ≤ 1% of D away (155 km World, 65 km China) |
| D6 ✅ 4 + SARs & Taiwan | China regions: the 7-region scheme (华北, 东北, 华东, 华中, 华南, 西南, 西北) for filters, medals and the Passport, and where HK, Macau and Taiwan sit | Keep the current 4 regions plus a separate "SARs & Taiwan" filter group, so nothing is re-assigned. Taiwan stays as it is now in each scope. |
| D7 ✅ | Fonts: self-host Source Serif 4 and Source Sans 3 (OFL; follows from D1 = B), plus Noto Serif SC for China mode, and drop Google Fonts | Yes; it's needed for the privacy rule anyway |
| D8 (default) | Dev-only test tools: `@playwright/test` and `@axe-core/playwright` as devDependencies; Lighthouse run through `npx` | Yes; none of them ships to players |
| D9 ✅ WM installs gh | PR workflow: `gh` isn't installed on this Mac, and pushes need GitHub credentials | Install `gh` and authenticate, or I push branches and you open the PRs |

### Decisions at Gate 1 (WM, 30 Nov 2026)

- **Disputed territory in the base data:** keep the map data's current (Natural Earth de facto) lines: Crimea, the Golan, western Western Sahara, Kashmir, Aksai Chin, Arunachal and Abkhazia stay as drawn. Context land stays never named.
- **Israel's capital:** accept both Jerusalem and Tel Aviv.

## 4. Target architecture (four layers)

```
src/
  engine/            pure TS, no DOM, all under test
    scoring.ts       5,000-point curves: distance, name, estimate, guess-count, hints, speed
    round.ts         round state machine (idle → asking → revealed → done) as a reducer
    modes/*.ts       per-mode rules: question generation, scoring hooks, end conditions
    daily.ts         seed = hash(scope, dayNumber) → five questions; determinism tests
    picker.ts        familiarity tiers, region filters (moved from App.tsx)
    srs.ts           ts-fsrs wrapper: score → rating, per (unit × question type) cards
    rating.ts        Glicko-2 (phase 3)
    progress.ts      XP/levels, streak + freezes, passport, medals
    codec.ts         share text + duel URL encode/decode
  data/              loaders: facts (eager), globe set (eager), detail set (background), graph
  surfaces/          Surface interface { pick(): Promise<LatLng>; reveal(guess, target, score) }
    Map2D.tsx        refactor of WorldMapPicker (Equal Earth / Albers)
    Globe3D.tsx      react-globe.gl, lazy chunk; crosshair mode; keyboard
    Outline.tsx      existing OutlinePreview (Lambert azimuthal)
  screens/           render + collect input only: Home, Round, Reveal, Summary, Learn, Passport…
  ui/                tokens.css (light/dark, both identities' values), Button, Card, ScoreBadge…
  store/             geofusion-v3 (versioned, migrations from v1/v2, export/import file)
  app/               hash router (#/daily/world/2026-11-30, #/duel/…), mode providers
```

Unchanged and reused: `lib/geo.ts`, `lib/projection.ts`, `lib/strings.ts`, `data/world-aliases.ts`, the data scripts, the "That's Hebei" confusion check, the double-tap guard, and the Enter flow. `quiz.ts`'s evaluators move into `engine/` with their behaviour kept and their scale ×50.

## 5. Delivery: 5 phases, 4 gates

Each phase is one or more PRs against `master`. Each includes screenshots at 1280 px and 390 px.

**Phase 0: plan and identity** (this). → **Gate 0:** WM picks an identity and answers D1–D9.

**Phase 1: foundation and the core loop** (four PRs, in order):
1. *Engine extraction* (branch `phase1/engine-extraction`). Rules out of `App.tsx` into `engine/` (scoring, picker, daily seed); 5,000-point scoring; `geofusion-v3` store with v1/v2 migration and file export/import. The only visible change is the score scale. Also fixes two bugs found on the way: the prime-meridian point-in-shape bug (a pin in Thailand counted as inside Mali; 7 countries affected) and crescent label points (Gansu's label sat in Qinghai). Hash router, tokens and self-hosted fonts move to PR 4, where the identity-B screens arrive.
2. *Data.* Coarse globe set; facts file; border graph `*-graph.json` from shared arcs (plus manual bridge and tunnel edges); neighbours; one sourced fact per place. Re-run the outline audit.
3. *Surfaces.* Surface interface; `Map2D` refactor; lazy `Globe3D` with atmosphere, fly-to, arc and ring; crosshair mode; 2D fallback (no WebGL, low-power device, or reduced motion).
4. *Modes and screens.* Home, Daily (seeded, one attempt, share card), Classic, Pinpoint (three tiers), Learn; XP and levels; streak with freezes.

→ **Gate 1:** playtest → critic → fix loop until no P0 or P1 issues remain; Lighthouse budgets; axe at zero; keyboard-only and screen-reader passes; Playwright on desktop and phone.

**Phase 2: depth** (one PR per mode): Silhouette, Hot & Cold, Sprint, Bigger or Smaller, Characters (China), Review (ts-fsrs replaces `historyWeight`), Passport globe, medals. → **Gate 2:** same checks.

**Phase 3: rivalry:** Route (graph-graded; islands without a land route are excluded), Ghost Duel (run encoded in the URL; ×1.5 and ×2 finale), Glicko-2 rating and divisions (number hidden until 10 games). → **Gate 3:** same checks.

**Phase 4 (optional, needs WM's approval):** Cloudflare Workers + D1 for global leaderboards and weekly leagues.

## 6. Scoring: before and after (location)

Old score ×50, so both columns are on the same 5,000 scale. New = 5000·e^(−10d/D), with D = 15,518 km (World) and 6,508 km (China), both computed from the data's bounding boxes. Inside the border scores 5,000 in both systems.

| Miss d (km) | World old | World new | China old | China new |
| ---: | ---: | ---: | ---: | ---: |
| 25 | 5,000 | 4,920 | 5,000 | 4,812 |
| 50 | 4,950 | 4,841 | 4,850 | 4,630 |
| 100 | 4,750 | 4,688 | 4,150 | 4,288 |
| 250 | 4,100 | 4,256 | 2,100 | 3,405 |
| 500 | 3,000 | 3,623 | 0 | 2,319 |
| 1,000 | 850 | 2,625 | 0 | 1,076 |
| 2,000 | 0 | 1,378 | 0 | 231 |
| 3,000 | 0 | 723 | 0 | 50 |

What changes for the player:
- Big misses now earn something, so the score tells the story of how close you were, not just whether you got it.
- The old 40–60 km grace zone goes away. It isn't needed: a 25 km miss on a micro-state still scores 4,920 (World).
- China gets tighter than the World near the target and more forgiving far away. That is also the reason for D5.

Example from the mock-up, computed with `distanceToGeometryKm`: a pin at Nakhon Ratchasima (Thailand) on the target Laos is 296 km from the border and scores 4,132.

Name questions: the partial tiers ×50 (outline 3,500 / 2,000; capital 4,000 / 2,500). Note that a misspelled capital at 4,000 would count as FSRS "Good"; I'd rate FSRS on exact matches only.

## 7. Risks I'm watching

- **Phone frame rate.** Three.js plus about 25k triangulated points needs testing on a real mid-range Android. Fallback: the 2D map, chosen automatically if the first 2 s of frames average under 30 fps.
- **Lazy-chunk size.** `three` is about 150 KB gzip. It's excluded from the 150 KB initial budget, but it slows the first globe on 4G, so the home screen shows a static SVG globe (like the mock-up) until the chunk arrives.
- **Facts.** Every reveal fact needs a source. Writing about 250 sourced facts is the biggest content task in Phase 1. Places without a fact fall back to computed facts only: neighbours from the graph, and size against a familiar country from the data.
