# The reports site

A private site about the beta: Overview, Accounts (with each one's history), Questions, Feedback and Errors. A Cloudflare Worker of
its own, reading the game's database. It refuses everyone but one email address: Cloudflare
Access checks first, then the Worker checks again (`src/access.ts`).

Each page leads with its few key figures, large, and what supports them sits beneath, smaller:

- **Overview:** what needs attention, each line labelled by its kind (among them how many pieces of feedback came in
  the last 7 days, and in how many questions a mistake was reported); then active accounts in the last 7 days, with
  its 28 days beside it; then Rounds finished, Dailies finished, Joined and Errors, each set against the 7 days
  before, with its own 28 days and the figures behind it; then what became of the join window, as one bar, and how many
  came by a league's invitation or a shared result.
- **Accounts:** how many have been seen lately, then every account, with when it was last seen and on how many of its
  days it played.
- **An account:** when it was last seen and how much it has played, each game it plays in a row, then its history: its
  rounds (how each was set up and went, and what came next), visits, Dailies, help pages, leagues looked at and
  Share pressed, errors, the feedback it wrote and the mistakes it reported. One kind can be picked out.
- **Questions:** for one game on one map (the Daily on World first), how many answers had full marks, as one bar; then
  the average marks, the skips, the hints and how long half the answers took; then the marks from 0 to 10 and the
  seconds, as charts; each kind of question and each level; the places with the lowest marks; the wrong places given
  instead most often; whether estimates were too low or too high; and what Review remembered, by how long ago. One
  level or one kind of question can be picked out. These are the totals of `server/api/totals.ts`: they carry no
  player and no date, so nothing on this page is by day or by account, and a place is listed only from 5 answers.
- **Feedback:** what testers sent in their own words (`server/api/feedback.ts`). First what they wrote in Settings,
  the newest first, each with its account. Then the questions they reported a mistake in: each question once, with
  everyone who reported it and what they said, the one reported most lately first; beside it what the game holds as
  the answer (the capital it shows and any other city it marks right, the figure and its year, the name in Chinese
  with its short names), and its game leads to how that game's questions are answered. The newest 10 pieces and 25
  questions are listed, and each list has a button for all of it. Each is deleted 12 months after it was sent, or
  with its account, so the page reads all there is. Under each question, **Dealt with…** deletes its reports once the
  mistake has been put right (below). Until
  the game's database has the two tables (migration 0007), the page is empty and the rest of the site works as
  before.
- **Errors:** how many accounts are affected, then each error by how many accounts it reaches, with where in the code it
  was; then those met by people who hadn't joined, which are only counted.

The charts are drawn by the pages themselves, with nothing sized by a style of its own (the site allows no style or
script but its two files), and each one's figures can also be read: point at a day or a column, or open the table under
the main chart. The tests measure the colours' contrast, in light and in dark.

Pages only read. Three buttons write (`src/actions.ts`), two on an account's page and one on Feedback, and work only
from the site itself:

- **This is mine** leaves that account out of the totals and hides it in Accounts; **Not mine** undoes it.
- **Delete account** deletes it for good, exactly as Leave the beta does (`server/deletePlayer.ts`). It's offered only for
  an account not seen for 30 days, or a duplicate (the same name in the same league as one seen more recently), and
  never for one marked as yours. The player's name has to be typed, and everything is checked again before it goes.
  A player has no name until they start or join a league: until then the site calls the account "Player" and the
  first 8 characters of its id (which is also what's typed to delete it), and search finds it by that or by its id.
  It isn't counted in Left, and no record is kept that it happened.
- **Dealt with…**, under a reported question on Feedback, opens a line that says what it does, and a button,
  **Delete the reports**. That deletes every report of the question and what was said with them, whoever sent them,
  for good. Only reports sent up to the latest one the page showed go: one that has come in since hasn't been read,
  so it stays, and its question stays listed. Feedback written in Settings has no such button. No record is kept that
  it happened.

Overview refreshes itself every 30 seconds while it's on screen. It reads the last 28 days once, then keeps them in
the running site's own memory, so that a refresh reads only what has been recorded since (`OverviewMemory` in
`src/data.ts`). A new day reads them once more, and so does Cloudflare restarting the site, which it may at any time.
This matters because the database's free plan allows 5 million rows read a day, which the game shares, and the game
stops answering once they're used up. Questions keeps a game's totals for five minutes for the same reason (`Memory`):
picking a level, a kind or another order then reads nothing. Every page says at the bottom how many rows it read. Overview's Needs attention
list also says when the nightly clean-up (`scripts/retention.sql`) has missed a night.

- **Look at it on this computer,** with made-up accounts: `npx tsx reports/dev.ts`, then <http://localhost:4390>.
- **Tests:** `scripts/tests/reports.test.ts`, part of `npm test`.
- **Deploys** from `staging` and `master` (`.github/workflows/deploy-reports.yml`), once these are set on GitHub:

| Setting | What |
|---|---|
| variable `REPORTS_ENABLED` | `true` |
| variable `ACCESS_TEAM` | `<team>.cloudflareaccess.com` |
| variables `REPORTS_AUD`, `REPORTS_AUD_STAGING` | each copy's Access Application Audience (AUD) tag |
| secret `REPORTS_EMAIL` | the one address let in; a secret, because this repository is public |

The deploy token (root README, "Cloudflare tokens") also needs **Account → Workers Scripts → Edit**: on `staging`
and `master` this workflow gets it from the GitHub environments `staging` and `production`. Until the Access settings
are there, the site answers 403 to everyone.
