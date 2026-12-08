# Geofusion: leaderboard and a closed beta (plan only, no code yet)

8 Dec 2026, revised the same day for a closed beta. For WM to review. Nothing here is built until you approve it. Questions for you are marked **WM** and collected at the end.

**Change of approach (WM, 8 Dec 2026):** the app goes to invited adult beta testers only. Joining the beta is the agreement: testers agree upfront that the beta records how they play. There is no separate usage-stats switch during the beta; leaving the beta deletes everything. What has to change for a public launch is in "Before public launch".

## The beta: joining, what it records, leaving

### Welcome screen on first launch

- **Shown once, before anything is sent,** on a tester's first visit (and again when what the beta records changes, see "Versions of the text").
- **Title:** "Welcome to the Geofusion beta". The text says what the beta records, what it doesn't, where it's kept, for how long, and how to leave. Five versions of the text are compared below; the recommended one fits on a 375×548 screen without scrolling.
- **Buttons:** **Join the beta** and **Not now**, with a **What the beta collects** link to the detail page.
- **Framing:** it reads as taking part in a beta, not a tracking prompt. Plain, friendly, specific; no legal words.
- **Legal basis (to put in the detail page, not the welcome screen):** the records are part of the beta service the tester asked to join (contract), or the legitimate interest of improving the app with people who chose to test it. This is not legal advice: UK and EU rules on reading and storing data on a device (PECR, ePrivacy) can still apply to the device key and to analytics. For a small, invited, adult beta with clear information and one-tap deletion the risk is low, but check the ICO's guidance on analytics before inviting people. The UK Data (Use and Access) Act 2025 adds an exception to PECR for analytics that improve a service, with a simple way to object; check whether it is in force by then.
- **Not now:** the app works as today on that device, and nothing is sent: no device key, no events, no posts. Leaderboard buttons are hidden. **Join the beta** stays available in Results.

### What the beta records, and what it doesn't

| Recorded | Not recorded |
|---|---|
| Each round finished: game, World or 中国, score, number of questions, time taken | Email address (see "Invites" for Cloudflare Access) |
| Daily answers and score, when the tester posts them | Location, contacts, photos, anything from other apps or sites |
| Player name (made-up or own) and leagues joined | IP address (rate limits use a hash kept in memory only, never stored) |
| Errors the app runs into (message and screen, no personal data) | Advertising ids, fingerprints; nothing goes to third parties or advertisers |
| Device type (phone, tablet, computer, from screen size) and app version | Progress on the device itself stays on the device, as today |
| Which version of the welcome text the tester accepted, and when | |

- **Where:** Geofusion's own Cloudflare account. D1 database with location hint **Western Europe**; no other company receives the data.
- **How long:** **12 months** from when it was recorded (proposed), then deleted automatically by a daily clean-up. Leaving deletes it at once.
- **Usage events go to D1, not Analytics Engine, during the beta.** Analytics Engine can't delete one person's events, so "leaving deletes everything" would not be true. Events are stored in a D1 `events` table keyed by the tester's player id and deleted with the rest. Analytics Engine is used only for anonymous counts with no id (requests, errors per release), which are not about anyone.

### Versions of the text

- The app holds `BETA_TERMS_VERSION` (1, 2, …) and a short "what changed" list per version.
- Joining stores the accepted version and time on the device and on the server (`players.terms_version`, `players.terms_accepted_at`).
- When a release records something new, the version goes up. A tester on an older version sees the welcome screen again, headed "What the beta records has changed", with the change listed first. Until they accept, nothing more is sent; **Leave the beta** is offered on the same screen.
- Wording-only changes that record nothing new don't bump the version.

### Leaving the beta

- **Results → Leave the beta.** Confirmation: "Leave the beta? Everything the beta holds about you (scores, name, leagues, records of play) is deleted now. Your progress on this device stays." Buttons **Leave and delete** and **Stay**.
- The server deletes the player row and everything linked to it in one transaction (scores, events, league memberships, reports). The device forgets its key. A short note confirms: "You've left the beta. Your beta data has been deleted."
- A tester can rejoin later from Results as a new player.
- **This replaces the usage-stats switch** from the earlier draft.
- If invites use Cloudflare Access, leaving doesn't remove the tester's email from the invite list; the detail page says to email WM for that.

### Detail page: "What the beta collects"

