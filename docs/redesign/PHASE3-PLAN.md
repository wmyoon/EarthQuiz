# Phase 3 plan: phone-first Play | Learn, globe navigation, mode changes

Source: WM's ten comments of 5 Dec 2026. Each comment went to its own analyst, who read the code and measured the live site with Playwright at 390×844 and 360×740. Nothing in the repo was changed during the analysis. This document combines their findings into one plan.

## What we measured

| Screen (390×844) | Today | Problem |
| --- | --- | --- |
| Home, World / China | 3,234 / 3,649 px (3.8 / 4.3 screens) | 9 of 12 controls are below the fold; the Passport link is 65×17 px |
| Header during a round | 206–234 px | A quarter of the screen: back link, h1 and stat boxes |
| Map question | Submit at 875–923 px | The globe is ~190 px across; the controls wrap onto 2 rows; help text takes 61–81 px |
| Answer feedback | Next at 873–1,123 px | Scrolling after every answer |
| Daily summary | Share text cut off | Copy is below the fold, under the per-round list and XP |
| Silhouette | Fits until the first wrong guess | After 3 guesses, or with the keyboard up, the input is below the fold |
| Learn | Place details at y=841 | A tap looks like it did nothing; the A–Z list is 13 screens long |
| Mode intros | 300–388 px header | Repeats the scope switch, the stats and the Home card text |

Already one screen: Bigger or Smaller and Characters (both slightly over at 360×740).

## Decisions taken from the comments

