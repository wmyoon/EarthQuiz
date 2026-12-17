# The reports site

A private site about the beta: Overview, Accounts (with each one's history) and Errors. A Cloudflare Worker of
its own, reading the game's database. It refuses everyone but one email address: Cloudflare
Access checks first, then the Worker checks again (`src/access.ts`).

Pages only read. One button writes (`src/actions.ts`): **This is mine**, on an account's page, leaves that account out of
the totals and hides it in Accounts; **Not mine** undoes it. Buttons work only from the site itself.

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
