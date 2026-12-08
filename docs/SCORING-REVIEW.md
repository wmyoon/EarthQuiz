# Geofusion: scoring, XP, streaks and timers review (proposal only, no code)

8 Dec 2026. For WM, before league tables go live. Nothing here is built until you approve it. It builds on the leaderboard plan (PR #73, `docs/LEADERBOARD-PLAN.md`): server re-scored Dailies, a weekly Daily points board, a streak board, friend leagues, and the start token (under 10 s rejected; over 10 minutes or 90 s a question → untimed).

**In one paragraph:** the Daily already separates players fairly well over a week, but it has a ceiling: experts hit 25,000 often enough that **first place is tied on about 3 days in 10** on a 50-player board. Most of that comes from the estimate questions (full marks anywhere within ×1.1). XP is flat across modes: the Daily pays the same as any practice round, and practice is unlimited. The level curve is gentle early and absurd at the top. The recommendations: tighten the estimate curve, break ties on time, make the **Daily the main source of XP** (double XP, a completion bonus and a capped streak multiplier), cap practice XP each day, move to a **quadratic level step** (each level costs far more than the last early on, without the unreachable exponential tail), keep everyone's level on migration, and rank leagues on a **verified weekly "League XP"** that is built only from posted Dailies and streaks.

---

## 1. Current state

### 1.1 Scoring per game

Every game uses a 5,000-point question (`ROUND_MAX`). Hints cost 750 (15%).

| Game | Questions | Scoring per question | Round max | Timer today |
|---|---|---|---|---|
| **Classic** | One per type: 5 World, 6 China | By type, below | 25,000 / 30,000 | None |
| **Daily** | 5, same for everyone (seeded by scope and UTC day) | By type, below | 25,000 | None in the app; server start token planned (90 s a question, 10 min total → untimed) |
| **Pinpoint** | 5 places (fewer in small regions), Easy/Medium/Hard tiers | Location | 25,000 | None |
| **Review** | Up to 10 due cards | By type | 50,000 | None |
| **Name It** | 10 World, 8 China; pick from four | 5,000 within 1 s, falling evenly to 0 at 10 s (steps of 50); wrong = 0 | 50,000 / 40,000 | **Hard, 10 s** a question; clock keeps running if the app is left. Untimed practice decided (no XP) |
| **Silhouette** | 5 outlines, up to 6 guesses with clues | 5,000 − 800 per extra guess; unsolved 0 | 25,000 | None |
| **Bigger or Smaller** | Chain until the first wrong answer | 1,000 per right answer | Unbounded | None |
| **Characters** (China) | 10: five 简称, five Chinese names; find on the map | 5,000 first click, 2,500 second, else 0 | 50,000 | None |
| **Sprint** (parked) | Every place in a region | Time + 5 s per wrong click | — | Stopwatch |

Question types inside Classic, Daily and Review:

| Type | Rule |
|---|---|
| Location | 5,000 inside the border (or within `NEAR_KM` of a small place); else `5000·e^(−10·d/D)`, d = km to the border, D = scope diagonal (World 15,518 km, China 6,508 km). Points halve about every 1,076 km (World) / 451 km (China). |
| Outline, Capital (typed) | 5,000 exact; spelling credit 3,500/2,000 (outline) or 4,000/2,500 (capital); another place's name 0. |
| Population, Area | Monotone curve on the ratio: full marks within ×1.1; ×1.25 → 3,750; ×1.5 → 2,500; ×2 → 1,500; ×3 → 500; ×4 → 0. |
| Chinese name (China) | Pick from four nearby places: 5,000 or 0. |

`speedBonus` (a Kahoot-style 500-point pot) exists in `scoring.ts` but **is not used anywhere**.

### 1.2 XP sources

`xpForScore = score ÷ 100`, added on the device (`awardXp`), the same for every mode:

| Source | XP |
|---|---|
| Classic, Daily, Pinpoint, Review, Silhouette, Characters | Round score ÷ 100 (perfect 5-question round = 250; Characters/Review up to 500) |
| Bigger or Smaller | 10 per pair in the chain |
| Name It | Guess-corrected ledger: +1 right, −½ wrong; 25 XP each time the balance passes its best (perfect first round = 250). Luck pays nothing over time. |
| Practice passes over misses | 0 |
| Daily bonus, streak bonus, first-play bonus | **None** |

Nothing caps XP per day, and a repeated setup (Pinpoint Easy in a 3-place region, say) pays the same every time.

### 1.3 Level curve today

`levelStep(L) = round(200 · 1.15^(L−1))`: a 15% exponential. Full table in §5.3 beside the proposal. Key points:

| Level | Step to next | Total XP | Perfect 250-XP rounds to reach |
|---|---|---|---|
| 5 | 350 | 998 | 4 |
| 10 | 704 | 3,357 | 13 |
| 20 | 2,846 | 17,642 | 71 |
| 30 | 11,515 | 75,432 | 302 |
| 40 | 46,585 | 309,231 | 1,237 |
| 50 | 188,462 | 1,255,079 | 5,020 |

So levels 1–15 arrive almost every session (steps grow only ×3.5 from level 1 to 10), while from about 35 the exponent runs away: 98→99-style walls, where one level takes longer than all earlier ones together.

### 1.4 Streak rules

- One streak per player (both scopes), counted in **UTC days**. Only a finished **Daily** or **Review** extends it.
- A Daily started before midnight and finished after still counts for its start day.
- Every 7 streak days earns a **freeze** (hold at most 2); a missed day is covered automatically when the player next plays.
- Streaks from before Dailies existed were carried over once (`streakBase`).
- The server's planned streak board counts only **posted** Dailies.

### 1.5 Simulated score distributions

Throwaway simulation (`scratchpad/scoring/sim.ts`, not committed), calling the real `scoreDistance`, `scoreEstimate`, `scoreName`, `timedPoints` and `scoreByGuesses`. Five made-up skill levels; each Daily has a per-question difficulty shared by all players; 4,000 simulated players per level. The skill parameters are assumptions, so read the **shape**, not the exact numbers.

| Skill | Outline / capital right | Pin inside | Median miss | Estimate error (σ of ln ratio) |
|---|---|---|---|---|
| Novice | 25% / 20% | 30% | 2,500 km | 1.2 |
| Casual | 50% / 45% | 55% | 1,200 km | 0.8 |
| Regular | 70% / 65% | 70% | 600 km | 0.55 |
| Strong | 85% / 85% | 85% | 300 km | 0.35 |
| Expert | 95% / 95% | 93% | 150 km | 0.2 |

**World Daily today (out of 25,000):**

| Skill | Mean | SD | p10 | p50 | p90 | Perfect 25,000 |
|---|---|---|---|---|---|---|
| Novice | 8,294 | 4,261 | 2,673 | 8,050 | 14,000 | 0% |
| Casual | 13,213 | 4,588 | 7,098 | 13,270 | 19,253 | 0.1% |
| Regular | 16,954 | 3,977 | 11,603 | 17,177 | 22,033 | 0.5% |
| Strong | 20,488 | 3,106 | 16,076 | 21,077 | 24,141 | 2.9% |
| Expert | 23,217 | 1,714 | 20,989 | 23,533 | 25,000 | **11.4%** |

- **Separation:** a Strong player beats a Regular one on 76% of single Dailies and on **98% of weeks** (seven Dailies summed). Expert beats Strong 79% / 99%. One Daily is noisy (five questions); a week is a good measure of skill.
- **Ties:** on a 50-player board 2% of players share an exact score, but **first place is tied on 29% of days**, because experts reach the 25,000 ceiling.
- **Floor:** novices spread widely (SD 4,261); no floor effect, since location and estimate questions always give partial credit.

**Name It** (10 questions; reaction time assumed lognormal): Novice 11,617, Casual 21,848, Regular 30,137, Strong 39,648, Expert 45,248 of 50,000. Speed spreads players well; even experts land inside the 1-second full-marks window on only ~23% of right picks, so the score is mostly a reaction-time score once knowledge is high.

**Silhouette** (5 outlines): Regular 21,193, Strong 23,767, Expert 24,930 of 25,000; **92% of experts score a perfect 25,000**. A strong ceiling.

**Bigger or Smaller:** a chain ends at the first wrong answer, so its length is geometric. At 90% accuracy the mean chain is 9 but p10–p90 is 1–22; at 95%, mean 19, p10–p90 2–44. One round is mostly luck about where the first slip falls; only a best-of-many is a fair skill measure. Pure guessing averages a chain of 1 (10 XP).

---

## 2. Problems for a competitive league

| # | Problem | Where | Effect |
|---|---|---|---|
| P1 | **Ceiling at the top** | Daily estimates (full marks within ×1.1), Silhouette, Characters, inside-the-border location | Ties for first (29% of days); experts can't show they're better |
| P2 | **No tie-breaker** | All boards | Equal scores share a rank; "you beat N%" is coarse at the top |
| P3 | **Daily XP = practice XP** | `awardXp` | No reason, in XP, to come back each day; contradicts "daily play gives most XP" |
| P4 | **Unlimited, unverifiable XP** | Every mode on the device | XP can't rank a league (already decided: the weekly board uses verified Daily points) |
| P5 | **Farmable setups** | Pinpoint Easy in a 3-place region; Classic repeats; long Bigger chains | Volume beats skill; XP inflation |
| P6 | **Speed vs knowledge** | Name It scores mostly on reaction time; the Daily on none | A slow expert loses Name It to a fast regular; a slow look-up in the Daily scores like knowing (partly fixed by the start token) |
| P7 | **Luck in short rounds** | Daily (5 questions), Bigger chains, four-option picks | One Daily is a coin-flip-ish 76/24 between neighbouring skill levels; daily boards will feel random to mid players |
| P8 | **New vs veteran gap** | Cumulative XP and levels | A ranked XP total is unwinnable for newcomers; weekly resets fix this |
| P9 | **Level curve shape** | `levelStep` | Too fast early (levels feel cheap), unreachable late |
| P10 | **Hints on a ranked board** | Daily: −750 per hint | Fine as is, but worth stating: a hint is a fixed cost, never a way to max |
| P11 | **Streak board counts posted Dailies only** | Server | A player who forgets to post loses board streak but not device streak; confusing |

---

## 3. Proposals per game

For each: what to change, a timer proposal, difficulty notes, pros and cons, a recommendation. "**Before boards**" marks what must land before league tables go live.

### 3.1 Daily (the ranked game) — **before boards**

| Option | Change | Pros | Cons |
|---|---|---|---|
| A. As is | — | Nothing to build | 29% tied first place; estimate questions don't separate the top |
| **B. Tighter estimate curve + time tie-break** *(recommended)* | Full marks only within **×1.03**; then a smooth decay `5000·exp(−((ln r − ln 1.03)/0.45)^1.3)` (×1.05 ≈ 4,900, ×1.1 ≈ 4,600, ×1.25 ≈ 3,600, ×1.5 ≈ 2,300, ×2 ≈ 950, ×3 ≈ 230, ×4 ≈ 75; a long tail instead of a hard 0). Ties broken by **total answer time** (from the start token), then earliest post. | Simulated: top ties fall from 29% to **1%** of days; share of players on an exact tie from 2% to 0.3%; separation unchanged; typical scores fall by only ~300–650 | Changes a published rule (Classic shares it); experts lose the "perfect" more often (11% → 1%) |
| C. B + speed bonus | Kahoot-style 0–500 a question on top, only when base ≥ 4,000, over a 30 s window | More spread at the top; rewards fluency | 44% of experts go above 25,000 (confusing "max"); rewards speed over knowledge; harder for motor or reading difficulties; encourages rushing |
| D. More questions (e.g. 8) | Longer Daily | Less luck per day | Longer; breaks the five-square share; a bigger change than needed |

**Timer:** no visible clock. Keep the server limits already decided (90 s a question, 10 min total → untimed, off the board). Use time only as the **tie-breaker**, shown as "same score, faster". Review after two weeks of beta data (per-question times) whether a speed bonus is wanted.

**Difficulty:** keep everyone on the same five questions (fairness). The question mix already alternates types. Avoid micro-states as Daily location targets unless the `NEAR_KM` rule applies (it does today).

### 3.2 Classic

- Uses the same type rules, so it inherits the tighter estimate curve (keep one rule set: players learn the Daily from Classic).
- **Timer: none.** Classic is the learning mode.
- **XP:** practice rate (see §5.2), with the daily practice cap.
- Pros: consistent rules. Cons: Classic scores fall slightly (estimates) — bests stay, but a new best is a little harder.

### 3.3 Pinpoint

- Location only, so it inherits P1 (inside the border = 5,000; big countries are easy maxes).
- **Proposal:** XP multiplier by tier: **Easy ×0.6, Medium ×1, Hard ×1.3**; and a setup repeated more than 3 times in a UTC day pays half. Score itself unchanged.
- **Timer: none** by default. Optional later: a "Blitz" variant with 15 s a pin, for a separate best.
- **Difficulty:** Easy is for beginners (well-known countries); a 3-place region is a memory drill, not a test, so tier-and-repeat rules matter more than scoring.
- Pros: rewards harder play, kills the cheapest farm. Cons: one more rule to explain ("Hard pays more").

### 3.4 Review

- Spaced repetition: the questions are by design the player's weak places, so scores are low and **should not be compared** between players.
- **Timer: none** (learning; and the WCAG argument is strongest here).
- **XP:** practice rate but **exempt from the daily cap for the first session of the day** (it is the healthiest habit after the Daily, and it extends the streak).
- Keep: Review extends the streak (device) — see open question 6 for the server streak.

### 3.5 Name It

Today: 10 s hard timer, 5,000 within 1 s, linear to 0 at 10 s. XP via the guess-corrected ledger (good).

| Option | Change | Pros | Cons |
|---|---|---|---|
| A. As is | — | Spreads players well (simulated Regular 30k vs Expert 45k) | Mostly a reaction-time score; 1 s is barely enough to read four names on a phone (even experts get full marks on only ~23% of right picks) |
| **B. 2 s grace, floor at 1,000** *(recommended)* | Full marks within **2 s**, then linear to **1,000** (not 0) at 10 s for a right pick | Knowledge counts more than thumbs: any right pick beats any wrong one by 1,000+; reading time fairer on small screens | Slightly less spread among experts |
| C. Untimed (scored) | — | Accessible | Look-ups become trivial; decided against (practice only) |

**Timer:** keep the hard 10 s for the scored game; the **untimed practice** mode (decided) earns **no XP** and no stats. Clock keeps running when the app is left (decided).

### 3.6 Silhouette

- Ceiling: 92% of simulated experts score 25,000.
- **Proposal:** score unchanged for now (not on a board); add **difficulty tiers** like Pinpoint (Easy: well-known countries; Hard: everything incl. islands) with the same XP multipliers. Optional finer score: −500 per extra guess and −250 per clue opened, so a first-guess solve without clues is distinguishable from one after a clue.
- **Timer: none** (clue-reading is the game). If it ever goes on a board: time as tie-breaker only.

### 3.7 Bigger or Smaller

- Geometric chains: one round is mostly luck (p10–p90 of 1–22 at 90% accuracy).
- **Proposal:** keep "until first wrong" (it's the fun), but the **best** shown is **the best of the last 5 chains** and XP is capped at **300 per chain** (30 pairs). Practice rate and daily cap apply.
- **Timer:** **soft 10 s a pair** (a ring, no penalty) by default; optional hard 10 s in a "ranked" variant if it ever has a board. Pros: looking up a population per pair becomes impractical. Cons: pressure; less relaxed.
- **Difficulty:** the ratio band already narrows (5× → 2.5×, never under 1.2×): good. Too narrow (under 1.2×) would be coin-flips, which is why the floor exists.

### 3.8 Characters (China)

- Score 5,000 / 2,500 / 0. Ceiling for anyone who knows the 简称 (binary).
- **Proposal:** keep the scoring; tiers later (Easy: names only; Hard: 简称 only). XP at practice rate.
- **Timer:** none; optional soft 15 s.

### 3.9 Sprint (parked)

- Naturally timed (stopwatch + 5 s per miss); the most competitive mode if it returns. A board would need server-side timing (start token per region) and fixed regions. No change now.

---

## 4. Timers

### 4.1 Per game

| Game | Now | Proposal | Why |
|---|---|---|---|
| Daily | None (server: 90 s / 10 min → untimed) | **No clock; time breaks ties** | Same game for all; look-ups handled by the start token; no accessibility barrier |
| Classic | None | None | Learning mode |
| Pinpoint | None | None; optional Blitz (15 s) later | Learning; Blitz is opt-in |
| Review | None | None | Learning, weak places |
| Name It | Hard 10 s, full within 1 s | **Hard 10 s, full within 2 s, right pick ≥ 1,000**; untimed practice (no XP) | Recognition is fast by nature; timer stops look-ups |
| Silhouette | None | None | Reading clues is the game |
| Bigger or Smaller | None | **Soft 10 s ring** | Discourages look-ups without punishing |
| Characters | None | None (optional soft 15 s) | — |
| Sprint | Stopwatch | Stopwatch | The point of the mode |

### 4.2 Strict versus generous timers

| | Strict (e.g. 5–10 s, hard) | Generous / none |
|---|---|---|
| **Engagement** | Tension and excitement in short bursts; good for recognition | Calm, thoughtful; better for recall and learning |
| **Fairness** | Rewards reaction time and device (touch vs mouse, screen size); time pressure lowers accuracy and hurts anxious players more ([Raven's matrices review, PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10299616/); [IZA field experiment](https://www.iza.org/publications/dp/8708/who-performs-better-under-time-pressure-results-from-a-field-experiment)) | Rewards knowledge only |
| **Cheating / look-ups** | Look-ups near impossible | Look-ups easy; needs a server limit (the start token) |
| **Accessibility** | Fails [WCAG 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html) unless the user can turn it off or extend it; the "real-time" exception covers competition only where no alternative is possible. The untimed Name It practice is the alternative. | Meets 2.2.1 |
| **Distinction** | Spreads players widely (but on speed) | Needs finer scoring curves to avoid ties |

**Recommendation:** hard timers only where speed *is* the skill (Name It, Sprint), always with an untimed practice alternative; everywhere else, use time as a tie-breaker or a server-side "untimed" flag, never as a hidden score.

### 4.3 Difficulty too high versus too low

| | Too high | Too low |
|---|---|---|
| **Engagement** | Frustration and churn; players feel the game is for experts (flow theory: anxiety above the channel — [Chen, flow and DDA](https://www.engadget.com/2006-09-12-flow-in-games-an-interactive-thesis-on-dynamic-difficulty.html); [DDA survey, arXiv](https://arxiv.org/pdf/2007.07220)) | Boredom; nothing to learn; levels feel unearned |
| **Learning** | Errors too frequent to learn from | Little to learn; the [85% rule](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579) suggests learning is fastest at about 15% errors (shown for simple tasks; treat as a rule of thumb) |
| **League distinction** | Floor effect: everyone scores near 0; ranks are noise | Ceiling effect: ties at the top (today's 29%) |
| **Fairness** | Luck dominates for most players | Speed/typos decide |
| **Cheating** | Bigger reward for looking things up | Little reason to cheat |

**Targets:** for practice modes, aim at a typical player getting roughly 70–85% of the round maximum (the SRS and tiers already push this way). For the Daily, aim for a median of ~65% (today's simulated Regular: 68%) and **under 2% perfect scores** among strong players, so the top is decided by play, not ties. Player-chosen tiers (Pinpoint's Easy/Medium/Hard) are the right kind of adaptive difficulty here — visible and chosen, as Chen argues — rather than hidden adjustment, which would undermine a shared league.

---

## 5. XP and levels

### 5.1 What others do

- **Duolingo:** about 10 XP a lesson, more for a lesson with no mistakes; XP boosts (double XP for 15–30 minutes) from quests; weekly leagues of ~30 players in ten tiers, ranked on XP, with promotion and demotion, reset weekly ([Duolingo blog](https://blog.duolingo.com/duolingo-leagues-leaderboards/); [Deconstructor of Fun](https://duolingo.deconstructoroffun.com/mechanics/leagues); [XP wiki](https://duolingo.fandom.com/wiki/XP)). Streak freezes (hold up to 2) as deliberate slack; Duolingo reports learners with a 7-day streak are 2.4× as likely to come back next day ([streak research](https://blog.duolingo.com/how-duolingo-streak-builds-habit); [improving the streak](https://blog.duolingo.com/improving-the-streak)). Duolingo also removes players with irregular XP: leagues on unverifiable XP need policing.
- **Wordle-style dailies:** one shared puzzle a day; scarcity and talking about the same puzzle drive return visits; broken streaks demotivate ([Northeastern](https://news.northeastern.edu/2022/01/21/what-makes-wordle-so-g-r-e-a-t/); [Axios](https://www.axios.com/2022/02/11/snapping-wordle-streak)).
- **GeoGuessr:** 5,000 a round, exponential decay with distance relative to the map size (the curve Geofusion copies; [Wikipedia](https://en.wikipedia.org/wiki/GeoGuessr)); ranked Duels use ratings and divisions, where rating change depends on the opponent's strength ([GeoGuessr ranked guide](https://geoguessr.freshdesk.com/support/solutions/articles/206000056733-a-guide-to-geoguessr-s-ranked-play)).
- **Kahoot:** `points = 1000 × (1 − (t/T)/2)`, full points under 0.5 s: a right answer never scores below half ([Kahoot: How points work](https://support.kahoot.com/hc/articles/115002303908)). This is the floor idea behind Name It option B.
- **Ratings:** Elo/Glicko-2 rate head-to-head results and carry an uncertainty (rating deviation) ([Glicko-2](https://www.glicko.net/glicko/glicko2.html)). A daily puzzle isn't head-to-head, but a Glicko-like rating on "beat N% of players today" is possible later (open question 10).
- **Level curves:** RuneScape: about +10.4% per level, so XP doubles every ~7 levels and level 92 is half of 99 ([OSRS wiki](https://oldschool.runescape.wiki/w/Experience)). Exponential curves make top levels a grind wall; polynomial curves (step ∝ L²) grow fast early but stay reachable.

### 5.2 XP per activity (proposal)

| Activity | XP | Notes |
|---|---|---|
| **Daily (each scope, once a day)** | **2 × score/100 + 100 completion bonus, × streak multiplier** | Perfect Daily at full streak: (500 + 100) × 1.5 = **900**. Typical Regular (17,000): (340 + 100) × 1.5 = 660 |
| Streak multiplier | **1 + 0.05 × streak days, capped at ×1.5** (reached on day 10) | Applies to the Daily only. Frozen days keep the multiplier; a broken streak restarts at ×1.05. Cap keeps veterans from running away |
| First Review of the day | score/100, outside the practice cap | Rewards the second-best habit |
| Practice (Classic, Pinpoint, Silhouette, Characters, Bigger, more Reviews) | score/100 (Pinpoint/Silhouette × tier) up to **600 XP a UTC day**, then **25%** | Diminishing returns: about four good rounds a day at full rate |
| Same setup more than 3 times a day | Half rate (on top of the cap) | Kills the 3-place-region farm |
| Name It | Guess-corrected ledger (unchanged), counts towards the practice cap | Already anti-luck |
| Bigger or Smaller | 10 per pair, **max 300 a chain**, practice cap | — |
| Untimed Name It practice, practice passes over misses | 0 | Learning only |
| Weekly milestone (optional) | +250 for 5 Dailies in a UTC week | Rewards loyalty without requiring 7/7 |

Result: one Daily (~400–900 XP) is worth more than a whole day's practice at full rate (600), and the two Dailies together are the bulk of a loyal player's XP. The numbers live in one constants block so they can be tuned from beta data.

### 5.3 A steeper level curve

**Formula:** `levelStep(L) = 100 + 40·L²` (XP from level L to L+1); total to reach L = `100(L−1) + 40·(L−1)L(2L−1)/6`.

- Level 2 after the first round (140 XP); level 3 after the first day.
- The step grows **×29 from level 1 to 10** (today ×3.5) and **×115 to level 20** — much more dramatic early, as asked.
- No runaway tail: level 50 is ~1.6 M XP (today 1.26 M, but today's level 49→50 step alone is 188,000).
- Optional later: a prestige or "badge every 10 levels past 50".

| Level | Now: step | Now: total | **Proposed: step** | **Proposed: total** |
|---|---|---|---|---|
| 1 | 200 | 0 | 140 | 0 |
| 2 | 230 | 200 | 260 | 140 |
| 3 | 264 | 430 | 460 | 400 |
| 4 | 304 | 694 | 740 | 860 |
| 5 | 350 | 998 | 1,100 | 1,600 |
| 6 | 402 | 1,348 | 1,540 | 2,700 |
| 7 | 463 | 1,750 | 2,060 | 4,240 |
| 8 | 532 | 2,213 | 2,660 | 6,300 |
| 9 | 612 | 2,745 | 3,340 | 8,960 |
| 10 | 704 | 3,357 | 4,100 | 12,300 |
| 11 | 809 | 4,061 | 4,940 | 16,400 |
| 12 | 930 | 4,870 | 5,860 | 21,340 |
| 13 | 1,070 | 5,800 | 6,860 | 27,200 |
| 14 | 1,231 | 6,870 | 7,940 | 34,060 |
| 15 | 1,415 | 8,101 | 9,100 | 42,000 |
| 16 | 1,627 | 9,516 | 10,340 | 51,100 |
| 17 | 1,872 | 11,143 | 11,660 | 61,440 |
| 18 | 2,152 | 13,015 | 13,060 | 73,100 |
| 19 | 2,475 | 15,167 | 14,540 | 86,160 |
| 20 | 2,846 | 17,642 | 16,100 | 100,700 |
| 21 | 3,273 | 20,488 | 17,740 | 116,800 |
| 22 | 3,764 | 23,761 | 19,460 | 134,540 |
| 23 | 4,329 | 27,525 | 21,260 | 154,000 |
| 24 | 4,978 | 31,854 | 23,140 | 175,260 |
| 25 | 5,725 | 36,832 | 25,100 | 198,400 |
| 26 | 6,584 | 42,557 | 27,140 | 223,500 |
| 27 | 7,571 | 49,141 | 29,260 | 250,640 |
| 28 | 8,707 | 56,712 | 31,460 | 279,900 |
| 29 | 10,013 | 65,419 | 33,740 | 311,360 |
| 30 | 11,515 | 75,432 | 36,100 | 345,100 |
| 31 | 13,242 | 86,947 | 38,540 | 381,200 |
| 32 | 15,229 | 100,189 | 41,060 | 419,740 |
| 33 | 17,513 | 115,418 | 43,660 | 460,800 |
| 34 | 20,140 | 132,931 | 46,340 | 504,460 |
| 35 | 23,161 | 153,071 | 49,100 | 550,800 |
| 36 | 26,635 | 176,232 | 51,940 | 599,900 |
| 37 | 30,630 | 202,867 | 54,860 | 651,840 |
| 38 | 35,225 | 233,497 | 57,860 | 706,700 |
| 39 | 40,509 | 268,722 | 60,940 | 764,560 |
| 40 | 46,585 | 309,231 | 64,100 | 825,500 |
| 41 | 53,573 | 355,816 | 67,340 | 889,600 |
| 42 | 61,609 | 409,389 | 70,660 | 956,940 |
| 43 | 70,850 | 470,998 | 74,060 | 1,027,600 |
| 44 | 81,477 | 541,848 | 77,540 | 1,101,660 |
| 45 | 93,699 | 623,325 | 81,100 | 1,179,200 |
| 46 | 107,754 | 717,024 | 84,740 | 1,260,300 |
| 47 | 123,917 | 824,778 | 88,460 | 1,345,040 |
| 48 | 142,504 | 948,695 | 92,260 | 1,433,500 |
| 49 | 163,880 | 1,091,199 | 96,140 | 1,525,760 |
| 50 | 188,462 | 1,255,079 | 100,100 | 1,621,900 |

### 5.4 Time to level

Assumed players (XP per day averaged over a week):

- **Casual:** World Daily 3 days a week (~12,000) + one practice round those days. Now ~103 XP/day; proposed ~205.
- **Regular:** one Daily every day (~15,000), streak maxed, + 2 practice rounds. Now ~450; proposed ~900.
- **Daily devotee:** both Dailies every day (~18,000), + 4 practice rounds. Now ~1,080; proposed ~2,010 (practice above 600 at 25%).

| Player | Level 5 (now → proposed) | Level 10 | Level 20 | Level 30 | Level 50 |
|---|---|---|---|---|---|
| Casual | 10 days → 8 days | 33 days → 2 months | 6 months → 16 months | 2 years → 4.6 years | 33 years → 22 years |
| Regular | 2 days → 2 days | 7 days → 14 days | 39 days → 4 months | 6 months → 13 months | 7.6 years → 4.9 years |
| Devotee | <1 day → <1 day | 3 days → 6 days | 16 days → 50 days | 2 months → 6 months | 3.2 years → 2.2 years |

Early levels still come fast (a first-week player sees 3–6 level-ups), the middle slows sharply (levels 10–30 become months, not weeks), and the top is long but reachable for a loyal daily player. A devotee who plays both Dailies reaches each level about **twice as fast** as a player who grinds practice for the same time.

### 5.5 Migration: nobody loses a level

| Option | How | Verdict |
|---|---|---|
| **A. Keep level and progress** *(recommended)* | New XP = `total(L) + progress × levelStep(L)` on the new curve, where L and progress come from the old curve. Done once, flagged in the store (`xpCurve: 2`). | Nobody's level or bar moves. The XP number rises for most (the new totals are higher from level 4); explain once: "XP now counts the new way; your level is unchanged." |
| B. Recompute from history | Replay history under the new rules | History keeps only 300 rounds; old play had no Daily bonus, so many would **drop** levels. Rejected. |
| C. Keep XP number | Same XP, new curve | Players at levels 4+ would drop levels (e.g. 3,357 XP is level 10 now, level 6 on the new curve). Rejected. |

Also: a one-off "Founding tester" badge for beta players makes the change feel like a reward, not a reset. Leaving the beta wipes everything anyway (decided), so migration only matters for players who stay.

### 5.6 Alternative calibration: Daily-led XP with an uncapped weekly streak (WM, 8 Dec)

WM's targets: level 2 after two average days; streak multiplier **+×0.25 for every full 7-day streak, no cap**; level 20 in about a year for a regular player; level 30 in a year only for avid players who play a lot within the rules.

**Rules modelled**

| Item | Value |
|---|---|
| Daily XP (each scope) | `(100 + score/250) × streak multiplier`; a typical Daily is 160–170 before the multiplier |
| Streak multiplier | `1 + 0.25 × floor(streak days / 7)`: ×1.25 after a week, ×1.5 after two, **×14 after a year, ×27 after two**. Read as adding 0.25 a week; multiplying by 1.25 each week would be ~×110,000 after a year |
| Practice XP | 18 a round, full rate up to 60 a UTC day, then 25%; no multiplier |
| Streak freezes | Unchanged: one earned per 7 streak days, hold at most 2; a missed day with no freeze resets the streak |
| Level curve | **Linear steps:** `levelStep(L) = 380 + 2,580 × (L − 1)` |

| Level | Step to next | Total to reach |
|---|---|---|
| 2 | 2,960 | 380 |
| 3 | 5,540 | 3,340 |
| 5 | 10,700 | 17,000 |
| 10 | 23,600 | 96,300 |
| 15 | 36,500 | 240,100 |
| 20 | 49,400 | 448,400 |
| 25 | 62,300 | 721,200 |
| 30 | 75,200 | 1,058,500 |

Because the multiplier grows without limit, XP per day keeps rising, so the curve only needs linear steps to slow progress.

**Players modelled**

- **Casual:** Daily 3 days a week (~12,000) plus 1 practice round.
- **Regular:** Daily every day (~15,000) plus 2 rounds.
- **Lapsing:** Regular, but misses 3 days in a row each month.
- **Avid:** both Dailies every day (~18,000) plus 20 practice rounds.

| Player | Level 2 | Level 10 | Level 20 | Level 30 | Level after 1 year | Level after 2 years |
|---|---|---|---|---|---|---|
| Casual | day 5 | >2 years | — | — | 5 | 7 |
| Regular | **day 2** | 5 months | **1 year** | 19 months | 20 | 37 |
| Lapsing | day 2 | 14 months | >2 years | — | 9 | 12 |
| Avid | day 1 | 3 months | 8 months | **~1 year (day 380)** | 28 | 54 |

All four targets are met.

**Effects**

- ✅ **Habit:** strongest possible pull to play the Daily every day. About 80–95% of XP comes from the Daily.
- ✅ **XP is nearly verifiable:** the Daily is re-scored on the server, and farming practice can't buy levels.
- ⚠️ **Breaks are very costly:** the lapsing player misses a few more days than freezes cover and ends a year with about **5× less XP** than the regular player.
- ⚠️ **Casual players never build a multiplier:** at 3 days a week their gaps use freezes faster than they earn them, so the streak keeps resetting. They stay below level 10 for years.
- ⚠️ **XP per day keeps growing:** a Daily is worth ~2,300 XP after a year and ~4,400 after two, so levels come steadily faster over time. Level 50 and beyond need a steeper curve past level 30 (for example, quadratic steps from L30) or prestige.
- ⚠️ **Leagues must not use the multiplier:** a veteran at ×14 would beat any newcomer whatever their skill. **The league board ranks on the re-scored Daily score (time as the tie-breaker), without the multiplier.** This changes open question 3.

**Softeners worth considering** (targets unchanged)

- On a break, **halve the multiplier** instead of resetting it to ×1.
- **One extra freeze a month,** so a single missed day doesn't cost months of play.
- **Practice:** keep the first round of each game each day at full rate, so players who prefer other games still feel rewarded.

Method: day-by-day simulation over 730 days, with freezes; the step size was fitted so Regular reaches level 20 on day 365.

---

## 6. League design

XP stays on the device and can't be verified (decided), so **no board ranks raw XP**. To honour "XP and streaks as the basis", the server computes a **League XP** from what it can verify: posted, re-scored Dailies and the server streak.

| Board | Metric | Tie-breakers | Reset |
|---|---|---|---|
| Today's Daily (World, 中国) | Re-scored Daily score | 1. total answer time (start token) 2. earliest post | Daily, 00:00 UTC |
| "You beat N%" | Percentile of today's score: `(below + ½·equal) / n` | — | Daily |
| **Weekly League XP** *(replaces "weekly Daily points")* | Sum over the week of each posted Daily's XP as in §5.2: `2·score/100 + 100`, × server streak multiplier (capped ×1.5) | Total Daily score, then total time | Weekly, **Monday 00:00 UTC** |
| Weekly streak | Server streak of posted Dailies (either scope) | Longest-ever streak, then League XP | Live (not reset); weekly snapshot |
| Friend leagues | The same boards, filtered | As above | As above |

Why League XP rather than plain points: it rewards **showing up** (the +100 completion bonus is ~15–25% of a typical Daily's XP, and both scopes count) and **streaks** (up to ×1.5), while skill still decides between players who play equally often. A player who posts both Dailies every day can't be caught by a stronger player who posts twice a week — that's intended loyalty. Within equal attendance, skill orders the board (§1.5: 98% weekly separation between neighbouring skill levels).

**Distinction:** show percentile bands ("top 10%") rather than raw ranks below the top 10, and show your own row; research suggests public bottom ranks demotivate, and relative (nearby-players) boards work better for the middle ([HKU study](https://hub.hku.hk/bitstream/10722/368255/1/content.pdf); [Emerald, Internet Research](https://www.emerald.com/insight/content/doi/10.1108/INTR-12-2021-0897/full/html)).

**Promotion and relegation:** **not for the beta.** Duolingo's model needs ~30 active players per group across ten tiers; a beta of tens of players would give empty tiers and random movement. Instead: one global weekly board + friend leagues. Introduce tiers (e.g. Bronze/Silver/Gold, groups of 20–30, top 5 up / bottom 5 down, one tier a week at most) once there are **150+ weekly active posters**.

**Streak board alignment (P11):** let the server streak count a Daily that was **finished** (the start token proves it was started) even if the player declined to post publicly — open question 6.

---

## 7. Prioritised changes

| # | Change | Size | Before boards? |
|---|---|---|---|
| 1 | Tighter estimate curve (×1.03 full marks; new decay), shared by app and server; update on-screen text | S | **Yes** (server scores with it from day one; changing later breaks board history) |
| 2 | Time tie-breaker and `(below + ½ equal)/n` percentile on the server | S | **Yes** |
| 3 | League XP on the server (weekly board), Monday UTC reset | M | **Yes** |
| 4 | XP economy: Daily ×2 + 100 + streak multiplier; practice cap 600/day then 25%; same-setup halving; untimed practice 0 | M | **Yes** (so device XP and League XP tell the same story) |
| 5 | New level curve + level-preserving migration (`xpCurve: 2`) + one-time notice | M | **Yes** (do it once, before testers get attached to numbers) |
| 6 | Name It: 2 s grace, right pick floor 1,000 | S | No |
| 7 | Pinpoint/Silhouette tier XP multipliers | S | No |
| 8 | Bigger: 300-XP cap per chain; soft 10 s ring; "best of last 5" | S | No |
| 9 | Silhouette finer scoring (−500 a guess, −250 a clue) | S | No |
| 10 | Weekly milestone (+250 for 5 Dailies) | S | No |
| 11 | Speed bonus for the Daily (decide from two weeks of per-question times) | M | No |
| 12 | Promotion/relegation tiers | L | No (at 150+ weekly posters) |
| 13 | Rating (Glicko-style) from daily percentiles | L | No |

### Test plan

Unit tests (in `scripts/run-tests.ts`):

- **Estimate curve:** monotone over 10,000 ratios; 5,000 at ≤×1.03; fixed control values (×1.1, ×1.5, ×2, ×4); symmetric in guess/actual; integer; never negative.
- **Level curve:** `levelStep(1) = 140`, `levelStep(10) = 4,100`; totals match the table at 5, 10, 20, 30, 50; `levelFromXp(total(L)) = L` exactly and `total(L) − 1` is L−1, for L = 1…100.
- **Migration:** for every XP 0…2,000,000 (step 997) on the old curve, the migrated level equals the old level and progress differs by < 0.5%; idempotent (running twice changes nothing).
- **XP economy:** Daily XP for score 0 / 17,000 / 25,000 at streaks 0, 1, 10, 100 (cap ×1.5); practice cap boundary (599, 600, 601 XP); setup counter resets at 00:00 UTC; untimed Name It and practice passes pay 0; a day of Daily-only beats a day of capped practice.
- **League XP parity:** client and server give the same League XP for 365 recorded days × 2 scopes (extends the planned parity test).
- **Tie-break:** equal scores order by time, then post time; percentile of the only player is 100%; ties give equal percentiles.

Simulation thresholds (commit the simulation as a test with a fixed seed, using the skill table in §1.5):

- Daily: first place tied on **< 3%** of simulated 50-player days; Strong beats Regular on **≥ 95%** of weeks; Expert perfect-Daily rate **< 3%**; Regular median **55–75%** of max.
- XP: simulated Devotee reaches level 10 in 4–10 days and level 30 in 4–9 months; a Regular never loses a level on migration.
- Name It (option B): any right pick ≥ any wrong pick; expert mean ≤ 47,000 of 50,000.

---

## 8. Open questions for WM

1. **Estimate curve:** full marks within ×1.03 (recommended) or keep ×1.1? It is the single biggest cause of tied first places.
2. **Daily speed:** time as tie-breaker only (recommended), or also a visible speed bonus?
3. **League metric:** replace the decided "weekly Daily points" with **League XP** (points + completion bonus + streak multiplier), or keep plain points and show League XP only on the device?
4. **Daily XP numbers:** (5.6 adds WM's alternative: Daily-led XP, +×0.25 a week with no cap; choose 5.2 or 5.6.) ×2 score, +100 completion, streak ×1.05 a day capped at ×1.5 — happy with these, or a lower cap (×1.25) so streaks matter less than skill?
5. **Practice cap:** 600 XP a day at full rate, then 25%. Too tight, too loose?
6. **Server streak:** count finished-but-not-posted Dailies (via the start token), and should Review count on the server as it does on the device?
7. **Level curve:** (with 5.6, linear steps `380 + 2,580·(L−1)`, steeper past level 30.) `100 + 40·L²` (recommended), or steeper still (`+50·L²`)? And a cap or prestige past 50?
8. **Migration:** keep level and progress (recommended), with a "Founding tester" badge?
9. **Name It:** move full marks to 2 s and floor a right pick at 1,000?
10. **Ratings:** worth a Glicko-style skill rating from daily percentiles after the beta, or keep boards simple?
11. **Promotion/relegation:** wait until 150+ weekly posters (recommended)?
12. **Weekly reset:** Monday 00:00 UTC (recommended; matches UTC Dailies), or Sunday?
13. **Bigger or Smaller:** soft 10 s ring per pair, and a 300-XP cap per chain?
14. **Tiers for Silhouette and Characters,** with XP multipliers like Pinpoint?
15. **5.6 softeners:** halve the multiplier on a break instead of resetting it, and/or an extra freeze each month?

---

## Sources

- GeoGuessr scoring and ranked play: [Wikipedia: GeoGuessr](https://en.wikipedia.org/wiki/GeoGuessr), [GeoGuessr ranked play guide](https://geoguessr.freshdesk.com/support/solutions/articles/206000056733-a-guide-to-geoguessr-s-ranked-play), [Epoch AI GeoBench (5,000-point exponential decay)](https://epoch.ai/benchmarks/geobench)
- Duolingo: [Leagues and leaderboards](https://blog.duolingo.com/duolingo-leagues-leaderboards/), [League mechanics (Deconstructor of Fun)](https://duolingo.deconstructoroffun.com/mechanics/leagues), [How the streak builds habit](https://blog.duolingo.com/how-duolingo-streak-builds-habit), [Improving the streak](https://blog.duolingo.com/improving-the-streak), [Streak research](https://blog.duolingo.com/duolingo-streak-research/), [XP (wiki)](https://duolingo.fandom.com/wiki/XP)
- Wordle-style dailies: [Northeastern: what makes Wordle great](https://news.northeastern.edu/2022/01/21/what-makes-wordle-so-g-r-e-a-t/), [Axios: snapping a Wordle streak](https://www.axios.com/2022/02/11/snapping-wordle-streak), [UX Mag: Wordle psychology](https://uxmag.com/articles/the-fascinating-psychology-tricks-that-make-wordle-so-addictive)
- Kahoot: [How points work](https://support.kahoot.com/hc/articles/115002303908)
- Ratings: [Glicko-2 (Glickman)](https://www.glicko.net/glicko/glicko2.html), [Wikipedia: Glicko rating system](https://en.wikipedia.org/wiki/Glicko_rating_system)
- Level curves: [OSRS wiki: Experience](https://oldschool.runescape.wiki/w/Experience)
- Difficulty and flow: [Engadget on Chen's flOw thesis](https://www.engadget.com/2006-09-12-flow-in-games-an-interactive-thesis-on-dynamic-difficulty.html), [Exploring dynamic difficulty adjustment (arXiv)](https://arxiv.org/pdf/2007.07220), [Wilson et al., The Eighty Five Percent Rule (Nature Communications)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579)
- Time pressure: [Speeded vs unspeeded tests (PMC)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC10299616/), [IZA: who performs better under time pressure](https://www.iza.org/publications/dp/8708/who-performs-better-under-time-pressure-results-from-a-field-experiment)
- Accessibility: [WCAG 2.2 Understanding SC 2.2.1 Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html)
- Leaderboards and motivation: [HKU study on leaderboard positions](https://hub.hku.hk/bitstream/10722/368255/1/content.pdf), [Internet Research (Emerald) on rank effects](https://www.emerald.com/insight/content/doi/10.1108/INTR-12-2021-0897/full/html), [Negative effects of gamification (arXiv)](https://arxiv.org/pdf/2305.08346)
