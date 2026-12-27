# Versioning

How EarthQuiz releases are numbered, tagged and recorded on GitHub. This adds to the branch workflow in
[CLAUDE.md](../CLAUDE.md) and [HOW-PRS-GO-LIVE.md](HOW-PRS-GO-LIVE.md) and doesn't replace it: feature branches →
`staging` → release PR → `master` stays exactly as it is.

## Why

Until 17 December 2026:

- `package.json` said `0.1.0` from the start, so every live build reported itself as `0.1.0+<commit>` in the
  beta's records (`__APP_VERSION__`, set in `vite.config.ts`). Two releases a week apart looked the same.
- The repository had no tags or GitHub Releases. Nothing named what was live on a given day, or gave a known-good
  point to compare against when something broke.
- What's new lines, the saved-progress version, the beta terms version and the database migrations each counted
  separately, with nothing tying them to a release.

## 1. What gets a version

- **One version per release:** each PR that merges into `master` and so deploys earthquiz.org. That is `staging`, or
  now and then an urgent fix (section 7).
- Feature and fix PRs into `staging` don't get their own versions. Previews and staging report the last release plus
  their commit (e.g. `0.4.0+1a2b3c4`); the PR and Staging badges already tell them apart.

## 2. Numbering

### Now: below 1.0 (`0.MINOR.PATCH`)

EarthQuiz stays below 1.0 for as long as it's in beta (WM, 17 Dec 2026).

| Part | Bump when the release… | Examples |
|---|---|---|
| **MINOR** | adds or changes something players can see, worth a What's new line, **or** breaks something (see "Breaking" below) | a new mode, the Settings page, China outlines |
| **PATCH** | everything else: bug fixes, boundary and figure corrections, wording, performance, dependencies, tests, tooling | the Results top bar fix, a corrected area |

