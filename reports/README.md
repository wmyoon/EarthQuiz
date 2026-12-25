# The reports site

A private site about the beta: Overview, Accounts (with each one's history) and Errors. A Cloudflare Worker of
its own, reading the game's database. It refuses everyone but one email address: Cloudflare
Access checks first, then the Worker checks again (`src/access.ts`).

Each page leads with its few key figures, large, and what supports them sits beneath, smaller:

- **Overview:** what needs attention, each line labelled by its kind; then active accounts in the last 7 days, with
  its 28 days beside it; then Rounds finished, Dailies finished, Joined and Errors, each set against the 7 days
  before, with its own 28 days and the figures behind it; then what became of the join window, as one bar, and how many
  came by a league's invitation or a shared result.
- **Accounts:** how many have been seen lately, then every account, with when it was last seen and on how many of its
  days it played.
- **An account:** when it was last seen and how much it has played, each game it plays in a row, then its history: its
  rounds (how each was set up and went, and what came next), visits, Dailies, help pages, leagues looked at and
  Share pressed, and errors. One kind can be picked out.
- **Errors:** how many accounts are affected, then each error by how many accounts it reaches, with where in the code it
  was; then those met by people who hadn't joined, which are only counted.

The charts are drawn by the pages themselves, with nothing sized by a style of its own (the site allows no style or
script but its two files), and each one's figures can also be read: point at a day, or open the table under the main
chart. The tests measure the colours' contrast, in light and in dark.

Pages only read. Two buttons on an account's page write (`src/actions.ts`), and work only from the site itself:

- **This is mine** leaves that account out of the totals and hides it in Accounts; **Not mine** undoes it.
- **Delete account** deletes it for good, exactly as Leave the beta does (`server/deletePlayer.ts`). It's offered only for
  an account not seen for 30 days, or a duplicate (the same name in the same league as one seen more recently), and
  never for one marked as yours. The player's name has to be typed, and everything is checked again before it goes.
  A player has no name until they start or join a league: until then the site calls the account "Player" and the
  first 8 characters of its id (which is also what's typed to delete it), and search finds it by that or by its id.
  It isn't counted in Left, and no record is kept that it happened.

Overview refreshes itself every 30 seconds while it's on screen. It reads the last 28 days once, then keeps them in
the running site's own memory, so that a refresh reads only what has been recorded since (`OverviewMemory` in
`src/data.ts`). A new day reads them once more, and so does Cloudflare restarting the site, which it may at any time.
This matters because the database's free plan allows 5 million rows read a day, which the game shares, and the game
stops answering once they're used up. Every page says at the bottom how many rows it read. Overview's Needs attention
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