A short page reached from the welcome screen and from Results. Sections:

1. **Who runs the beta:** [your name], contact [contact email] (**WM** to fill in; I've left placeholders rather than guess).
2. **What's recorded and what isn't:** the table above, in plain words.
3. **Why:** to find bugs and see which games work, so they can be improved. The legal basis in one sentence.
4. **Where and for how long:** Cloudflare, Western Europe, 12 months, then deleted.
5. **Leaving and deletion:** how to leave, that it deletes at once, and how to ask for anything else (email).
6. **Adults only:** the beta is for people aged 18 or over.
7. **Version and date** of the text.

### Adults only

- The invite says: "The Geofusion beta is for adults (18+)."
- The welcome screen repeats it in one short line (variants 1 and 2) or on the detail page (variants 3 to 5).
- No age gate in the app; the invite is the check.

## Invites: codes or Cloudflare Access

| | Invite codes | Cloudflare Access, invited emails only |
|---|---|---|
| How it works | The site stays public. **Join the beta** asks for a code; the server checks it and marks it used. Without a code the app works on the device only, nothing sent. | The whole site (geofusion.pages.dev) asks for an email and a one-time PIN. Only emails on WM's list get in. |
| Keeps the app itself private | No | **Yes** |
| Code in the app | An invite step, an `invites` table, a script to make codes, rate limits on guesses | **None** |
| Personal data | None beyond the beta data | Cloudflare sees each tester's email at sign-in and keeps it in Access logs. The game never reads it and doesn't link it to beta data. The detail page must say so, and "Not recorded: email" becomes "The game doesn't record your email; signing in through Cloudflare Access uses it". |
| Removing a tester | Revoke their code (their data stays until they leave or WM deletes it) | Remove the email |
| Codes passed on | Possible; single-use codes limit it | Not possible without the email inbox |
| Tester friction | One code, once | Email + PIN; then a session that can last up to 1 month |
| iPhone Home Screen app | No change | Needs testing: the Access sign-in can be awkward in a Home Screen web app, which has its own cookies |
| Cost | Free | Free for up to 50 users (Zero Trust Free) |
| Search engines and strangers | Can still see and play the public site | Can't |
| Cloudflare changes | None in Access. One more D1 table. | Zero Trust → Access → Applications → **Add an application → Self-hosted**: domain `geofusion.pages.dev`; policy **Allow**, Include **Emails** (the testers); login method **One-time PIN**; session duration 1 month. The preview/staging policy stays as it is (only your email). |

**Recommendation: Cloudflare Access with invited emails.** It matches "invited testers only": the app is private, there is nothing to build, and removing someone is one click. The cost is that Cloudflare handles testers' emails at sign-in, which the welcome text and detail page must say. Test sign-in in the iPhone Home Screen app in the first week; if it's awkward, or the beta grows past 50, switch to invite codes.

**Watch out:** with Access in front of production, the live site is private for everyone, including you on any device you haven't signed in on.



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
  - This week: a streak board and an XP board.
  - Friend leagues.
- **Friend leagues:**
  - **Create a league** gives a 6-character code, such as `K7QX2M`, to share.
  - **Join a league** asks for a code.
  - Each league shows its own Daily and weekly boards.
  - A player can leave a league at any time.
- **In Results:**
  - Change name.
  - **Leave the beta**, which deletes everything (see "Leaving the beta").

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
- One optional extra: the server could issue a start token when question 1 opens, and reject posts that arrive impossibly fast or after more than 2 hours. This needs one request at the start of every Daily, even for players who never post. **WM:** add it, or not?

**Tests:**
- A parity test scores 365 days × 2 scopes of recorded answers on both the client and the Functions build. Every total must match.
- The scoring code is imported by both builds, never copied.

### Boards

| Board | Source | Verified? |
|---|---|---|
| Daily, World and 中国 | Re-scored posts | Yes |
| "You beat N% today" | `count(score < mine) / count(*)` for that scope and day | Yes |
| Weekly streak | Consecutive posted Dailies, counted on the server | Yes, but it counts only posted Dailies, not every Daily played |
| Weekly XP | XP is earned in every mode on the device, so the server can't check it | **No** |
| Friend league | The same boards, filtered to league members | As above |

- **WM: the XP board.** XP can't be verified. There are three options:
  - (a) Show it as self-reported, sent with each post. It is easy to fake.
  - (b) Replace it with a verified **weekly Daily points** board, the sum of this week's re-scored Dailies. **Recommended.**
  - (c) Show XP only inside friend leagues, where people know each other.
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
- **Stored in D1** (`events`), deleted after 12 months or when the tester leaves.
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
daily_scores(player_id, scope, day, score INTEGER, max INTEGER, per_question TEXT, data_version,
             posted_at, PRIMARY KEY(player_id, scope, day))      -- index (scope, day, score)
leagues(id INTEGER PK, code TEXT UNIQUE, name TEXT, owner_id, created_at)
league_members(league_id, player_id, joined_at, PRIMARY KEY(league_id, player_id))
rate_counters(key TEXT, window TEXT, count INTEGER, PRIMARY KEY(key, window))  -- only if needed
invites(code TEXT PK, label TEXT, used_by, used_at)                -- only with invite codes
```

- **Retention:**
  - Everything (scores, events) is kept for 12 months, then deleted by a daily clean-up job.
  - Players with no activity for 12 months are deleted.
  - **Leave the beta** removes the player row and everything linked to it at once.

### API (all JSON, same origin)

| Method and path | Purpose |
|---|---|
| `POST /api/beta/join` | Join: device key hash, name, accepted text version (+ invite code if codes are used); returns the public id |
| `POST /api/beta/accept` | Accept a newer text version |
| `PATCH /api/player` | Change name (authenticated by the device key) |
| `DELETE /api/player` | Leave the beta: delete all data for this key |
| `POST /api/events` | A batch of records of play (at most 20 per request) |
| `POST /api/daily/:scope/:day` | Post answers; returns score, rank and "you beat N%" |
| `GET /api/board/daily/:scope/:day` | Top 100 (+ your row if a key is sent) |
| `GET /api/board/week/:kind` | `streak` or `points` (or `xp`, see the XP question) |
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
- **Separating staging from previews:** this would need staging as a second Pages project (`geofusion-staging`) with its own bindings. **WM:** is shared good enough? Recommended: yes, and the staging database is wiped and re-seeded by a script.
- **Bindings live in `wrangler.toml`** (`[env.production]` and `[env.preview]`) in the repo, so they are reviewed in PRs. Once `wrangler.toml` exists, Pages ignores bindings set in the dashboard.
- **Schema changes** are numbered migrations (`migrations/0001_init.sql` …). CI applies them to `geofusion-staging` on merge to `staging`, and to `geofusion` on merge to `master`.

## What you would set up in Cloudflare

1. **D1 → Create database** twice: `geofusion` and `geofusion-staging`. Send me both database ids for `wrangler.toml`; they are not secret.
2. **Analytics Engine:** no step in the dashboard. A dataset is created on its first write once it is bound (`geofusion_usage`, `geofusion_usage_staging`). Check that your plan includes Analytics Engine; it is on Workers Paid, and I couldn't confirm the free allowance.
3. **API token:** edit the token behind the `CLOUDFLARE_API_TOKEN` secret and add **Account → D1 → Edit**, so CI can run migrations. It already has Pages edit.
4. **Reading the anonymous counts:** a separate read-only token with **Account → Account Analytics → Read**, for the Analytics Engine SQL API. It is kept only on your machine, not in GitHub. Records of play are read from D1 with `wrangler d1 execute`.
5. **Invites:** if you choose Cloudflare Access, the self-hosted application for `geofusion.pages.dev` described in "Invites". Nothing for codes.
6. **Plan limits to check:**
   - Workers Free gives 100,000 Function requests a day, and only `/api/*` counts.
   - D1 Free gives 5 GB and 5 million row reads a day.
   - Both are ample at first. Workers Paid ($5 a month) lifts them and includes Analytics Engine.
7. **Rate limiting:** if you want the rate-limiting binding rather than D1 counters, check that it is available for Pages Functions on your plan (Workers → Rate limiting).
8. **Access:** the existing preview protection also covers `/api/*` on staging and previews. Nothing extra is needed.

## Before public launch

When the beta ends and the site opens to everyone, joining is no longer a choice someone made by accepting an invite, so the beta's approach has to change:

- **Consent can't be bundled any more.** Using the app, or choosing a name, must not be conditional on sharing records of play. Records of play become their own choice: either **opt-in** (off until the player turns it on; safest under UK and EU rules) or, if the UK analytics exception applies by then and is relied on, **on by default with a clear, one-tap opt-out** shown at first launch. **WM** to choose; opt-in recommended.
- **The leaderboard stays opt-in** through **Post my score**, as in the beta.
- **A proper privacy note:** who runs Geofusion, what is collected and why, legal basis for each item, retention, rights (access, deletion, objection), contact, and the date. Linked from the first-launch screen, Results and the leaderboard sheet.
- **Do Not Track and Global Privacy Control:** if the browser sends `Sec-GPC: 1` (or `navigator.globalPrivacyControl` is true) or `DNT: 1`, treat it as "no" to records of play and don't ask. Show "Your browser asks sites not to track you, so Geofusion doesn't record how you play" in Results.
- **Children:** a public geography game will attract under-18s. The UK Children's Code (Age Appropriate Design Code) then applies: high-privacy defaults, no nudges to share, and care with names on public boards (for example made-up names only for anyone who doesn't confirm they're an adult). Plan this before launch.
- **Beta data:** delete all beta data at launch, or ask testers whether to keep their scores. Default: delete.
- **Access or invite codes come off** production; staging and previews stay behind Access.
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
> Results → Leave the beta deletes everything the beta holds about you, straight away. Your progress on this device stays.
>
> The beta is for adults (18+). [What the beta collects]
>
> [Not now] [Join the beta]

### 2. Standard (recommended)

> **Welcome to the Geofusion beta**
>
> Taking part means the app records how you play, so I can make it better.
> - **Recorded:** rounds you finish (game, score, time), Daily posts, your player name, errors, device type.
> - **Never recorded:** your email, location, IP address or contacts. No ads, no third parties.
> - **Kept** for 12 months on Geofusion's Cloudflare storage.
> - **Leave any time** in Results: your beta data is deleted at once.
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
> It's kept for 12 months. Leave any time in Results and it's all deleted.
>
> [Not now] [Join the beta]
> [What the beta collects]

### 4. Very short

> **Welcome to the Geofusion beta**
>
> The beta records how you play, to help improve Geofusion.
> Leave any time in Results and your data is deleted.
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

### Recommendation: version 2

- It is the most specific version that still fits on a 375×548 screen without scrolling: what is recorded, what never is, where, how long, and how to leave, each in one line.
- Being specific is what makes "joining is the agreement" fair. Versions 4 and 5 put all of that behind a link, so a tester joins without seeing what is recorded.
- Version 3 is a good fallback if the screen feels busy; it drops "where" and the adults line (both stay on the detail page).
- Version 1 needs scrolling on an iPhone SE, so it belongs on the detail page rather than the welcome screen.
- **If invites use Cloudflare Access,** change "Never recorded: your email" to "The game never records your email (Cloudflare uses it only to sign you in)".

## Build order (each a PR, nothing merged without your OK)

1. **Shared engine for Functions:** make `engine/` and `lib/` importable by a Functions build. Add the client/server parity test. No visible change.
2. **API skeleton:** `wrangler.toml`, migrations, players and Daily posting with re-scoring and rate limits. Unit tests run with `wrangler pages dev` locally (no new service), then on a PR preview against `geofusion-staging`.
3. **Beta welcome, detail page, Leave the beta and records of play.** Text from the variant you choose; versioned acceptance. Nothing is sent before **Join the beta**.
4. **Post my score UI:** the sheet, "you beat N%" and the top 10.
5. **Boards screen:** daily boards, weekly boards and leagues.

## Questions for WM

1. ~~Keep custom name and usage stats as two separate switches?~~ ~~A custom name requires the usage-stats opt-in.~~ Superseded: in the beta the name is simply a choice.
2. **Invites:** Cloudflare Access with invited emails (recommended) or invite codes?
3. **Welcome text:** which version? (Recommended: 2.)
4. **Retention:** 12 months for everything, as proposed?
5. **Detail page:** the name and contact address to show as the person running the beta.
6. **Errors:** include error reports in what the beta records? (Proposed: yes.)
7. XP board: (a) self-reported, (b) replace with verified weekly Daily points (recommended), or (c) leagues only?
8. Start token against slow or looked-up answers: add it, or not?
9. Is one shared staging database for staging and all PR previews good enough?
10. Which plan is the account on, Workers Free or Paid?
11. **After the beta:** records of play as opt-in (recommended) or on with an opt-out?
