# Geofusion: leaderboard and a closed beta (plan only, no code yet)

8 Dec 2026, revised the same day for a closed beta. For WM to review. Nothing here is built until you approve it. Questions for you are marked **WM** and collected at the end.

**Change of approach (WM, 8 Dec 2026):** the app goes to invited adult beta testers only. Joining the beta is the agreement: testers agree upfront that the beta records how they play. There is no separate usage-stats switch during the beta; leaving the beta deletes everything. What has to change for a public launch is in "Before public launch".

**Decisions (WM, 8 Dec 2026):** welcome text version 2; keep everything 12 months; the detail page shows a name only, no email (an address would be scraped); error reports are recorded; a start token for the Daily; a verified weekly Daily points board replaces the XP board; staging and previews share one database; the account stays on Workers Free; after the beta, records of play are opt-in; no `noindex` on the live site. **Leaving the beta also resets everything on the device.**

## The beta: joining, what it records, leaving

### Welcome screen on first launch

> **Changed by WM, 8 Dec 2026 (after review of PR #76); this replaces the bullets below where they differ:**
> - Home loads first. The join prompt is a smaller, see-through window over the Home globe, with the **short text (version 3)**, "For adults (18+)" and the "What the beta collects" link.
> - **Not now** sends the tab to google.com and the app doesn't start. Nothing is stored, so the prompt shows again next time.
> - **Opening a deep link directly** (any screen but Home, such as a shared Daily link) **joins the beta automatically and silently**, with a made-up name. I flagged that this records people, possibly including uninvited people or under-18s who receive a shared link, without telling them at the time; WM decided to go ahead for the closed beta. Leave the beta and the detail page stay available in Results.


- **Shown once, before anything is sent,** on a tester's first visit (and again when what the beta records changes, see "Versions of the text").
- **Title:** "Welcome to the Geofusion beta". The text says what the beta records, what it doesn't, where it's kept, for how long, and how to leave. Five versions of the text are compared below; the recommended one fits on a 375×548 screen without scrolling.
- **Buttons:** **Join the beta** and **Not now**, with a **What the beta collects** link to the detail page.
- **Framing:** it reads as taking part in a beta, not a tracking prompt. Plain, friendly, specific; no legal words.
- **Legal basis (to put in the detail page, not the welcome screen):** the records are part of the beta service the tester asked to join (contract), or the legitimate interest of improving the app with people who chose to test it. This is not legal advice: UK and EU rules on reading and storing data on a device (PECR, ePrivacy) can still apply to the device key and to analytics. For a small, invited, adult beta with clear information and one-tap deletion the risk is low, but check the ICO's guidance on analytics before inviting people. The UK Data (Use and Access) Act 2025 adds an exception to PECR for analytics that improve a service, with a simple way to object; check whether it is in force by then.
- **Not now:** the app works as today on that device, and nothing is sent: no device key, no events, no posts. Leaderboard buttons are hidden. **Join the beta** stays available in Results.

### What the beta records, and what it doesn't

| Recorded | Not recorded |
|---|---|
| Each round finished: game, World or 中国, score, number of questions, time taken | Email address |
| Daily answers and score, when the tester posts them | Location, contacts, photos, anything from other apps or sites |
| Player name (made-up or own) and leagues joined | IP address (rate limits use a hash kept in memory only, never stored) |
| Errors the app runs into (message and screen, no personal data) | Advertising ids, fingerprints; nothing goes to third parties or advertisers |
| Device type (phone, tablet, computer, from screen size) and app version | Progress kept on the device (it is never uploaded; leaving the beta wipes it) |
| Which version of the welcome text the tester accepted, and when | |

- **Where:** Geofusion's own Cloudflare account. D1 database with location hint **Western Europe**; no other company receives the data.
- **How long:** **12 months** from when it was recorded (decided), then deleted automatically by a daily clean-up. Leaving deletes it at once.
- **Usage events go to D1, not Analytics Engine, during the beta.** Analytics Engine can't delete one person's events, so "leaving deletes everything" would not be true. Events are stored in a D1 `events` table keyed by the tester's player id and deleted with the rest. Analytics Engine is used only for anonymous counts with no id (requests, errors per release), which are not about anyone, and only if the Workers Free account includes it (see "What you would set up"); otherwise it is left out of the beta.

### Versions of the text

- The app holds `BETA_TERMS_VERSION` (1, 2, …) and a short "what changed" list per version.
- Joining stores the accepted version and time on the device and on the server (`players.terms_version`, `players.terms_accepted_at`).
- When a release records something new, the version goes up. A tester on an older version sees the welcome screen again, headed "What the beta records has changed", with the change listed first. Until they accept, nothing more is sent; **Leave the beta** is offered on the same screen.
- Wording-only changes that record nothing new don't bump the version.

### Leaving the beta

**Decided (WM): leaving resets the device too.** If progress stayed on the phone, a tester could reasonably doubt that the server copy had really gone. Wiping both makes the deletion visible.

- **Results → Leave the beta.** Confirmation: "Leave the beta? This deletes everything: your scores, name, leagues and records of play on the server, and all your progress on this device. You'll start again from the beginning. This can't be undone." Buttons **Leave and delete everything** and **Stay**.
- **Order:**
  1. The server deletes the player row and everything linked to it in one transaction (scores, Daily starts, events, league memberships, reports).
  2. Only when the server confirms, the app clears all of its own storage: the `geofusion-v3` store (progress, cards, Passport, Dailies, XP, settings), the device key, the accepted text version and any other `geofusion*` keys.
  3. The app reloads to a fresh first launch, and the welcome screen shows a note above it: "You've left the beta. Everything has been deleted, on the server and on this device."
- **If the server can't be reached,** nothing is deleted anywhere and the app says "Couldn't reach Geofusion. Nothing has been deleted; try again when you're online." Deleting only the device copy would give exactly the false impression this is meant to avoid.
- **An old backup file** made with Export before leaving still holds the old device key. If it is imported later, the server no longer knows that key, so the app drops it and treats the player as not in the beta.
- A tester can rejoin later as a new player.
- **This replaces the usage-stats switch** from the earlier draft.

### Detail page: "What the beta collects"

A short page reached from the welcome screen and from Results. Sections:

1. **Who runs the beta:** WM. Name only, no email address on the page, because a published address would be scraped. "To ask about your data, contact me the way you received your invite."
2. **What's recorded and what isn't:** the table above, in plain words.
3. **Why:** to find bugs and see which games work, so they can be improved. The legal basis in one sentence.
4. **Where and for how long:** Cloudflare, Western Europe, 12 months, then deleted. Error reports included.
5. **Leaving and deletion:** how to leave, that it deletes everything at once on the server and on the device, and that anything else can be asked through the person who invited them.
6. **Adults only:** the beta is for people aged 18 or over.
7. **Version and date** of the text.

### Adults only

- The invite says: "The Geofusion beta is for adults (18+)."
- The welcome screen repeats it in one short line (variants 1 and 2) or on the detail page (variants 3 to 5). Because the address isn't gated, people who weren't invited see only the welcome screen, so keeping the line on it matters more.
- No age gate in the app.

## Invites: no gate

**Decided (WM, 8 Dec 2026):** no invite codes and no Cloudflare Access on the live site. WM shares the address with testers directly.

- **Anyone who opens the address,** invited or not, sees the same welcome screen and joins on the same terms. Nothing is recorded for anyone who taps **Not now**.
- **Leakage** to people who weren't invited is expected to be very limited.
- **Adults only** rests on the invite message and the line on the welcome screen. Someone who wasn't invited won't have seen the invite, so the welcome text should keep the "For adults (18+)" line (versions 1 and 2 have it on screen).
- **Nothing changes in Cloudflare** for invites. Staging and PR previews stay behind Access (only your email).
- **Search engines:** the live site is **not** sent with `noindex` (decided). Staging and previews keep theirs.
- **Removing a tester:** there is no list to remove them from; they leave the beta in Results, or ask WM to delete their data.

## The leaderboard: what the tester sees

Only testers who have joined the beta see any of this.

- **After a Daily:** the summary gets a **Post my score** button. Posting is never automatic, and the Daily works exactly as today without it.
- **The first post** opens a short sheet:
  - It shows a made-up name, such as "Amber Heron 27", with a button to pick another. That name is the anonymous default.
  - **Use my own name** (optional) lets the player type a name instead. It is simply a choice: every tester already agreed to what the beta records when they joined.
  - **Post** and **Not now**.
- **After posting:** "You beat 64% of players today (World #12)", then the top 10, the player's own row and a link to the boards.
- **A Boards screen,** reached from Results:
  - Today's Daily, World and 中国 (separate boards).
  - This week: a streak board and a weekly Daily points board.
  - Friend leagues.
- **Friend leagues:**
  - **Create a league** gives a 6-character code, such as `K7QX2M`, to share.
  - **Join a league** asks for a code.
  - Each league shows its own Daily and weekly boards.
  - A player can leave a league at any time.
- **In Results:**
  - Change name.
  - **Leave the beta**, which deletes everything on the server and on the device (see "Leaving the beta").

## How it works

### Where it runs

Cloudflare Pages Functions in the same Pages project, under `/api/*`. This keeps every request same-origin, so the "no third-party requests" rule still holds. It is the app's first server code, so it needs your approval (as the plan asks).

- `public/_routes.json` limits Functions to `/api/*`. Static files stay free and never wake a Function.
- **Storage:** D1 (SQLite) for players, scores and leagues.
- **Records of play:** a D1 `events` table, so they can be deleted per tester. Analytics Engine only for anonymous counts with no id.
- **Rate limits:** see below.

### Identity: a device key, no accounts

- **On joining the beta,** the app makes a random 256-bit secret, the device key, and keeps it in localStorage with the rest of the progress.
- **The server never stores the key itself,** only its SHA-256 hash. It gives the player a separate public id, a random 64-bit number, which is the only id that appears on boards.
- **Lost key:** clearing Safari data loses the key, and with it the leaderboard identity. Progress Export/Import (now in Results) carries the key, so a restored backup keeps the same player.
- **Moving to a new phone:** Export/Import is the only way. There is no recovery without an account, by design.
- **No other identifiers:** no email, no IP address stored, no fingerprinting.

### The server re-scores the Daily

The Daily is deterministic: `buildDailyQuestions(scope, units, day)` uses a seed from the scope and the UTC day, with units sorted by id. The server runs the same code.

1. **The client sends** the scope, the day, the data version (a hash of the registry file it played with), and per question the raw answer:
   - typed text for capital, name and Chinese name;
   - the number for population and area;
   - the tapped point (lng, lat) for location;
   - the picked id for outline;
   - whether a hint was used.
2. **The server checks the request:**
   - The day must be today in UTC, with a grace of 1 hour after midnight for rounds started before it.
   - The data version must match the deployed registry. If it doesn't, the server answers "please reload" and does not score from a different dataset.
   - The scope must be valid.
3. **It rebuilds the 5 questions** from the deployed registry and scores each answer with the same `engine/scoring.ts` and `engine/questions.ts` code the app uses. The engine is pure TypeScript with no DOM, so it can be shared.
4. **It stores the server's score,** never the client's total. If the two differ, the server's wins, and the mismatch is counted in the server's own (non-player) stats as a sign of a bug or tampering.
5. **One post per player, scope and day** (a unique key). A second post returns the first result.

**Limits of this approach:**
- Re-scoring stops forged totals. It cannot stop someone looking answers up in another tab. That is accepted for a friendly game.
- **Start token: decided (WM).** See below.

### Start token: slow or looked-up answers

- **When question 1 of a Daily opens,** a tester who has joined the beta sends `POST /api/daily/:scope/:day/start`. Players who haven't joined send nothing.
- **The server** stores one row per player, scope and day (`daily_starts`) with the server's own time, and returns a random start id. A second start for the same Daily returns the first one, so reloading doesn't reset the clock.
- **Each question's time** is also recorded on the device (from the question appearing to the answer) and sent with the post.
- **When the Daily is posted** with that start id, the server compares its own elapsed time with the per-question times:
  - **Too fast:** the whole Daily in under 10 seconds is rejected as not humanly possible.
  - **Too slow:** if the post arrives more than **10 minutes** after the start, or any one question took more than **90 seconds**, the score is kept for the tester but marked **untimed** and left off the public Daily board, the weekly points board and "you beat N%". The tester sees: "Took a while? Scores over 10 minutes don't go on the board, so everyone's playing the same game." Leagues show it with a small clock icon.
  - **No start id** (for example, the start request failed while offline): the same as too slow, untimed.
- **Limits:** a determined cheat can still look up answers quickly in another tab. The token raises the bar for slow look-ups, which is the common case.
- **Cost on Workers Free:** one extra request per Daily per tester, well within 100,000 a day.
- **Limits decided (WM, 8 Dec 2026):** under 10 seconds rejected; 10 minutes for the whole Daily; 90 seconds a question. Review them from two weeks of beta data: how many Dailies come out untimed, and the spread of per-question times. The limits are server constants, so changing them needs no app release.

**Tests:**
- A parity test scores 365 days × 2 scopes of recorded answers on both the client and the Functions build. Every total must match.
- The scoring code is imported by both builds, never copied.

### Boards

| Board | Source | Verified? |
|---|---|---|
| Daily, World and 中国 | Re-scored posts | Yes |
| "You beat N% today" | `count(score < mine) / count(*)` for that scope and day | Yes |
| Weekly streak | Consecutive posted Dailies, counted on the server | Yes, but it counts only posted Dailies, not every Daily played |
| Weekly Daily points | The sum of this week's re-scored Dailies, both scopes; untimed scores don't count | Yes |
| Friend league | The same boards, filtered to league members | As above |

- **The XP board is replaced (decided):** XP is earned in every mode on the device and can't be checked, so the weekly board is **Daily points**, the sum of this week's re-scored Dailies. XP stays on the device, as today.
- **Weeks** run Monday 00:00 UTC to Sunday, like the Daily's UTC day.
- **Board size:** the top 100, plus the player's own row and rank.

### Names

- **Made-up names:** adjective + animal + 2-digit number, from a small curated word list shipped with the app. The server checks the name is on the list.
- **Custom names:**
  - 2 to 20 characters.
  - Letters, digits, spaces and `-` `'` `.` only, from Latin, CJK and common accented letters.
  - Normalised with NFKC.
  - Checked against a blocklist (English and Chinese).
- **Reporting:** a "Report name" link on each row. A reported name is shown as its made-up name until reviewed.
- **Changes:** at most one name change per day.

### Records of play (during the beta)

- **One event per round finished,** sent in a small batch when the round ends (or on the next visit if offline): the game, the scope, the score, the number of questions, the time taken, the device type and the app version, plus the tester's player id.
- **Errors:** the message, the screen and the app version, from the error boundary added in Wave 2. Never answers, place names, the device key or an IP address.
- **Stored in D1** (`events`), deleted after 12 months or when the tester leaves. Error reports are included (decided).
- **Earlier draft:** a custom name required the usage-stats opt-in. That rule is gone: in the beta everyone has agreed upfront, so the name is just a choice.

### Rate limits and abuse

- **Per device-key hash and per hashed IP** (the hash is kept in memory only, never stored):
  - Posts: 10 per minute and 50 per day per key; 100 per hour per IP.
  - League creation: 5 per day per key. League joins: 20 per day.
  - Name changes: 1 per day.
- **How the limits are enforced:** with Cloudflare's rate-limiting binding if Pages Functions supports it in your plan. Otherwise with a small D1 counter table (`key, window, count`) cleaned up daily. Both are checked before any scoring work.
- **Request limits:** request bodies capped at 4 KB, and JSON validated against a strict schema.
- **League limits:** at most 50 members per league, and at most 10 leagues per player.

### Data model (D1)

```
players(id INTEGER PK, key_hash BLOB UNIQUE, name TEXT, name_kind TEXT,
        terms_version INTEGER, terms_accepted_at, created_at, name_changed_at, reported INTEGER)
events(player_id, at, kind TEXT, app_version TEXT, data TEXT)     -- index (at), (player_id)
daily_starts(player_id, scope, day, start_id TEXT UNIQUE, started_at, PRIMARY KEY(player_id, scope, day))
daily_scores(player_id, scope, day, score INTEGER, max INTEGER, per_question TEXT, data_version,
             posted_at, untimed INTEGER, PRIMARY KEY(player_id, scope, day))  -- index (scope, day, untimed, score)
leagues(id INTEGER PK, code TEXT UNIQUE, name TEXT, owner_id, created_at)
league_members(league_id, player_id, joined_at, PRIMARY KEY(league_id, player_id))
rate_counters(key TEXT, window TEXT, count INTEGER, PRIMARY KEY(key, window))  -- only if needed
```

- **Retention:**
  - Everything (scores, events) is kept for 12 months, then deleted by a daily clean-up job.
  - Players with no activity for 12 months are deleted.
  - **Leave the beta** removes the player row and everything linked to it at once.

### API (all JSON, same origin)

| Method and path | Purpose |
|---|---|
| `POST /api/beta/join` | Join: device key hash, name and accepted text version; returns the public id |
| `POST /api/beta/accept` | Accept a newer text version |
| `PATCH /api/player` | Change name (authenticated by the device key) |
| `DELETE /api/player` | Leave the beta: delete all data for this key (the app then clears the device) |
| `POST /api/events` | A batch of records of play (at most 20 per request) |
| `POST /api/daily/:scope/:day/start` | Start the Daily's clock; returns a start id |
| `POST /api/daily/:scope/:day` | Post answers, per-question times and the start id; returns score, rank and "you beat N%" (or that it's untimed) |
| `GET /api/board/daily/:scope/:day` | Top 100 (+ your row if a key is sent) |
| `GET /api/board/week/:kind` | `streak` or `points` |
| `POST /api/league` · `POST /api/league/join` · `DELETE /api/league/:code/me` | Create, join, leave |
| `GET /api/league/:code` | League boards |
| `POST /api/report-name` | Report a name |

**Authentication:** an `Authorization: Device <key>` header. The server hashes the key and looks it up. Board responses are cached at the edge for 30 s.

### Environments

| | Production | Staging and PR previews |
|---|---|---|
| Address | geofusion.pages.dev | staging.geofusion.pages.dev, pr-N.geofusion.pages.dev (behind Cloudflare Access) |
| D1 | `geofusion` | `geofusion-staging` |
| Analytics Engine dataset (anonymous counts only) | `geofusion_usage` | `geofusion_usage_staging` |
| Bindings | Pages "Production" environment | Pages "Preview" environment |

- **Staging and previews share one database.** Pages gives a project only two binding environments, so staging and all PR previews use the same staging database and dataset.
- **Shared is fine (decided).** The staging database can be wiped and re-seeded by a script when needed.
- **Bindings live in `wrangler.toml`** (`[env.production]` and `[env.preview]`) in the repo, so they are reviewed in PRs. Once `wrangler.toml` exists, Pages ignores bindings set in the dashboard.
- **Schema changes** are numbered migrations (`migrations/0001_init.sql` …). CI applies them to `geofusion-staging` on merge to `staging`, and to `geofusion` on merge to `master`.

## What you would set up in Cloudflare

1. **D1 → Create database** twice: `geofusion` and `geofusion-staging`. Send me both database ids for `wrangler.toml`; they are not secret.
2. **Analytics Engine:** no step in the dashboard. A dataset is created on its first write once it is bound (`geofusion_usage`, `geofusion_usage_staging`). The account stays on **Workers Free** (decided); check under Workers & Pages → Analytics Engine whether it's offered there. If it isn't, the beta leaves it out: records of play are in D1 anyway, and only the anonymous counts are lost.
3. **API token:** edit the token behind the `CLOUDFLARE_API_TOKEN` secret and add **Account → D1 → Edit**, so CI can run migrations. It already has Pages edit.
4. **Reading the anonymous counts:** a separate read-only token with **Account → Account Analytics → Read**, for the Analytics Engine SQL API. It is kept only on your machine, not in GitHub. Records of play are read from D1 with `wrangler d1 execute`.
5. **Plan limits to check:**
   - Workers Free gives 100,000 Function requests a day, and only `/api/*` counts.
   - D1 Free gives 5 GB and 5 million row reads a day.
   - D1 Free also allows 100,000 row writes a day. A tester writes about 10 rows a day (events, a start, a post), so this is ample for a beta.
   - The account stays on Workers Free (decided). Workers Paid ($5 a month) would only be needed if the beta grows a lot.
6. **Rate limiting:** on Workers Free, use the D1 counter table; no setup needed.
7. **Access:** the existing preview protection also covers `/api/*` on staging and previews. Nothing extra is needed.

## Before public launch

When the beta ends and the site opens to everyone, joining is no longer a choice someone made by accepting an invite, so the beta's approach has to change:

- **Undo the beta's entry rules:** no redirect away for people who decline, and no silent joining from deep links; everyone who is recorded must have been told first.
- **Consent can't be bundled any more.** Using the app, or choosing a name, must not be conditional on sharing records of play. Records of play become their own choice, **opt-in** (decided): off until the player turns it on.
- **The leaderboard stays opt-in** through **Post my score**, as in the beta.
- **A proper privacy note:** who runs Geofusion, what is collected and why, legal basis for each item, retention, rights (access, deletion, objection), contact, and the date. Linked from the first-launch screen, Results and the leaderboard sheet.
- **Do Not Track and Global Privacy Control:** if the browser sends `Sec-GPC: 1` (or `navigator.globalPrivacyControl` is true) or `DNT: 1`, treat it as "no" to records of play and don't ask. Show "Your browser asks sites not to track you, so Geofusion doesn't record how you play" in Results.
- **Children:** a public geography game will attract under-18s. The UK Children's Code (Age Appropriate Design Code) then applies: high-privacy defaults, no nudges to share, and care with names on public boards (for example made-up names only for anyone who doesn't confirm they're an adult). Plan this before launch.
- **Beta data:** delete all beta data at launch, or ask testers whether to keep their scores. Default: delete.
- **Leaving resets the device** in the beta. After launch, opting out of records of play should not wipe progress; only deleting the leaderboard identity should. Decide the public wording then.
- Staging and previews keep `noindex` and stay behind Access; the live site never had it.
- **Name moderation** needs to scale: the blocklist and report flow, plus a way for WM to review reports.
- **Analytics Engine** could take over aggregate stats for players who haven't opted in, only if events carry no id.

## Welcome text: five versions

All five say that play is recorded, that leaving deletes the data, and where to find the detail. Each mock-up is at 375×548 (iPhone SE size), with the buttons fixed at the bottom so **Join the beta** is always visible.

| | Version | Fits at 375×548? |
|---|---|---|
| 1 | Full: every item listed, plus storage, retention and leaving | No: 282 px scroll below the fold |
| 2 | Standard: grouped bullets | **Yes** |
| 3 | Short: 2 short paragraphs | Yes |
| 4 | Very short: 2 lines, details behind the link | Yes |
| 5 | One line with a link | Yes |

<table><tr>
<td align="center"><img src="https://github.com/wmyoon/Geofusion/blob/docs/leaderboard-plan/docs/screenshots/leaderboard-plan/consent-v1-375x548.png?raw=true" width="180" alt="Version 1, full"><br>1 Full</td>
<td align="center"><img src="https://github.com/wmyoon/Geofusion/blob/docs/leaderboard-plan/docs/screenshots/leaderboard-plan/consent-v2-375x548.png?raw=true" width="180" alt="Version 2, standard"><br>2 Standard</td>
<td align="center"><img src="https://github.com/wmyoon/Geofusion/blob/docs/leaderboard-plan/docs/screenshots/leaderboard-plan/consent-v3-375x548.png?raw=true" width="180" alt="Version 3, short"><br>3 Short</td>
<td align="center"><img src="https://github.com/wmyoon/Geofusion/blob/docs/leaderboard-plan/docs/screenshots/leaderboard-plan/consent-v4-375x548.png?raw=true" width="180" alt="Version 4, very short"><br>4 Very short</td>
<td align="center"><img src="https://github.com/wmyoon/Geofusion/blob/docs/leaderboard-plan/docs/screenshots/leaderboard-plan/consent-v5-375x548.png?raw=true" width="180" alt="Version 5, one line"><br>5 One line</td>
</tr></table>

### 1. Full

> **Welcome to the Geofusion beta**
>
> Thanks for testing Geofusion. Taking part means the app records how you play, so I can fix things and make it better.
>
> **What the beta records**
> - Each round you finish: the game, World or 中国, your score and how long it took
> - Your Daily answers and score, when you post them
> - Your player name and any leagues you join
> - Errors the app runs into
> - Your type of device (phone, tablet or computer) and the app version
>
> **What it doesn't record**
> - Your email, contacts or location
> - Your IP address
> - Anything from other apps or websites. No ads, no third parties.
>
> **Where it's kept, and for how long**
> On Geofusion's own Cloudflare storage, for 12 months. Then it's deleted.
>
> **Leaving**
> Results → Leave the beta deletes everything straight away: on the server and all your progress on this device.
>
> The beta is for adults (18+). [What the beta collects]
>
> [Not now] [Join the beta]

### 2. Standard (chosen)

> **Welcome to the Geofusion beta**
>
> Taking part means the app records how you play, so I can make it better.
> - **Recorded:** rounds you finish (game, score, time), Daily posts, your player name, errors, device type.
> - **Never recorded:** your email, location, IP address or contacts. No ads, no third parties.
> - **Kept** for 12 months on Geofusion's Cloudflare storage.
> - **Leave any time** in Results: everything is deleted at once, on the server and on this device.
>
> For adults (18+).
>
> [Not now] [Join the beta]
> [What the beta collects]

### 3. Short

> **Welcome to the Geofusion beta**
>
> As a tester, the app records how you play (rounds, scores, your player name, errors and type of device) to help me improve it. Never your email, location or IP address.
>
> It's kept for 12 months. Leave any time in Results and it's all deleted, here and on the server.
>
> [Not now] [Join the beta]
> [What the beta collects]

### 4. Very short

> **Welcome to the Geofusion beta**
>
> The beta records how you play, to help improve Geofusion.
> Leave any time in Results and everything is deleted.
>
> [Not now] [Join the beta]
> [What the beta collects]

### 5. One line

> **Welcome to the Geofusion beta**
>
> The beta records how you play; leave in Results to delete it all.
>
> [Not now] [Join the beta]
> [What the beta collects]

### Chosen: version 2 (WM, 8 Dec 2026)

- It is the most specific version that still fits on a 375×548 screen without scrolling: what is recorded, what never is, where, how long, and how to leave, each in one line.
- Being specific is what makes "joining is the agreement" fair. Versions 4 and 5 put all of that behind a link, so a tester joins without seeing what is recorded.
- Version 3 is a good fallback if the screen feels busy; it drops "where" and the adults line (both stay on the detail page).
- Version 1 needs scrolling on an iPhone SE, so it belongs on the detail page rather than the welcome screen.
- **With no invite gate,** version 2 also keeps the "For adults (18+)" line on screen for anyone who finds the address.

## Build order (each a PR, nothing merged without your OK)

1. **Shared engine for Functions:** make `engine/` and `lib/` importable by a Functions build. Add the client/server parity test. No visible change.
2. **API skeleton:** `wrangler.toml`, migrations, players and Daily posting with re-scoring and rate limits. Unit tests run with `wrangler pages dev` locally (no new service), then on a PR preview against `geofusion-staging`.
3. **Beta welcome, detail page, Leave the beta and records of play.** Version 2 of the text; versioned acceptance; leaving resets the device after the server confirms. Nothing is sent before **Join the beta**.
4. **Start token** with the Daily post.
5. **Post my score UI:** the sheet, "you beat N%" and the top 10.
6. **Boards screen:** daily boards, weekly boards and leagues.

## Questions for WM

Decided on 8 Dec 2026: custom name is simply a choice; no invite gate; welcome text 2; 12 months; name only on the detail page; error reports yes; weekly Daily points instead of XP; start token yes; shared staging database; Workers Free; opt-in after the beta; no `noindex` on the live site; leaving resets the device.

Also decided: start token limits 10 s / 10 min / 90 s, reviewed after two weeks of beta data; the detail page names WM.

No questions are open. The plan is ready for your approval.