1. **Top-level navigation is Play | Learn** (#9), at the **top** on every screen size (#1, #9). The analysts split on this: a bottom tab bar is the common phone pattern, but WM said "top nav", and the globe and the iOS home indicator need the bottom edge. See question 1 for WM.
   - Built as `<nav aria-label="Main">` with two links and `aria-current="page"`, not `role="tablist"`. Each tab is a URL, so Back, sharing and reload keep working.
   - There is **one World/中国 switch, in the header**, and the copies in Home, Learn and the mode intros are removed. Switching scope keeps the current tab.
   - The nav is hidden during a round, which shows one compact row instead: back · Q2/5 · score · Quit.
2. **Play** (`#/`, `#/china`; the URLs don't change) has these modes:
   - Today's Daily, first in the list
   - Classic
   - Pinpoint
   - Silhouette
   - Bigger or Smaller
   - **Spot it** (new, #10)
   - Review, shown only when places are due
   - Characters, China only
3. **Learn** has three parts:
   - **Explore the globe:** the default view, `#/learn/{scope}`.
   - **Study tables:** `#/learn/{scope}/tables`. These are moved out of the China Classic intro, and World gets its own.
   - **Passport:** `#/passport/{scope}` still works.
4. **The globe becomes the Play screen's navigator** (#2), with a fixed-size stage of about 42% of the screen height.
   - Tapping land picks that place's continent, or its region in China. The globe turns to it and the matching **region chip** lights up. Pinpoint and Spot it then play that region.
   - In Learn, a tap opens that place's page.
   - The chips are ordinary buttons, so the globe is only ever a shortcut. That keeps keyboard and screen-reader use equal, with no dragging needed (WCAG 2.5.7).
   - The China scope uses the world globe framed on China, and never draws province lines on it, for neutrality.
   - Rendering pauses when idle or the tab is hidden, and pixel ratio is capped at 2. There's no new download; the 3D chunk is already loaded today.
5. **No scrolling on phone** (#1, #3). Play fits a 375×667 phone. In every mode, the question, the answer controls and Next are visible together without scrolling.
   - Every round uses one **round frame**: a 52 px header row, then the prompt, then the map filling the rest of the screen, with a sticky action/feedback bar at the bottom.
   - Explanations move behind "How to play" and "How scored" disclosures.
   - Progress panels are hidden during a round.
   - Accessibility guardrail: the frame uses `min-height`, never `overflow: hidden`. At 200% text size, or with the keyboard up, the page may scroll rather than clip.
6. **Bigger or Smaller** (#4):
   - The question alternates between "bigger" and "smaller", and **the place you pick stays on**, for at most 3 pairs in a row.
   - Pairs are drawn within a size-ratio band that narrows as the chain grows, from 5× down to 2.5×, and are never closer than 1.2×.
   - Simulated: pairs 5× or more apart fall from 42% to 1% (World), and from 25% to 6% in China, which has only 34 places to pair. Pairs with a top-10 place fall from 31% to 6%.
   - Every knowledge-free strategy stays at 50 ±1.2%.
7. **Hot & Cold is removed** (#5).
   - Its 3D globe file is kept and renamed `PaintedGlobe3D`, because Passport uses it.
   - Stamps, XP and medals are unaffected, since stamps count question types and not modes.
   - Old links redirect to Play in the same scope.
8. **Sprint is parked** (#6).
   - The route, Home card, CSS and e2e tests go, and the commit before removal is tagged `sprint-parked`. The engine and its unit tests stay, so they can't drift out of date.
   - Characters still uses the shared map-click code, so that code stays.
   - Old links redirect.
   - Enhancements to seed its return:
     - small and date-line places;
     - phone tap precision;
     - scoring;
     - progression (it earns no stamps, medals or reviews);
     - a resumable run.
9. **Daily stays exactly as it is** (#7): routes, seed, share text, 5 rounds, one attempt, UTC rollover and storage keys. It moves to the top of Play with its three states (play, resume, done), and its summary shows Share before the per-round list.
10. **Silhouette stays** (#8), with a new clue from WM (5 Dec): **each wrong guess reveals one more neighbour's outline.**
    - **Which neighbour:**
      - Land neighbours come from the border graph we already have (`*-graph.json`, land edges only). The order is the shortest shared border first, so each clue is stronger than the last.
      - **Islands**, with no land neighbour, get the nearest place first, then the next nearest.
      - A place that runs out of land neighbours carries on with the nearest places it doesn't touch. For example, Portugal: Spain, then Morocco.
      - Distance is measured edge to edge between outlines. It's worked out when the data is built and stored as a short `nearest` list in `*-facts.json`, so nothing heavy runs in the browser.
    - **How it's drawn:**
      - The mystery outline and the revealed neighbours share one frame, at true scale and true position. The mystery place stays highlighted.
      - **Outline only, never named** (WM, 5 Dec). Working out which neighbour it is, is part of the puzzle.
      - The text alternative gives the same clue without the name, so no one gets more or less than the picture shows. It's said in the announcement and kept in a list under the picture, for example "Neighbour 2: to the north-east, about 3 times the size, shares a border" (or "nearest across the sea" for islands).
      - Neighbours have no name in the page either: no title, label or id.
      - The frame zooms out as neighbours are added. A huge neighbour (Russia next to Estonia) is clipped to the frame.
    - **Neutrality:**
      - Context land (disputed or not in the quiz) is never revealed or named. It's skipped, exactly as the border graph already does.
      - Borders are the map data's de facto lines.
      - China works the same way with its own graph. Hainan and Taiwan are islands, so their nearest place is shown; Hong Kong borders Guangdong.
    - **The other rules don't change:** six guesses, 5,000 minus 800 for each extra guess, and only a first-guess solve counts as "knew it". The distance, direction and proximity clue for each wrong guess stays.
    - **Layout:**
      - The header is one line.
      - Past guesses show as compact chips, and the full table remains for screen readers.
      - The guess box is pinned at the bottom and stays above the keyboard (`visualViewport`), and the outline shrinks while typing.
11. **Spot it, the new four-option game** (#10): a map highlights one place and you pick its name from four, 10 questions (World) or 8 (China), scoring 5,000 or 0.
    - **Fairness by construction** (simulated over about 70k questions per cell):
      - World draws distractors from a window of 8 places of similar size in the same region, at a random offset, and no place appears twice in a round.
      - China builds the four first (a place plus 3 of its nearest neighbours), then picks the answer among them.
      - Every knowledge-free strategy (position, repeats, name length, biggest, middle-sized, most central, odd one out) stays at 25 ±1%.
      - The obvious designs leaked badly: up to 43% for "most central" and 36% for "middle-sized".
    - **XP (changed in Gate 3; WM confirmed −½ on 6 Dec 2026):** a running balance per scope on the device, +1 for a right pick and −½ for a wrong one, settled at each pick. XP is paid only when the balance passes its best, and the balance never sinks more than 50 below its best. Guessing earns about nothing; see `GATE3-REPORT.md`.
    - **China plays all of China** (its regions are too small for fair fours); a World region plays only its own places.
    - **Recognition is weaker evidence than recall.** A right pick counts as Good at most in Review, never Easy, and never earns a Passport stamp, so a lucky guess can't stamp a place.
    - A capital-city version was tested too. World is fair only with a letter guard (Mexico City and Tunis give themselves away), and China can't be made fair. It's left for later.

## PR sequence

Each PR ships with 1280 px and 390 px screenshots and passes the unit, e2e and axe tests, plus the new checks below.

| PR | Scope | Main files |
| --- | --- | --- |
| 3a | Remove Hot & Cold; park Sprint (tag, redirects); rename `HotColdGlobe3D` → `PaintedGlobe3D` | router.ts, Root.tsx, Home.tsx, styles.css, scoring.ts, tests |
| 3b | App shell: Play \| Learn nav, one scope switch, skip link, viewport meta (`viewport-fit=cover`, `interactive-widget=resizes-content`); Learn sub-nav (Explore \| Tables \| Passport); study tables moved into Learn | new `ui/AppShell.tsx`, `screens/StudyTables.tsx`; router.ts, Learn.tsx, App.tsx |
| 3c | Play screen: globe stage + region chips + Daily first + mode tiles; long text moves to the mode intros | Home.tsx, home.css, HeroGlobe(3D).tsx, `lib/projection.ts` (inverse orthographic) |
| 3d | Round frame for Classic, Daily, Pinpoint and Review: compact header, full-height map, one-row globe controls, sticky feedback with Next, Share first on the summary, trimmed intros | App.tsx, styles.css, Globe3D.tsx |
| 3e | Round frame for Silhouette (chips, pinned guess box, keyboard), Bigger, Characters; Learn details under the map and the A–Z list as a search sheet; Passport | the screens, styles.css |
| 3e′ | Silhouette neighbour clues (as built: the nearest places are computed in the browser, coast to coast, from the registry shapes, so the data files didn't change); `revealedNeighbours(target, wrongGuesses)` in `engine/silhouette.ts`; one shared frame in `OutlinePreview`; unnamed text clues (direction, relative size, border or sea) in the list and announcements | build-globe-data.mjs, silhouette.ts, Silhouette.tsx, OutlinePreview.tsx, tests |
| 3f | Bigger or Smaller redesign (alternating question, stay cap, ratio band) with a new best-chain record | bigger.ts, Bigger.tsx, tests |
| 3g | Spot it: `engine/choice.ts`, `screens/Choice.tsx`, `#/choice/{scope}`, the recognition flag in srs/passport | new files, types.ts, srs.ts, passport.ts |
| Gate 3 | Fresh-critic playtest loop, as in Gates 1 and 2 | `GATE3-REPORT.md` |

### New tests that hold the line

- At 390×844 and 375×667: Play, every mode's question, and the feedback state show their controls with no vertical scroll.
- Silhouette after 3 guesses, and at 390×500 with the input focused: the outline, input and Guess button are all in view.
- Daily: the Play tab shows it above the fold. Phone midnight rollover. The share text's URL.
- Every old link, including `#/hotcold/china` and `#/sprint/...`, lands where expected.
- Bigger and Spot it: knowledge-free strategy simulations in the unit tests (50 ±1.5 and 25 ±2), plus a uniform answer position.
- Spot it: no place name is in the page before the pick.
- Silhouette: each wrong guess reveals exactly one more neighbour, in the order above. Islands start with their nearest place. Context land is never revealed. Revealed neighbours have no name anywhere in the page.
