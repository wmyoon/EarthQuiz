# Gate 2 report: Phase 2 playtest → critic → fix loop

> **Later change (5 Dec 2026, Phase 3a):** at WM's request, Hot & Cold (2d) was removed and Sprint (2e) was parked: its screen is kept on the git tag `sprint-parked`, and its engine stays in the repo. Old links land on Home. This document is kept as the record of Phase 2. See `PHASE3-PLAN.md`.

**Result: PASS.** Critic round 15 found no P0 or P1 issues. The branch is `phase2/gate2`, stacked on Phase 2 PR 2g (#17).

## Method

The method was the same as Gate 1's. Each round, a **fresh, independent critic agent** started with no memory of earlier rounds, only a list of the claimed fixes to try to break. It:

- read the code, the brief and the plans;
- served the production build (`vite preview`);
- played every mode in both scopes with Playwright, at desktop 1280 px and phone 390 px, in light and dark mode, with reduced motion and with WebGL off;
- ran axe (WCAG 2.2 A/AA tags) on every state it reached;
- measured non-text contrast (map pins, outlines, highlights) by pixels, since axe doesn't check SVG.

From round 4 on, critics also **simulated knowledge-free strategies** against the real engines and data with tsx, for example "always pick the place you've seen" or "pick the shorter name". Critics also faked the clock around 00:00 UTC and attacked cross-tab play by duplicating tabs, evicting storage and replaying reveals.

Critics were told not to change the repository. Each finding was rated:

- **P0:** broken core flow, unfair or wrong scoring, answer leak, data loss, neutrality violation, or a third-party request.
- **P1:** a significant usability or accessibility failure, misleading information, a dead end, a wrong streak or progress a player would notice, or a scoring edge a player could plausibly use.
- **P2:** minor. That includes graphical cues whose information is also given in text.

I fixed every P0 and P1, and most P2s, adding a regression test for each, before starting the next round.

| Round | P0 | P1 | P2 | Verdict |
| --- | ---: | ---: | ---: | --- |
| 1 | 0 | 3 | 7 | FAIL |
| 2 | 0 | 3 | 3 | FAIL |
| 3 | 0 | 2 | 6 | FAIL |
| 4 | 0 | 1 | 4 | FAIL |
| 5 | 0 | 2 | 2 | FAIL |
| 6 | 0 | 2 | 4 | FAIL |
| 7 | 1 | 2 | 3 | FAIL |
| 8 | 1 | 2 | 3 | FAIL |
| 9 | 0 | 2 | 1 | FAIL |
| 10 | 0 | 2 | 0 | FAIL |
| 11 | 0 | 1 | 3 | FAIL |
| 12 | 0 | 3 | 3 | FAIL |
| 13 | 0 | 2 | 2 | FAIL |
| 14 | 0 | 2 | 2 | FAIL |
| **15** | **0** | **0** | **3** | **PASS** |

Round 15's three P2s (focus-ring clipping, the answer highlight's edge in dark mode, and the 3D pin halo's width) were fixed afterwards too.

## What changed, by theme

### Fairness: no score without knowledge

- **Bigger or Smaller** took the most rounds (R5 → R12). Each fix balanced one cue and the next critic found another. The cues were the carried-over winner (74% win), the metric history, the outlines' detail and corners, name length overall, then name length per length pair. The final design:
  - **Names only before the answer** (outlines afterwards, at true relative scale).
  - **A per-cell construction.** Fair pairs are grouped by everything visible before answering: the English and short Chinese name lengths, or the opponent's when there's a carry. A cell is picked with weight min(wins, losses), then a coin picks the outcome.
  - So within every cell, for every metric, the carried place or the shorter name wins exactly half the time. 40,000-pair chain simulations per scope are in the unit tests.
  - A carried place that can't go either way starts a fresh pair, and it never comes back straight away.
- **Characters** (R4 → R5): multiple choice for the 简称 could always be gamed with the 23-character inventory. It is now **ten map questions**. Five give only a sourced 简称 ("Find the place whose 简称 is 黔"), five give the Chinese name, scored 5,000 / 2,500 / 0. Misses are named in English only (R9).
- **Hot & Cold**: only a first-guess find counts as "knew it" (R2).
- **Sprint**: XP counts places found less misses, since each miss names what was clicked (R8).

### Neutrality and map clicks

- **Sprint and Characters clicks** (R6 → R8): a 30 km coast allowance makes small islands clickable. It applies only after exact land is checked (any quiz place, then context land), and only when the place is the nearest land of any kind. So Palestine, Gibraltar, Northern Cyprus and the waters next to them are never named as, or credited to, a neighbour. This was a **P0 in rounds 7 and 8**.
- **The date line** (R3): Sprint leaves out places across it from the rest of their region (Samoa and French Polynesia in Oceania), and frames each region on its core.
- **Sprint**: places under 1,000 km² are left out (Macau too in Characters), since they can't be clicked fairly.

### One game across tabs

- **Duplicated tabs** (R9, R10, R12, R13): a duplicated tab copied the saved round, so an answer revealed in one copy could be scored in the other.
  - Every mode now has a run id and shares its state across tabs (`src/store/sharedRun.ts`; Classic, Pinpoint and Review merge forward like the Daily). A tab adopts the newest state before acting.
  - Finished runs are marked. Storage drops finished runs first and keeps runs in progress, so nothing is lost to other games.
  - A round ended elsewhere explains itself.
- **Review** started before UTC midnight counts for its start day (R2).

### Accessibility

- **Announcements:** Silhouette clues (R1) and the last outline's reveal (R5); Bigger results; no double announcements.
- **Focus:** Sprint, Characters and Bigger focus handling. Keyboard map play (R3): zoom on the pin, the view follows it, positions to 0.1°.
- **Dark mode** (R11 → R15):
  - Theme tokens replaced every hard-coded light colour: the Chinese-name card, the outline panel and the study tables.
  - The pin has dark and light halos (flat map and 3D globe).
  - The map focus ring sits on its frame.
  - Found places, stamps, highlights and painted places all meet 3:1.
- **Layout:** the Sprint map fits the screen, with a sticky target and clock bar (R1); the study tables are focusable scroll regions.

### Data and wording

- **Anhui** moved to the Central region, following the NBS four-region scheme the labels use (R4).
- **Learn** size comparisons no longer jump ("about 60% larger", not "about twice"; R5, R6).
- **Silhouette** measures between label points; the World `centroid` field holds capitals (R3).
- **Unknown names** read "isn't one of the places in this quiz", not "isn't a country" (R1).

## Decisions for WM

These change Phase 2 as first built. Each is recorded in `docs/redesign/PHASE2-PLAN.md`:

1. **Characters is map-only.** There is no multiple choice; five questions give the 简称 alone. Places without a sourced 简称 are asked by name.
2. **Bigger or Smaller shows names only before the answer.** Outlines come after.
3. **Anhui is in the Central region.** Hong Kong, Macau and Taiwan keep their own group.
4. **Sprint leaves out:**
   - places under 1,000 km² (Macau in China);
   - places across the date line from the rest of their region (Samoa and French Polynesia in Oceania).
5. **Medals** count the last 10 answers in a region; the plan said "last 10 rounds".

## Known P2s left

- **Hong Kong** is a few pixels across on a phone in Characters. Zoom on the pin and the 30 km allowance help.
- **Bigger or Smaller, China:** a few letter patterns in the 34 names (vowel count, first letter) correlate weakly with the answer, at 52–55%. They come from the names, not the engine.
- **Map data:** Somaliland's context shape lies inside Somalia. This follows WM's decision to keep the de facto map lines.

## Tests

- Unit: 71 tests, including the fairness simulations, the click rules, shared-run eviction and the Review midnight rule.
- Browser: 84 e2e tests at desktop, phone and no-WebGL, including duplicated-tab attacks, dark-mode axe checks and focus-ring and pin checks.
- Every round ran the full suites before the next critic started.
