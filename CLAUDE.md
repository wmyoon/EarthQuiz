# CLAUDE.md

EarthQuiz (formerly Geofusion). How a change reaches players, from branch to live site, is explained in
[docs/HOW-PRS-GO-LIVE.md](docs/HOW-PRS-GO-LIVE.md); read it once. The source tree is mapped in `structure.md`.

## Branches

- `staging`: where every pull request goes. Merging into it deploys the private staging site.
- `master`: the live site, earthquiz.org. It only changes through a release PR from `staging`.
- There is no `main`. Never commit or push directly to `staging` or `master`.
- The one exception: an urgent fix when `staging` isn't ready to release goes from `origin/master` straight into
  `master`, on WM's word each time, and `master` is then merged back into `staging` (see
  [docs/VERSIONING.md](docs/VERSIONING.md), "Urgent fixes and rollbacks").

## Versions and releases

Version numbers, tags, `CHANGELOG.md` and What's new are covered in [docs/VERSIONING.md](docs/VERSIONING.md). In
short:

- One version per release to `master`: `0.MINOR.PATCH` during the beta, starting at `0.1.0` (17 Dec 2026). `1.0.0` is
  the first release after the beta.
- The version in `package.json`, `CHANGELOG.md` and `public/whats-new.json` change only on a `release/vX.Y.Z`
  branch, or in an urgent fix's PR straight into `master`, and only on WM's word. Feature and fix PRs into `staging`
  never touch them.
- Release tags (`vX.Y.Z`) go on `master` once the deploy has succeeded, and are never moved or deleted.
- Saved-progress format, beta terms and migrations keep their own counters; a change to any of them is listed in
  the release's changelog entry.

## Parallel sessions: how we work

Several Claude Code sessions may work on this repo at once. Follow these rules so merges stay clean and CI
time isn't wasted.

### Before you start

