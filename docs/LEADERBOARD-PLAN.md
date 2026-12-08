# Geofusion: opt-in leaderboard (plan only, no code yet)

8 Dec 2026. For WM to review. Nothing here is built until you approve it. Questions for you are marked **WM** and collected at the end.

## What the player sees

- **After a Daily:** the summary gets a **Post my score** button. Posting is never automatic, and the Daily works exactly as today without it.
- **The first post** opens a short sheet:
  - It shows a made-up name, such as "Amber Heron 27", with a button to pick another. That name is the anonymous default.
  - **Use my own name** (optional) lets the player type a name instead. Doing so also turns on usage stats, and the sheet says so (see "Custom name and usage stats").
  - One sentence says what is sent: the Daily's answers, the name, and a random device key. Nothing else.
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
- **Settings in Results:**
  - Change name.
  - Usage stats on or off.
  - **Delete my leaderboard data**, which removes every row tied to the device key.

## How it works

### Where it runs

Cloudflare Pages Functions in the same Pages project, under `/api/*`. This keeps every request same-origin, so the "no third-party requests" rule still holds. It is the app's first server code, so it needs your approval (as the plan asks).

- `public/_routes.json` limits Functions to `/api/*`. Static files stay free and never wake a Function.
- **Storage:** D1 (SQLite) for players, scores and leagues.
- **Usage stats:** Workers Analytics Engine, used only for players who opt in.
- **Rate limits:** see below.

### Identity: a device key, no accounts

- **On the first post,** the app makes a random 256-bit secret, the device key, and keeps it in localStorage with the rest of the progress.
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

### Custom name and usage stats

**Decided (WM, 8 Dec 2026): a custom name requires the usage-stats opt-in.** The made-up name needs neither.

- **Choosing a name:** **Use my own name** shows, before the player confirms: "Using your own name also shares anonymous usage stats to help improve Geofusion." The player taps **Use my name and share stats** or **Keep my made-up name**.
- **Turning stats off later** (in Results) asks first: "Turn off usage stats? Your name will go back to <made-up name>." On yes, the stats stop and the board shows the made-up name.
- **Stored:** the server stores `stats_opt_in` with the time it was given. It rejects a custom name from a player whose opt-in is off.
- **Players who keep the made-up name** send no usage stats at all.
- **Risk noted:** UK and EU guidance expects analytics consent to be freely given, and tying it to a feature can be read as bundling. The plain wording above and the easy way back are the mitigation. The privacy note (build step 6) will say the same.

**What usage stats would send** (Analytics Engine, one event per round finished):
- the mode, the scope, the score band, the number of questions and the round time in seconds;
- the device class (phone, tablet or desktop, from the screen size) and the app version;
- the public player id, or no id at all (**WM:** which?).

It would never send answers, place names, the device key or an IP address.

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
players(id INTEGER PK, key_hash BLOB UNIQUE, name TEXT, name_kind TEXT, stats_opt_in INTEGER,
        created_at, name_changed_at, reported INTEGER)
daily_scores(player_id, scope, day, score INTEGER, max INTEGER, per_question TEXT, data_version,
             posted_at, PRIMARY KEY(player_id, scope, day))      -- index (scope, day, score)
leagues(id INTEGER PK, code TEXT UNIQUE, name TEXT, owner_id, created_at)
league_members(league_id, player_id, joined_at, PRIMARY KEY(league_id, player_id))
rate_counters(key TEXT, window TEXT, count INTEGER, PRIMARY KEY(key, window))  -- only if needed
```

- **Retention:**
  - Daily rows are kept for 400 days, then dropped; weekly boards are computed from them.
  - Players with no post for 400 days are deleted.
  - **Delete my data** removes the player row, scores and memberships at once.

### API (all JSON, same origin)

| Method and path | Purpose |
|---|---|
| `POST /api/player` | Register a device key hash and name; returns the public id |
| `PATCH /api/player` | Change name or stats opt-in (authenticated by the device key) |
| `DELETE /api/player` | Delete all data for this key |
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
| Analytics Engine dataset | `geofusion_usage` | `geofusion_usage_staging` |
| Bindings | Pages "Production" environment | Pages "Preview" environment |

- **Staging and previews share one database.** Pages gives a project only two binding environments, so staging and all PR previews use the same staging database and dataset.
- **Separating staging from previews:** this would need staging as a second Pages project (`geofusion-staging`) with its own bindings. **WM:** is shared good enough? Recommended: yes, and the staging database is wiped and re-seeded by a script.
- **Bindings live in `wrangler.toml`** (`[env.production]` and `[env.preview]`) in the repo, so they are reviewed in PRs. Once `wrangler.toml` exists, Pages ignores bindings set in the dashboard.
- **Schema changes** are numbered migrations (`migrations/0001_init.sql` …). CI applies them to `geofusion-staging` on merge to `staging`, and to `geofusion` on merge to `master`.

## What you would set up in Cloudflare

1. **D1 → Create database** twice: `geofusion` and `geofusion-staging`. Send me both database ids for `wrangler.toml`; they are not secret.
2. **Analytics Engine:** no step in the dashboard. A dataset is created on its first write once it is bound (`geofusion_usage`, `geofusion_usage_staging`). Check that your plan includes Analytics Engine; it is on Workers Paid, and I couldn't confirm the free allowance.
3. **API token:** edit the token behind the `CLOUDFLARE_API_TOKEN` secret and add **Account → D1 → Edit**, so CI can run migrations. It already has Pages edit.
4. **Reading usage stats:** a separate read-only token with **Account → Account Analytics → Read**, for the Analytics Engine SQL API. It is kept only on your machine, not in GitHub.
5. **Plan limits to check:**
   - Workers Free gives 100,000 Function requests a day, and only `/api/*` counts.
   - D1 Free gives 5 GB and 5 million row reads a day.
   - Both are ample at first. Workers Paid ($5 a month) lifts them and includes Analytics Engine.
6. **Rate limiting:** if you want the rate-limiting binding rather than D1 counters, check that it is available for Pages Functions on your plan (Workers → Rate limiting).
7. **Access:** the existing preview protection also covers `/api/*` on staging and previews. Nothing extra is needed.

## Build order (each a PR, nothing merged without your OK)

1. **Shared engine for Functions:** make `engine/` and `lib/` importable by a Functions build. Add the client/server parity test. No visible change.
2. **API skeleton:** `wrangler.toml`, migrations, players and Daily posting with re-scoring and rate limits. Unit tests run with `wrangler pages dev` locally (no new service), then on a PR preview against `geofusion-staging`.
3. **Post my score UI:** the sheet, "you beat N%" and the top 10.
4. **Boards screen:** daily boards, weekly boards and leagues.
5. **Usage stats:** opt-in only, and only after the privacy wording is approved.
6. **Privacy note:** a short page linked from the sheet and Results. **WM** to approve the wording.

## Questions for WM

1. ~~Keep custom name and usage stats as two separate switches?~~ Decided: a custom name requires the usage-stats opt-in.
2. XP board: (a) self-reported, (b) replace with verified weekly Daily points (recommended), or (c) leagues only?
3. Start token against slow or looked-up answers: add it, or not?
4. Usage stats: send the public player id, or no id at all?
5. Is one shared staging database for staging and all PR previews good enough?
6. Which plan is the account on, Workers Free or Paid?