- Numbering starts at **`0.1.0`**: the release of 17 December 2026 (PR #233 in the old repository, section 9),
  tagged `v0.1.0` on commit `bb07017`. `package.json` already said `0.1.0`, so that build reports itself as
  `0.1.0+8e7b8b1`, its commit's ID before the move, and nothing had to be released again. Anything lower would look
  like a step back from what earlier builds report.
- In the live site's records, `0.1.0` with any other commit is an earlier build, from before releases were numbered.
- For example, `0.1.0` was followed by `0.1.1`, a release of fixes only; one with something new would have been
  `0.2.0`.
- The numbers don't run out: after `0.9.0` comes `0.10.0`, and so on for as long as the beta lasts.
- Below 1.0 the number can't show a breaking change, so the changelog must: start that entry's line with
  **Breaking:**.

### From 1.0 (`MAJOR.MINOR.PATCH`)

`1.0.0` is the first release after the beta ends, whatever is in it (WM, 17 Dec 2026). The beta is already on for the
live site (the repository variable `BETA_LIVE` is `true`), so that setting doesn't decide it: WM says when the beta is
over. From then:

| Part | Bump when the release… |
|---|---|
| **MAJOR** | breaks something for players still running an older copy, or for their saved data: an API change older cached clients can't use, a one-way conversion of saved progress, a reset of progress, leagues or accounts |
| **MINOR** | adds or changes something players can see, worth a What's new line |
| **PATCH** | everything else |

### Both

- The biggest change in the release decides: one feature plus ten fixes is a MINOR.
- The commit prefixes already in use map onto this: any `feat:` → at least MINOR; only `fix:`, `test:`, `docs:`,
  `refactor:`, `ci:`, `chore:` → PATCH; `feat!:` or a `BREAKING CHANGE:` line → breaking (MINOR below 1.0, MAJOR
  from 1.0).

### "Breaking" means

- an API change that copies of EarthQuiz already on players' devices (the offline copy) can't use;
- a change to the saved-progress format that older versions can't read back, or that loses data;
- a reset of progress, leagues or accounts;
- a migration that removes or renames something the live API still uses.

## 3. Cutting a release

Only on WM's word, as with every merge.

1. Choose the number from the PRs merged into `staging` since the last tag (section 2).
2. Branch `release/vX.Y.Z` from `origin/staging`.
3. Make one commit, `release: vX.Y.Z`, that:
   - runs `npm version X.Y.Z --no-git-tag-version` (updates `package.json` and `package-lock.json` together);
   - adds the `CHANGELOG.md` entry (section 5);
   - updates `public/whats-new.json` with the line WM picked from the PRs' suggestions, if the release has a
     player-facing headline (section 5).
4. PR it into `staging`, merge on WM's word, and test the staging site by hand.
5. Open the release PR `staging` → `master`, titled `Release vX.Y.Z`, with the changelog entry as its description.
   Merge it with a **merge commit**, never squash or rebase, so `master` and `staging` keep the same history.
6. Once the production deploy has succeeded, tag the merge commit and publish a GitHub Release (section 4).

The version number changes only on the release branch, or in an urgent fix's own PR into `master` (section 7). PRs
into `staging` for features and fixes never touch `version` in `package.json`, `CHANGELOG.md` or
`public/whats-new.json`.

## 4. Tags and GitHub Releases

- Tags are annotated and named `vX.Y.Z`:

  ```bash
  git tag -a v0.2.0 <merge-commit> -m "v0.2.0"
  git push origin v0.2.0
  ```

- Tag only commits on `master`, and only after their deploy succeeded, so every tag is something that was really
  live.
- Never move, delete or reuse a tag. A mistake gets a new PATCH release instead.
- Publish a GitHub Release from each tag, with the changelog entry as its notes. Below 1.0, tick "Set as a
  pre-release" (GitHub never marks a pre-release Latest); from 1.0, mark it Latest instead:

  ```bash
  gh release create v0.2.0 --title v0.2.0 --notes-file <entry> --prerelease
  ```

  `<entry>` is a file with the entry's text, without its `## X.Y.Z` heading and with each paragraph and list item
  on one line, as in the release PR's description. Copied straight from `CHANGELOG.md`, whose lines are wrapped,
  the notes would break in mid-sentence on GitHub.

- Worth automating later: a last step in `deploy.yml` that reads the version from `package.json` and creates the tag
  and Release if they don't exist yet. That job needs `permissions: contents: write`, and as a workflow change it
  goes in its own PR.

## 5. Changelog and What's new

- `CHANGELOG.md` at the repository root, newest first: one section per version with its date, under **Added**,
  **Changed**, **Fixed** and **Data**. The first release after `0.1.0` created it, with a short entry for `0.1.0` below
  its own.
- It's written only in the release commit, from the titles of PRs merged since the last tag:

  ```bash
  gh pr list --base staging --state merged --search "merged:>YYYY-MM-DD" --json number,title
  ```

  Feature PRs don't edit it: with several sessions working in parallel, a shared "Unreleased" section would
  conflict on nearly every merge.
- So **PR titles should read as changelog lines**: what changed, for players, in plain words.
- Each feature PR that players will notice suggests a What's new line in its description, under a
  **What's new:** heading, written while the feature is fresh. Feature PRs never edit `public/whats-new.json`.
- At release time WM picks one of the suggested lines from the PRs in the release, or edits one, and it goes in
  the release commit.
- `public/whats-new.json` holds one player-facing line: that release's headline. Change it only when a release has
  something players will notice; leave it as it is for a release of fixes. The update notice shows the line only
  when it differs from the version being replaced (`src/app/appUpdate.ts`), so players aren't told about fixes.

## 6. The other version counters

These keep their own numbers. The changelog says whenever one changes.

| Counter | Where | Rule |
|---|---|---|
| `STORE_VERSION` | `src/store/progress.ts` | Bump when the saved-progress format changes, always with a converter from the old format. One that older versions can't read, or that loses data, is breaking. |
| `BETA_TERMS_VERSION` | `src/api/contract.ts` | Bump when what the beta records changes. Note it in the changelog, because testers are asked to accept again. |
| D1 migrations | `migrations/NNNN_name.sql` | Append-only. Never edit, rename or renumber one after it's merged into `staging`: the staging database has already applied it. Prefer expand-then-contract (add in one release, remove in a later one) so the live API and older clients keep working. |
| Data version | the registry's data version, sent with Daily scores | Changes with any rebuild of `public/data`. List data corrections and their sources under **Data**. |

## 7. Urgent fixes and rollbacks

- **Live site broken:** roll back first in Cloudflare Pages (Deployments → an earlier production deployment →
  Rollback). It takes seconds and needs no Git change.
- Then fix forward as a PATCH through the normal path, if `staging` can be released as it stands.
- If `staging` holds work that isn't ready: branch `fix/…` from `origin/master`, PR it straight into `master` as the
  next PATCH (version bump and changelog in the same PR), tag it, then merge `master` back into `staging` at once.
  This is the one exception to "`master` only changes through `staging`", and needs WM's word each time.
  GitHub blocks that PR as it stands: `master` requires the check `staging-verified`, which only a commit on `staging`
  gets, and nobody can bypass it. WM has to take that check off the `protect master` ruleset first, and put it back
  straight after.
- Don't `git revert` a release merge on `master`, which would split it from `staging`. Revert the faulty PR on
  `staging` and release that as a PATCH.

## 8. Guard rails on GitHub

In force since 17 December 2026, and set up again in this repository when the project moved to it (section 9):

- **Rulesets** (Settings → Rules → Rulesets), which nobody can bypass, WM included:
  - `protect master` and `protect staging`: the branch changes only through a pull request, and can't be
    force-pushed or deleted. The checks that must pass: into `staging`, `checks` and `browser-ok`; into `master`,
    `checks` and `staging-verified`.
  - `protect release tags`: a `v*` tag can't be moved or deleted.
- **Merge commits only** (Settings → General → Pull Requests): squash and rebase merging are off, so `master` and
  `staging` keep the same history.
- A merged pull request's branch is deleted automatically. `protect staging` is what stops a release PR deleting
  `staging`.

## 9. The move to this repository

Until 17 December 2026 the project lived in `wmyoon/Geofusion`, now private and archived. Its history was copied
here, and every commit got a new ID in the process; messages and dates are as they were.

- **Pull request numbers** started again at #1 here. A PR number from before the move (#1 to #237), in a doc, a
  commit message or `CHANGELOG.md`, is the old repository's, and its link opens only for people with access to it.
- **Commit IDs:** builds deployed before the move report the old ones. `0.1.0+8e7b8b1` is `v0.1.0` (`bb07017` here)
  and `0.1.1+b3017a5` is `v0.1.1` (`1d20018` here). For any other old ID, look here for the commit with the same
  message and date.
- **Tags and Releases:** `v0.1.0`, `v0.1.1` and `sprint-parked` were made again here, on the same commits under
  their new IDs, and so were the two Releases.
- **The first release from here** also carries the old repository's #236, "Live deploys now check that
  earthquiz.org is serving the new version", merged into `staging` after `v0.1.1`. `gh pr list` here doesn't show
  it; `git log v0.1.1..origin/staging` does.

## Release checklist

- [ ] WM has said to release
- [ ] Number chosen from the PRs merged since the last tag
- [ ] What's new line picked from the PRs' suggestions (if there's a headline)
- [ ] `release/vX.Y.Z`: version, changelog, What's new
- [ ] Only if a change to the places' data has waited on `staging` for more than a week: the Daily's list of days asked
  is added to again on the release branch ("The Daily's questions" in the [README](../README.md#the-dailys-questions))
- [ ] Merged into `staging` and tested by hand there
- [ ] `Release vX.Y.Z` PR from `staging` to `master`, merged with a merge commit
- [ ] Production deploy passed
- [ ] Tag and GitHub Release published
- [ ] Any breaking change, or change to saved progress, beta terms, migrations or data, called out in the notes
