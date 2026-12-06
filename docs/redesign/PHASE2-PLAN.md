# Phase 2 plan: depth

> **Later change (5 Dec 2026, Phase 3a):** at WM's request, Hot & Cold (2d) was removed and Sprint (2e) was parked: its screen is kept on the git tag `sprint-parked`, and its engine stays in the repo. Old links land on Home. This document is kept as the record of Phase 2. See `PHASE3-PLAN.md`.

Phase 1 (Daily, Classic, Pinpoint, Learn; Gate 1 passed) is merged and live. Phase 2 adds the modes and the long-term progression from the brief, **one mode per PR**, each stacked on the previous one. Every PR includes unit tests, Playwright e2e (desktop 1280, phone 390, keyboard-only), axe, screenshots and Lighthouse, as in Phase 1. Gate 2 runs the same playtest → independent critic → fix loop at the end.

| PR | What | Surface | Notes |
| --- | --- | --- | --- |
| **2a** | **Review + FSRS scheduling** | Any | `ts-fsrs` (MIT; the brief names it). One card per place × question type; score bands map to FSRS ratings (≥ 4,000 Good, a clean 5,000 Easy, 2,000–3,999 Hard, < 2,000 Again; "knew it" caps at Hard). Replaces `historyWeight` in the picker. A Review session (up to 10 due items) extends the day streak, as the brief says. |
| 2b | **Silhouette** | Outline + mini-globe reveal | Name the outline in up to 6 guesses; each wrong guess shows km, a direction arrow and proximity %. 5,000 for a first-guess solve, −800 per extra guess. Daily-able later. |
| 2c | **Bigger or Smaller** | Two outlines at true relative scale | A chain of pairs (population or area) until the first wrong answer. The casual entry point; free-text estimates stay in Classic. |
| 2d | **Hot & Cold** | 3D globe (World), Albers map (China) | Find the mystery place with unlimited guesses; each guess is painted from cold to hot by distance. −150 per extra guess, floor 500. |
| 2e | **Sprint** | 2D map | Click every place in a region as fast as possible; misses add a time penalty. The only timed mode. |
| 2f | **Characters** (China only) | 2D map | Match the Chinese name to the province, then to its one-character abbreviation (粤, 沪, 京). Abbreviations need a sourced list (official short names). |
| 2g | **Passport + medals** | 3D globe | A stamp when a place has been answered strongly in two question types on two different days. Bronze/silver/gold per region from the average of the last 10 rounds. Replaces "Known well n / N". |
| Gate 2 | Playtest → critic → fix | | Until no P0/P1 remains. |

## Decisions already covered by the brief or Phase 1

- **Neutrality** carries over: context land is never asked, never named. Taiwan, Hong Kong and Macau keep their existing treatment, and the Pinpoint-style "Hong Kong, Macau and Taiwan" group is reused for region filters.
- **Daily streak:** a Review session counts, as the brief says. Everything else in the streak stays as in Gate 1 (UTC days, freezes, replay in date order).
- **Data:** no geometry changes are planned in Phase 2. The 2f abbreviations are a new, sourced data file; if a source can't be confirmed for one, that one is left out rather than guessed.

## Decisions (WM, 30 Nov 2026)

- **2f:** a province whose one-character abbreviation can't be sourced is left out of the abbreviation round.
- **Sprint (2e):** personal best per region (leaderboards are Phase 4).
- Work through the PRs without stopping between them.

## 2f sourcing result (1 Dec 2026)

23 of 34 divisions have a one-character 简称 printed on an official government page (list and URLs in
`src/data/china-abbreviations.ts`). Left out, per the decision above: 山西, 内蒙古, 辽宁, 上海, 广东, 重庆,
甘肃, 新疆, 香港, 澳门, 台湾. Most were left out because their official pages refused automated reading or
printed no short name. Each can be added with a source later.

**Update (WM, 1 Dec 2026):** these places were briefly given a short-name step with their short Chinese
name (广东) as the answer. That gave the answer away (the question shows 广东省), so WM chose to go back:
they are asked on the map alone, scored out of 5,000.

## 2g interpretation (1 Dec 2026)

- **Strong answer:** the question's "knew it" (exact answer, or pin inside or within 1% of D) with no hint.
- **Stamp:** two different question types, each answered strongly, on two different UTC days. Stamps stay.
- **Medal:** "last 10 rounds" is read as the last 10 scored answers on places in the region, because a
  round usually spans several regions. Gold needs an average of 4,500+, silver 3,750+, bronze 3,000+.
  Fewer than 10 answers means no medal yet.
- **What counts:** stamps and medals come from the modes that schedule spaced repetition: Classic, Daily,
  Pinpoint, Review, Silhouette and Hot & Cold. Sprint, Bigger or Smaller and Characters are left out:
  they don't ask a place in a typed question.

## Characters after Gate 2, round 5 (1 Dec 2026)

Multiple choice for the 简称 could always be gamed without knowing anything: with only 23 sourced 简称,
a player could rule out choices and pick the character in the name (critic rounds 4 and 5). Characters
is now ten map questions. Five give only a sourced 简称 ("Find the place whose 简称 is 黔"); the rest give
the Chinese name. Scoring is 5,000 on the first click, 2,500 on the second. There are still no unsourced 简称,
and Macau is still left out.

## Bigger or Smaller after Gate 2, round 8 (1 Dec 2026)

Before the answer, only the two names are shown. The outlines appear afterwards, at true relative scale.
Any outline drawn first gave away something about size, even fitted to its own box, resampled to equal
detail or cut to equal corners: big countries tend to have more irregular outlines, so "pick the more
intricate shape" beat chance (critic rounds 7 and 8).