- One session = one branch = one task. Branch name: `<type>/<short-task>`, where type is `feature`, `fix`,
  `docs` or `refactor` (e.g. `fix/join-unreachable`), or `release` for a release (`release/v0.3.0`, only on
  WM's word). A cloud session (Claude Code on the web) that was told to develop on a given branch uses that
  branch instead.
- Start from the latest staging: `git fetch origin && git switch -c <branch> origin/staging`.
- When more than one session is running, work in your own worktree, under `.claude/worktrees/`:
  `git worktree add -b <branch> .claude/worktrees/<name> origin/staging`. Never put a worktree in a
  scratchpad or `/tmp` folder: a reboot can wipe it, unpushed work included.
- Check where you are: `git rev-parse --show-toplevel` and `git branch --show-current`.
- Stay inside the scope and files you were given. If the task needs a file outside that scope, stop and tell
  WM: another session may own it.

### Files that need care

Don't edit these unless the task is about them; they cause the most merge conflicts:

- `package.json`, `package-lock.json` (their `version` changes only in a release; see "Versions and releases")
- `.github/workflows/`, `vite.config.ts`, `eslint.config.js`, `playwright.config.ts`, the `tsconfig*.json`
  files, `wrangler.template.toml`
- `src/app/router.ts`, `migrations/`
- Generated files, never edited by hand: `public/data` (rebuild it once, at the end, with
  `npm run build:data` and then the scripts under "After a rebuild" in the README), `dist`, and
  `docs/screenshots` (don't commit new ones for a PR; see "Screenshots" in the README).

If you must change one, keep the edit minimal, commit it separately and say so in the PR description.

### Making changes

- Keep diffs small and focused: no drive-by reformatting, renames or import reordering in files you aren't
  otherwise changing.
- Large refactors, renames and moves go in their own PR, landed before the feature work that depends on them.
- Commit in small logical steps with clear messages. Commit often, push in batches: each push to an open PR
  starts a new round of checks (10 to 16 minutes) and cancels the one running.
- Never push to another session's branch.

### Testing

Before every push, run:

```bash
npm run lint && npm run typecheck && npm test
```

`npm test` runs all unit tests (under a minute). While working, `npx tsx scripts/run-tests.ts <suite>` runs
one suite. For the browser (end-to-end) suite, run only the files your change affects, e.g.
`npx playwright test e2e/<file>`. Leave the full browser suite (`npm run test:e2e`) to the checks on GitHub
unless WM asks. A new browser test runs on the phone only; tag it `@desktop` only if a mouse, a keyboard or a wide
window changes what it checks (see "Tests" in the README).

- Finish editing, then run once. Don't push or rebase underneath a running test.
- If a test fails, check whether it also fails on a clean `origin/staging` before changing code. Report
  failures that were already there instead of working around them.

### Pull requests

- Once a change is built and checked, push the branch and open a **draft** PR into `staging`, without
  asking. Give WM the preview link, `https://pr-<number>.geofusion.pages.dev`.
- Never merge a PR into `staging`, or release `staging` into `master`, without WM's word. Merges happen on
  GitHub, never locally.
- When a PR's checks matter, tell WM the moment they pass or fail. Set something that will actually wake you
  (a background `gh pr checks <number> --watch`); don't rely on the app's monitor.
  `gh pr checks` can exit 0 when a check failed: confirm with `gh run view <id> --json conclusion` before reporting or merging.
- In a cloud session, `gh pr` and GitHub's GraphQL API are refused: use `gh api` (REST) for pull requests, and
  watch checks with a background loop over `gh api "repos/wmyoon/EarthQuiz/actions/runs?head_sha=<sha>"` until
  every run has finished. Then read each run's `conclusion`, and the check runs under
  `repos/wmyoon/EarthQuiz/commits/<sha>/check-runs`.
- Write the PR title as a changelog line: what changed, for players, in plain words. Release notes are built from
  these titles.
- If players will notice the change, suggest a What's new line in the description, under **What's new:**: one short
  sentence, in the style of `public/whats-new.json`. Don't edit that file; WM picks a line at release time.
- If the change alters what the [wiki](https://github.com/wmyoon/EarthQuiz/wiki) describes (a game's rules, scoring,
  XP, levels, streaks, Review, Passport, the data sources, how the maps are drawn, or how the site is built), name the
  wiki page in the description, under **Wiki:**. Don't edit the wiki for a PR: it describes the live site, a push to it
  (`EarthQuiz.wiki.git`) is live at once with no preview, and it is updated after the release, on WM's word.
- The description says what changed and why, any file outside the stated scope you touched, the tests you
  ran, and anything the next session needs to know.

### Keeping up with staging

- Before the PR is open: rebase once, `git fetch origin && git rebase origin/staging`, rerun the fast checks
  and push (`git push --force-with-lease` if the branch was pushed before; never plain `--force`).
- Once the PR is open: don't rebase. Merge staging in instead, `git fetch origin && git merge origin/staging`,
  rerun the fast checks and push normally.
- Don't do either repeatedly while working; only when there is a conflict or right before review.
- Watch for clashes Git can't see: two PRs that merge cleanly but change the same behaviour (e.g. one cuts a
  round's questions while another makes XP depend on each answer). See "Find and fix conflicts" in
  HOW-PRS-GO-LIVE.
- On a conflict you don't fully understand, especially in files another session may own, stop and ask WM.
  Don't guess a resolution.

### Don'ts

- Don't delete or reset another worktree or branch.
- Don't use `git stash` to move work between worktrees. Commit instead.
- Don't skip hooks (`--no-verify`) or disable or weaken tests to get green.
- Don't leave dev servers, previews or test watchers running when you finish.

## Other commands

Lint, typecheck and test commands are under "Testing".

| Task | Command |
|---|---|
| Install | `npm install` (first browser run: `npx playwright install chromium webkit`) |
| Dev server | `npm run dev` |
| Build | `npm run build` |
