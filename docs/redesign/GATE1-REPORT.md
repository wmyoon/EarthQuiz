# Gate 1 report: Phase 1 playtest → critic → fix loop

**Result: PASS.** Critic round 7 found no P0 or P1 issues. The branch is `phase1/gate1`, stacked on Phase 1 PR 4d (#9).

## Method

Each round, a **fresh, independent critic agent** got no context from earlier rounds apart from a list of claimed fixes to verify. It:

- read the code and the brief;
- served the production build (`vite preview`);
- played every mode in both scopes with Playwright on desktop (1280 px) and phone (390 px), in light and dark mode and with reduced motion;
- ran axe (WCAG 2.2 A/AA) on every screen it visited;
- used a faked clock around 00:00 UTC;
- tried to break the claimed fixes, especially with several tabs and around midnight.

Critics were told not to change the repository. Each finding was rated:

- **P0:** broken core flow, unfair scoring, answer leak, data loss, neutrality violation, or a third-party request.
- **P1:** a significant usability or accessibility failure, misleading information, a dead end, or a wrong streak or progress that a player would notice.
- **P2:** minor.

I fixed every P0 and P1, and the cheap P2s, adding a regression test for each, before starting the next round.

| Round | P0 found | P1 found | Verdict |
| --- | ---: | ---: | --- |
| 1 | 4 | 6 | FAIL |
| 2 | 1 (F2 still open) | 3 | FAIL |
| 3 | 0 | 1 | FAIL |
| 4 | 1 | 0 | FAIL |
| 5 | 0 | 1 | FAIL |
| 6 | 0 | 2 | FAIL |
| **7** | **0** | **0** | **PASS** |

## Findings and fixes

### P0

| ID | Finding | Fix |
| --- | --- | --- |
| F1 | Screen-reader text named the country under the pin or reticle before submitting, so you could sweep the map until it named the target. | Before submitting, rounds announce only position ("12° N, 45° E, on land" or "at sea"). Learn, which has no score, still names places. Unit test: no announcement ever contains a place name. |
| F2 | The Daily could be replayed: from a second tab, by closing and reopening the tab, or, in round 2, by revealing answers in one tab and answering in another. | The attempt is kept in localStorage from the first question. The shared attempt only moves forward (`mergeForward`: no rewind, the first answer stands, a revealed answer stays revealed). Tabs follow each other through storage and visibility events and re-check before Submit and Next. A Daily finished in another tab stands, and a second attempt neither scores nor earns XP. |
| F4 | Feedback named disputed land ("Turkish Republic of Northern Cyprus", "Falkland Islands"). | It now reads "An area outside this quiz, N km from the border". Context land is never named. |
| N10 | After midnight, Home's "yesterday's map answer" ring could give away the answer to a Daily that still counted. | The ring appears only after the player has finished yesterday's Daily in that scope. |
| F3 | The base data assigns disputed territory (Crimea in Russia's shape, Golan in Israel's, western Western Sahara in Morocco's, and others). | **WM decision: keep the base data's current lines.** Context land stays unnamed. |

### P1

| ID | Finding | Fix |
| --- | --- | --- |
| F5 | Official capitals were marked wrong (Kotte, Lobamba, Putrajaya), and Israel's answer key took a side. | Those capitals are accepted. **WM decision: Israel accepts Jerusalem and Tel Aviv.** |
| F6 | Scoring wasn't shown before the first question when playing from Home. | Home's Daily and Classic cards show a visible scoring line. |
| F7 | Phones scrolled sideways (round header; later, long source links in Learn). | The header wraps, grid children can shrink, and links wrap. Tested on every screen. |
| F8 | Two tabs overwrote each other's progress. | Progress is re-read and merged when it's saved. |
| F9 | The "Level up!" badge had 3.19:1 contrast. | It uses the band colour pair from the tokens. |
| F10 | Text buttons, the Home link and summaries were under 44 px. | All are now 44 px or more. |
| N1 | A new player's first round earned its XP twice. | XP and the old streak are converted once, when the store loads. |
| N2, N12 | A Daily finished after midnight, or finished after today's, broke the streak. | A Daily started on its own day still counts. The streak is **replayed from the days that counted, in date order**, so finishing order never matters. Round 6 checked this with 3,000 random plans across both scopes. |
| N6 | A hint seen in one tab didn't cost anything in another. | Hints are shared across tabs; Submit scores with them, and merging re-applies the penalty. |
| N14 | A Daily screen left open overnight started yesterday's puzzle, which no longer counted. | Unstarted Daily screens move to the new Daily at 00:00 UTC, and a stale Play goes to today's Daily. |
| N15 | After midnight there was no way back to yesterday's started Daily, though it still counted. | Home shows "Finish yesterday's Daily (still counts for your streak)" for either scope. |

### P2 fixed

- **Dates:** impossible or ancient Daily dates go to today with the correct URL (F11).
- **Labels:** each map has one consistent label (F14).
- **Wording:**
  - "1 miss" instead of "1 misses" (F16).
  - Past Dailies say they're past and link to today's (N4, N16).
  - The wording is right for a Daily started before midnight (N7).
- **Stale screens:**
  - Stale intro tabs refresh (N8).
  - Home refreshes and rolls over at midnight (N11).
- **Tap targets:** Learn's neighbour links are 44 × 44 (N9).
- **Streak display:** the streak stays visible while yesterday's Daily can still save it (N17).
- **Midnight move:** after the automatic move to the new Daily, the heading takes focus, the move is announced, and Back doesn't return to yesterday.
- **README:** the scoring section now describes the 5,000-point system.

### P2 deferred (known, not blocking)

- The same place sometimes appears on consecutive days' Dailies.
- "Best round" mixes Classic, Daily and Pinpoint.
- Traditional 台灣, "14亿人" and 平方米 aren't parsed.
- Classic has a single saved-round slot (starting a China round drops an unfinished World one).
- With no backend, answers can be worked out from storage or the shipped code. This was accepted as inherent.

## Checks at the gate

| Check | Result |
| --- | --- |
| `npm test` | **49/49** |
| `npm run test:e2e` (Playwright: desktop, phone, no-WebGL) | **43/43** |
| axe (WCAG 2.2 A/AA) | **0 violations**: every screen in critic round 7, desktop and phone, light and dark |
| Lighthouse mobile, Home (simulated 4G, 4× CPU) | Performance **99**, Accessibility **100**, Best practices **100**; FCP 1.4 s, **TTI 2.0 s** (budget 2.5), TBT 20 ms, **CLS 0** |
| Main JS | **98.5 kB** gzip (budget 150); the globe chunk is lazy |
| Third-party requests | **None** (checked by e2e and by every critic round) |

## Not covered by the gate

- A manual screen-reader pass (VoiceOver or NVDA). Critics checked the DOM and live-region text only.
- A real mid-range phone. Performance was measured with Lighthouse throttling on an M1, and the globe's frame rate on real devices is unmeasured.
- Mouse picking on the globe in automation: synthetic clicks don't move the globe's pointer. Keyboard picking is covered, and mouse picking was checked by hand.
