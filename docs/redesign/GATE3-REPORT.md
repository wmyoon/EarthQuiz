# Gate 3 report: Phase 3 playtest → critic → fix loop

**Result: PASS.** Critic round 6 found no P0 or P1 issues. The branch is `phase3/gate3`, stacked on Phase 3 PR 3g (#26).

## Method

The method was the same as Gates 1 and 2. Each round, a **fresh, independent critic agent** started with no memory of earlier rounds, only the brief and a list of the claimed fixes to try to break. It:

- served the production build (`vite preview`) and played every mode in both scopes with Playwright;
- tested at 1280×900, 1366×657 (a common laptop), 390×844 and 375×667, in light and dark mode, with reduced motion and with WebGL off; it also simulated the on-screen keyboard (visualViewport) and pinch-zoom;
- measured phone layouts: scrolling needed to reach the main action, empty space, overlap, and anything that moves when feedback appears (WM's comments 1–3);
- ran axe (WCAG 2.2 A/AA tags) on every state it reached, and measured non-text contrast of map highlights and edges by pixels;
- **simulated knowledge-free strategies** against the real engines and data with tsx (position, size, name length, odd one out, mashing one key, quitting bad rounds), and searched the DOM, accessibility tree, URL and storage for answer leaks before each pick;
- checked that Silhouette never names or reveals a neighbour or context land, and that its text clues are accurate.

Critics were told not to change the repository. Severity was rated as in Gate 2:

- **P0:** broken core flow, unfair or wrong scoring, answer leak, data loss, neutrality violation, or a third-party request.
- **P1:** a significant usability or accessibility failure, misleading information, a dead end, wrong progress a player would notice, a scoring edge a player could plausibly use, or a phone layout that clearly fails WM's comments 1–3.
- **P2:** minor.

I fixed every P0 and P1, and most P2s, adding a regression test where one could be written, and ran the full suites before starting the next round.

| Round | P0 | P1 | P2 | Verdict |
| --- | ---: | ---: | ---: | --- |
| 1 | 0 | 7 | 7 | FAIL |
| 2 | 0 | 4 | 1 | FAIL |
| 3 | 0 | 3 | 4 | FAIL |
| 4 | 0 | 2 | 4 | FAIL |
| 5 | 0 | 1 | 2 | FAIL |
| **6** | **0** | **0** | **3** | **PASS** |

Two of round 6's P2s were fixed afterwards: pinch-zoom no longer switches Silhouette into its keyboard layout, and a Chinese name in Spot it's options no longer breaks between its characters.

## What changed, by theme

### Fairness: no score without knowledge

- **Spot it XP** took three rounds (R1 → R4).
  - The first version paid for every right pick, so mashing one key earned XP.
  - A per-round guess correction still paid for luck, because each round was floored at zero. Mashing three-question South America rounds earned about 405 XP a minute.
  - Then quitting bad rounds kept only the lucky ones.
  - The final design keeps a **running balance per scope on the device**: +1 for a right pick, −½ for a wrong one. Each pick settles the moment it is made, so leaving a round can't undo it. XP is paid only when the balance passes its best so far, and it is never more than 50 below its best. XP a pick earns waits and is paid at the next finished round, so leaving a good round loses nothing. Resetting progress keeps the balance, since XP isn't reset.
  - In simulation, guessing now earns about nothing over time; a player who knows 70% earns about 92% of the old rate.
- **Spot it's map text named the region** (R4). One China region is "Hong Kong, Macau and Taiwan", and some World regions are place names too. A strategy using it scored about 31% against 25% chance. The text now gives only position and size.
- **Spot it region rounds** (R1, R2): the four and the answer now come only from the chosen region. Rounds are sized min(10, places ÷ 4). A region that is unknown or too small plays the whole world, and China always plays all of China.
- Re-checked every round:
  - Spot it: every position, size, name-length and odd-one-out cue lands at 24.5–25.5%.
  - Bigger or Smaller: no pair at 5× or more; the carried place wins about 51%.

### Phone layouts (WM's comments 1–3)

- **Spot it** (R1, R2, R3, R5):
  - The map draws to the exact shape of its box, so sea and land reach every edge, with no letterbox bands or false straight coasts. On phones it takes all the spare height; on wide screens it is never wider than 2.2:1, so China always fits whole.
  - The feedback lies over the map, so the four names never move.
  - The right/wrong state is an inset edge, so no name rewraps after a pick.
  - Places too small to see get a ring. That now includes scattered archipelagos like Tuvalu and Kiribati, which were invisible though wide.
- **Silhouette** (R1, R3, R4):
  - The outline takes whatever height the clues and the guess box leave.
  - While the on-screen keyboard is up (detected from visualViewport, not from focus, and not when pinch-zoomed), the guess box becomes one row and the outline shrinks. The outline and clues stay in view above it, and anything covered can scroll into view.
- **Bigger or Smaller** stacks its two cards on phones, so the outlines are large (R2).
- **Characters** (R1, R2): on portrait phones the China frame grows taller and the prompt is bigger. China is never cropped, and the map no longer moves when feedback appears.
- **Pinpoint's globe** fits 375×667 with Submit in view, and its help folds away on phones (R1).

### Play screen

- The hero globe turns to the chosen region on first load and spins when nothing is chosen (R1).
- The region caption says which games use the region (R1).

### Accessibility and contrast

- Map highlights carry an edge colour, so the target reaches 3:1 against sea, land and context land in light and dark (R1).
- A wrong pick's edge uses the claret band colour; its ink twin was invisible on the card (R5).
- Focus moves to Next after a pick and back to the first option on the next question (R1).
- Recognition answers (Spot it) stay out of progress averages and Passport stamps (R1).

### Wording

- The Spot it intro explains how the four are chosen and how XP works. The results say how many right picks in a row will start earning XP again when the balance is behind (R1, R3, R4).
- Silhouette: a neighbour that surrounds the place (Italy around San Marino, South Africa around Lesotho) reads "all around" instead of a misleading compass point (R3).

### Housekeeping

- Three stray duplicate files committed by accident in 3c (`… 2.tsx`, `shell 2.css`) were removed.

## Decisions for WM

These change Phase 3 as planned:

1. **Spot it XP uses a running balance**, with wrong picks at −½ rather than a neutral −⅓. At −⅓, guessing still drifts upward slowly through lucky streaks; −½ makes it drift down. Real learners lose little (70% right earns 41 instead of 45 XP per round of 3). **WM kept −½ (6 Dec 2026).**
2. **Spot it China always plays all of China.** China's regions are too small for fair fours, and the intro says so.
3. **Spot it's map text gives no region**, only position and size.
4. **Map data (R1-12, not changed):** the Botswana–Zambia land border (the Kazungula quadripoint) has no edge in the neighbour graph, so Silhouette treats them as not bordering. That is a data question for you. **WM chose to add it (6 Dec 2026):** it is a hand-added, sourced land edge in `scripts/build-globe-data.mjs`.

## Known P2s left

- **Landscape phones (844×390):** several modes put the main action below the fold. This is for a later landscape pass.
- **Classic and Pinpoint at 1280×900** put Submit below the fold; this was true before Phase 3.
- **Play at 375×667:** the Passport tile is below the fold (R1-14).
- **Spot it on laptops** leaves some height unused below the card (R6-3).
- **Spot it** doesn't resume a round after a refresh; picks already made are counted.
- **China maps** (Characters, Spot it China) show sea where Mongolia, Russia and India are. This was so before Phase 3; those maps carry only China's data (R3-7).
- **Taiwan** is in the China pool, following WM's decision to keep the map data's de facto lines.
- The on-screen keyboard and pinch-zoom were **simulated**, not tested on a real iPhone or Android phone.

## Tests

- Unit: 77 tests. New ones cover the Spot it map's land/sea check for every World target, region rounds, and the XP balance against mashing in short rounds. The Silhouette clue check now covers enclaves.
- Browser: 100 e2e tests at desktop, phone and no-WebGL. New Gate 3 tests check:
  - phone rounds fit at 375×667, and the Characters map stays put after a miss;
  - region rounds name their region while the map text names none;
  - a pick counts the moment it is made;
  - the Spot it map is as wide as the names, and a pick changes no button size.
- Every round ran the full suites before the next critic started.
