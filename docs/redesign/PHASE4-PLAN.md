# Phase 4 plan: phone only, one screen, no vertical scrolling

WM, 6 Dec 2026:

> App layout should be optimised for phone use only. Think harder about the phone design to avoid
> vertical scrolling. Use horizontal carousel scrolling where possible and permanent buttons for
> navigation on all screens for consistency.
> + − reset buttons for map navigation should be justified right.
> The labelled map is too messy and unreadable. Find a simpler solution.
> Largest area first and largest population first buttons are redundant — use clickable column
> headings for sort order.

## Design target

The design target is iPhone Safari with its toolbars showing: **390×664** (iPhone 13–15) and **375×548**
(SE). These are the sizes a real phone leaves for the page, not the full screen sizes we tested against before.
Every screen must fit inside that frame with no page scroll. A long list (tables, A–Z) may scroll
**inside its own panel**. That is the only vertical scrolling left.

Desktop is not designed for. **WM chose (6 Dec 2026):** it shows the same phone column, centred, at most
480 px wide. PR screenshots are phone-only from now on (390×664, plus 375×548 where it's tight).

## Survey (before), page height at 390×664

| Screen | Height | Screens |
| --- | --- | --- |
| All six round screens | 664 | 1.0 ✓ |
| Home | 771 | 1.2 |
| Learn (explore) | 932 | 1.4 |
| Classic / Daily / Pinpoint / Review intro | 1300–1434 | 2.0–2.2 |
| Learn → a place | 1599 | 2.4 |
| Passport | 1706 | 2.6 |

Navigation differs from screen to screen today:
- a top Play | Learn bar, plus a second Explore | Tables | Passport row inside Learn;
- a ← arrow during a round, plus a "Quit round" link;
- a "Home" button at the foot of Passport.

## The frame (every screen)

```
┌──────────────────────────────┐
│ title · World|China switch   │  top bar, 48 px (in a round: ← · mode · Q2/5 · score)
├──────────────────────────────┤
│                              │
│  content: fills the gap,     │  never taller than the gap; carousels go sideways
│  never scrolls the page      │
│                              │
├──────────────────────────────┤
│ [primary action, if any]     │  Start / Submit / Next, pinned
├──────────────────────────────┤
│ ▶Play  📖Learn  ☰Tables  ◎Passport │  permanent tab bar, 56 px + safe area
└──────────────────────────────┘
```

- **Permanent tab bar** at the foot: Play · Learn · Tables · Passport. It is the same on every
  screen except inside a round. It replaces the top Play|Learn bar, Learn's second row of links, and Passport's Home button.
  The World|China switch stays in the top bar.
- **Layout:** the app is a `100dvh` grid (top bar / content / action / tabs), so nothing pushes the page taller. The
  content area measures itself, and maps and outlines size to the space that's left.

## Screen by screen

- **Home (Play):**
  - globe hero shrinks to about 30% of the height;
  - region chips stay a carousel;
  - Daily card;
  - mode cards become a **horizontal carousel**: two cards in view, the next one peeking, snap
    scrolling, and dots;
  - the level bar is one line;
  - the attribution line moves to Learn → About the data.
- **Mode intros (Classic, Daily, Pinpoint, Review):**
  - one screen: title, a two-line description and the pinned Start button;
  - the full scoring rules sit behind a "How scoring works" sheet;
  - the progress panel becomes a carousel of small cards, one per question type.
- **Learn:**
  - the map takes the top half;
  - below it, the selected place shows as **swipeable cards**: Overview (outline, capital, population, area)
    → Neighbours → Facts;
  - search becomes a field in the top bar, and the A–Z list opens as a sheet that scrolls inside itself.
- **Tables:**
  - Capitals | Area and population;
  - the table scrolls inside its panel and its header stays put;
  - **column headings sort the table**: Name, Capital, Area, Population (tap again to reverse, with `aria-sort`);
  - the "Largest area first" / "Most people first" buttons go.
- **Labelled map → tap to name (WM chose, 6 Dec 2026):** the separate labelled map goes. Learn's map
  shows no labels; tapping a place highlights it and names it (and its capital) in a strip under the map.
  Tapping a table row shows that place on Learn's map.
- **Passport:**
  - stamped count and medals on one line, with a small globe;
  - regions become a **carousel** of cards;
  - "How stamps and medals work" becomes a sheet.
- **Rounds:**
  - these already fit;
  - **no tab bar during a round (WM chose, 6 Dec 2026):** rounds keep the full height, the top bar's ←
    leaves the round (it stays resumable), and the tab bar comes back on the summary;
  - "Quit round" goes, because ← in the top bar does the same.
- **Map controls:** + − Reset are **right-aligned** on every map (Pinpoint, Characters, Learn).

## Tests

- e2e: every route, at 390×664 and 375×548, has `scrollHeight <= innerHeight`. The tab bar is visible
  and the same on every screen. Primary actions are on screen.
- Sort tests: tapping a heading sorts and sets `aria-sort`; tapping it again reverses the order.
- Axe on the new tab bar, carousels (keyboard: arrow keys and visible focus) and sheets.

## Delivery

One branch, `phase4/phone-layout`, with one commit per part:
- 4a: frame and tab bar;
- 4b: Home and intros;
- 4c: Learn;
- 4d: Tables, sorting and the map decision;
- 4e: Passport;
- 4f: map controls.

It ships as one PR with 390×664 screenshots, rather than six stacked PRs. Then Gate 4, the usual playtest
and critic loop at phone sizes.
