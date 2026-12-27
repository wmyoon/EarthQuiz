# How a pull request gets to the live site

An automated check failed because two buttons had been pushed off a phone screen by a long country name. The change being tested, to how points are awarded, was not at fault, but the problem was fixed before the change went further. Every change to EarthQuiz is submitted as a *pull request* (PR), a proposal to update the official version, and is tested before it is released to players.

**Part 1** follows a PR step by step. **Part 2** explains the tests. The examples come from two real PRs: **#130**, which added features such as new Characters levels, and **#131**, which changed how players earn experience points (XP). Their numbers are from the project's first GitHub repository, before it moved on 17 December 2026 (section 9 of [VERSIONING.md](VERSIONING.md)).

## The three places

| Place | Its job |
|---|---|
| 💻 **WM's Mac** (local) | Where changes are written and first tested |
| ☁️ **GitHub** (cloud) | Stores the official code and runs the checks |
| ☁️ **Cloudflare** (cloud) | The *hosting service*: sends the site to people's browsers |

They don't sync by themselves: something happens only when a person, Claude or a script starts it.

## The project in numbers
As of 11 December 2026:

| | Size | What it includes |
|---|---|---|
| 💻 **Project folder on the Mac** | 858 MB | Everything below, plus 479 MB of installed tools, past versions and test copies |
| ☁️ **Current version on GitHub** | 77 MB (625 files) | Mostly screenshots; the game's own code is under 1 MB |
| ☁️ **Published site on Cloudflare** | About 5 MB | Only what players need |

The first commit was on 3 March 2026. Since then, `staging` has reached **374 commits**: 222 contain changes and 152 are merges, which only combine branches. The live version has 361; the other 13 are waiting on `staging`.

# Part 1: Step by step

## 1. Edit and test (💻 Mac)
WM asks for a change. Claude edits the project's files on a separate *branch* (a parallel version). Until they're committed, the edits are like unsaved drafts.

### Where are the files?
Claude works either in the main project folder or in a *worktree*: an extra folder showing another branch. #131 was made in the main folder and #130 in a worktree. Worktrees are used for:

- **Parallel work:** several Claude sessions can work at once without overwriting each other's files.
- **A clean start:** a change can begin from GitHub's latest version, leaving unfinished work alone.
- **Comparison:** a fault can be tested against an untouched copy.

Worktrees go in `.claude/worktrees/`, inside the main folder, where Git ignores them. The location makes no difference to Git, the version-tracking tool: all their commits go into the same project history.

### Are checks done before committing?
Usually, but nothing forces it. For #131, Claude ran many of the same tests on the Mac first, which caught two problems early.

## 2. Commit, push and pull request (💻 Mac → ☁️ GitHub)
Claude does all three without being asked, once a change is built and checked. Merging is different: that waits for WM's word.

| Action | What it does | Where |
|---|---|---|
| **Commit** | Saves a labelled snapshot of the edits | 💻 Mac |
| **Push** | Uploads those commits | 💻 Mac → ☁️ GitHub |
| **Pull request (PR)** | Proposes adding the branch to another one, here `staging` | ☁️ GitHub |

### Can many commits go into one PR?
Yes. Many commits can be uploaded before a PR, in one push or several. The PR then bundles every commit on the branch that `staging` doesn't already have. Commits pushed later join it automatically while it's open. #131 opened with one commit, and the button fix joined it later.

### When is a PR closed?
- **Merged:** its changes are accepted, and GitHub closes it automatically.
- **Closed without merging:** WM decides to turn down or abandon the changes.

After that, more work needs a new PR.

### New PR or the current one?
The branch decides: commits on a branch with an open PR join that PR, and a separate PR needs a separate branch. WM can say which to use; otherwise Claude normally chooses like this:

| The new work is… | Goes in |
|---|---|
| A fix or improvement to the same change | The current PR |
| Unrelated, or could be released separately | A new branch and PR |
| A follow-up after the PR was merged | A new branch and PR |

### Does a separate Claude session matter?
Not by itself, because Git follows branches, not sessions:

- A new session in the same folder starts on whatever branch is showing there, so it could add to an existing PR.
- A new session in its own worktree normally gets a new branch, and so a new PR.
- One session can make several PRs, and several sessions can add to one.

Sessions don't share their conversations, so a new one may not know what another is doing.

### Must WM specify all this?
No, only when it matters. A few words are enough: "Add this to #131", "Make this a separate PR" or "Start from the latest staging".

## 3. Automated checks (☁️ GitHub)
*Continuous integration (CI)* means testing every change automatically. GitHub lends a temporary computer, a *runner*, which follows the project's own scripts.

### What starts the checks?
- **Pushing to a branch with no PR:** nothing runs; the commits are just stored.
- **Opening a PR:** the first round starts.
- **Pushing to an open PR:** a new round starts and cancels any still running. It's one round per push, however many commits it contains.

### How long do they take?
About 10 to 16 minutes: the browser tests are shared between two machines, side by side with the fast checks. Changes that only touch documents, and the final release to `master`, skip the slow browser tests and are much quicker.

### Is that a reason to bundle commits?
It's a reason to bundle pushes, but not to make bigger PRs:

- **Bundle related work:** commit often on the Mac, test there, then push once.
- **Keep unrelated work in separate PRs:** they're checked at the same time. A big mixed PR is harder to review, and one fault holds up everything in it.

Opening a PR early can still be useful, to get the preview or find problems sooner.

### Must the checks pass?
Yes. GitHub won't merge a PR into `staging` until two of its checks, called `checks` and `browser-ok`, have passed, and nobody can skip them, WM included. The settings that enforce this are called *rulesets*; section 8 of [VERSIONING.md](VERSIONING.md) lists them.

## 4. Preview (☁️ GitHub → ☁️ Cloudflare)
At the same time, another runner *builds* the PR's version of the site (see [Building, deploying and serving](#building-deploying-and-serving)) and sends it to Cloudflare, which takes about a minute. GitHub posts the link on the PR, such as `pr-131.geofusion.pages.dev`.

- **Who serves it:** Cloudflare. GitHub builds it and posts the link, but visitors never connect to GitHub.
- **Who can see it:** anyone WM allows through *Cloudflare Access*, a sign-in page.
- **How long it lasts:** until the PR closes.
- **What it's for:** trying the change by hand before it's merged. Day to day, this is where WM tries each PR.
- **Its data:** what a preview saves on the server, such as beta accounts and scores, goes to the staging database, which the staging site and every other preview share. Changes to that database's tables (*migrations*) run only when a PR is merged into `staging`. Until then, a PR that adds one is previewed with the old tables, so the parts that need the new ones won't work in its preview.

### How was this set up?
It was done once, and now every PR uses it:

1. **Hosting (Cloudflare):** a project called `geofusion` holds the site.
2. **Permission (Cloudflare → GitHub):** an *API token*, a long password for software, was created on Cloudflare. It's stored on GitHub as an encrypted *secret*, with the Cloudflare account number. Previews have a token of their own, which can publish the site but can't change its database, because a preview is built from code that hasn't been accepted yet ("Cloudflare tokens" in the README).
3. **Recipe (Mac → GitHub):** a script was added telling the runner to build the PR's version, upload it and post the link.
4. **Privacy (Cloudflare):** WM set up Cloudflare Access so that only approved people can open previews.
5. **Switch (GitHub):** a setting, `PREVIEWS_ENABLED`, was set to `true`. It keeps previews off until the privacy step is done.

## 5. Find and fix conflicts (💻 Mac)
PRs written separately may have to be reconciled, as #130 and #131 were. There are two kinds of conflict:

- **Textual:** both edit the same lines. Git spots this and stops. It happened here in one file, and Claude kept both sides' changes.
- **Semantic:** the text combines cleanly, but the meaning clashes. Git can't see this; only tests or people can. For example, #130 cut Characters rounds from ten questions to five, while #131 made XP depend on each answer. Together, they halve the most XP a round can earn. Nothing breaks, but neither PR shows it alone.

## 6. Merge into staging (☁️ GitHub)
"Staging" means three things: a **branch on GitHub** (the code), a **website on Cloudflare** (what people see) and sometimes a **copy on the Mac**, which updates only when someone downloads it.

| | What happened | Who started it | Where |
|---|---|---|---|
| 1 | #130 was merged into `staging` | Claude, on WM's instruction | ☁️ GitHub |
| 2 | The updated `staging` was downloaded (*fetched*) | Claude | ☁️ GitHub → 💻 Mac |
| 3 | `staging` was merged into #131's branch; the conflict was fixed and tested | Claude | 💻 Mac |
| 4 | The repaired branch was uploaded (*pushed*) | Claude | 💻 Mac → ☁️ GitHub |
| 5 | #131 was merged into `staging` | Claude, on WM's instruction | ☁️ GitHub |

**In short:** the conflict was fixed on the Mac, but both merges *into* `staging` happened on GitHub. For those, the Mac only sent the instruction, like pressing a remote control. The two talk over an encrypted internet connection, signed in to WM's GitHub account.

## 7. Deploy to staging (☁️ GitHub → ☁️ Cloudflare)
Each merge into `staging` automatically starts a deploy script. The deploy itself takes two or three minutes, and quick *smoke tests* then visit the staging site. Meanwhile the full browser tests run on `staging` as a whole, where every merged PR meets the others; they usually take 10 to 17 minutes, sometimes over 20. When all of them pass, the script gives `staging` a check called `staging-verified`.

Before each release, WM tries the changes together by hand on the private staging site (step 4 of "Cutting a release" in [VERSIONING.md](VERSIONING.md)). Staging is also the site that invited testers will use; "Before inviting testers" in the README lists what to set up first.

## 8. Release to live (☁️ GitHub → ☁️ Cloudflare)
When WM approves, a final PR merges `staging` into `master`. GitHub allows it only once `checks` and `staging-verified` have passed for that same version of `staging`. Another script then publishes to **earthquiz.org**, and waits until the site really serves the new version. Finally the release is tagged with its number on GitHub, as [VERSIONING.md](VERSIONING.md) describes.

## Building, deploying and serving
These happen in order: **build → deploy → serve**.

### What does building the site mean?
Building turns the code people write into the finished files a browser can use. The build:

- **Translates:** browsers can't run TypeScript, the game's language, so it's converted to JavaScript.
- **Combines:** hundreds of small code files become a few larger ones.
- **Shrinks:** anything unneeded is removed, so pages load faster.

The result is a folder called `dist`. It's never edited by hand; after a change, it's built again.

### What's the difference between building on the Mac and on GitHub?
The process is nearly the same, but the purpose differs:

| | 💻 On the Mac | ☁️ On GitHub |
|---|---|---|
| **Why** | To test a change before uploading it | To check a PR, or to publish the site |
| **Started by** | Claude | A script, automatically |
| **Built from** | The files as they are now, even uncommitted | Only code that has been pushed |
| **Computer** | The same Mac each time | A fresh runner, so nothing left over can affect the result |
| **Where the result goes** | Stays on the Mac | Sent to Cloudflare if publishing; otherwise discarded |

The Mac's build isn't uploaded. GitHub always makes its own from the pushed code.

### What's the difference between deploying and serving?
Deploying puts a new version in place. Serving hands it to visitors.

| | Deploying | Serving |
|---|---|---|
| **What happens** | A finished build is sent to Cloudflare | Cloudflare sends the site's files to a visitor's browser |
| **Who does it** | GitHub's runner | Cloudflare |
| **When** | Once per release | Every time someone visits |
| **In a shop** | Stocking the shelves | Serving customers |

After a deploy, GitHub's part is over. If GitHub stopped working, players could still use EarthQuiz, but new versions couldn't be published in the usual way.

A site can also be served without being deployed. When Claude tests on the Mac, the Mac serves the site to its own browser at an address starting `localhost`, meaning "this computer". Nobody else can see it.

## How a deploy works

| Version | What starts it | Tests | Who can see it |
|---|---|---|---|
| **Preview** | Opening or updating a PR | Run separately, so a preview can appear even if they fail | Approved people |
| **Staging** | A merge into `staging` | Unit tests first; a failure stops the deploy. Smoke tests follow, and the full browser tests run alongside | Approved people |
| **Live** | A merge into `master` | Unit tests first; a failure stops the deploy. Then a check that earthquiz.org serves the new version | Everyone |

Each script has the runner download the code, build it and upload it to Cloudflare with a tool called *Wrangler*.

**How Cloudflare knows to trust it:** the runner presents an API token (see [How was this set up?](#how-was-this-set-up)) with each upload. Cloudflare checks it, then accepts the files. Staging and live deploys use a token that GitHub hands only to those two branches, because it can also change the database; previews use their own.

# Part 2: The tests

## What types are there?
The types and tools are standard across projects; most of what they check is specific to EarthQuiz.

| Type | What it asks | EarthQuiz example |
|---|---|---|
| **Lint** | Is the code tidy and free of common mistakes? | Mostly ready-made rules |
| **Type check** | Do the pieces fit together? | Flags text used where a score should be |
| **Unit tests** | Does each rule work? | A 28-day streak gives ×2 XP |
| **Build** | Can it become a finished website? | No errors when assembled |
| **End-to-end tests** | Does it work for a player? | A robot plays the Daily in a real browser |
| **Smoke tests** | Does the published site basically work? | A quick visit to staging after a deploy |

## How do they work?
Most tests **set up a situation, do something, and compare the result with what was expected**. They differ in what they examine.

### Tools that read the code without running it
These work like a proofreader.

- **Lint (ESLint)** breaks the code into its grammar, then looks for patterns known to cause trouble, such as something created but never used.
- **Type check (TypeScript)** gives every piece of data a kind, such as number or text, and follows it through the program. A mismatch is like a plug that doesn't fit the socket.

### Tools that run the code
**Unit tests** run one small rule on its own, with no website or browser:

1. **Set up:** a 28-day streak
2. **Do:** ask the game for the multiplier
3. **Compare:** is it 2?

EarthQuiz's unit tests, 447 of them at the end of December 2026, take less than a minute.

### Tools that use the website
**End-to-end tests (Playwright)** open a private copy of the site in a real browser, normally with no visible window, and operate it like a remote control:

1. **Set up:** open EarthQuiz at the size of a phone screen
2. **Do:** start the Daily and answer five questions
3. **Compare:** does the score appear, and are all the buttons on screen?

They're slower because pages have to load and respond. **Smoke tests** work the same way, but visit the published staging site and check only the basics.

### How does GitHub know the result?
Each tool finishes with a number: 0 means success, and anything else means failure. The PR gets a green tick if every step succeeds, and a red cross if one fails.

## Who writes them, and in what language?
The project does, not GitHub: Claude wrote most of the CI scripts and tests at WM's request. They use:

- **YAML** for the recipe: what starts it and the steps in order. It's more like a structured checklist than a programming language.
- **Bash** for the text commands inside each step.
- **TypeScript and JavaScript**, the game's own languages, for the tests and some helper scripts.

## What if there are no tests?
Tests are stored with the game's code, so they don't need uploading each time. The recipe, a separate file, is what starts the runner:

| What's missing | What happens |
|---|---|
| **The recipe** | Nothing runs |
| **The tests, but not the recipe** | The runner starts, and the checks fail because it can't find them |
| **A test for a new feature** | The existing tests can all pass, even if the new feature is broken |

**The third is the real risk.** A green tick means "nothing we test for is broken", not "everything works".

A PR can also change its own tests, and the runner uses that PR's version. A weakened or deleted test could let a fault through, so someone should look at what changed.

## How often are tests reviewed?
There's no universal standard, and no known schedule for EarthQuiz; pruning has happened as needed. A sensible routine would be:

| When | What to ask |
|---|---|
| **Each PR** | Did this change make a test wrong, or need a new one? |
| **A feature is removed** | Can its tests go too? EarthQuiz did this with its old "move your progress" screen |
| **A bug reaches players** | Why did nothing catch it? Add a test |
| **Checks become slow** | Are any tests duplicated or run too often? |
| **Before a major launch, then every three to six months** | A full audit |

An audit looks for:

- **Obsolete tests:** they check something that no longer exists.
- **Duplicates:** several tests check the same thing.
- **Unreliable tests:** they pass or fail without the code changing. The button test was partly like this, failing only when the day's quiz contained long names. Its warning was real, so the better fix is to always test with long names.
- **Brittle tests:** harmless changes keep breaking them.
- **Gaps:** important features with no test. These matter more than the pruning.

A test that never fails isn't necessarily useless: like a smoke alarm, it may be guarding something important. An inconvenient failure is never a reason to delete one.

## How were tests written before AI?
Mostly by hand, with tools to help. Larger companies often had dedicated test engineers.

| Tool type | How it works | Examples |
|---|---|---|
| **Test frameworks** | Run tests that people have written | JUnit, Jest |
| **Recorders** | Note someone's clicks and typing, then write them out as a test | Selenium IDE, Playwright's recorder |
| **Snapshot tests** | Save a result and flag any later change | Jest snapshots |
| **Random input tools** | Try thousands of odd inputs to break the program | QuickCheck, AFL |
| **Test generators** | Read the code and write a test for each path through it | EvoSuite, Randoop |
| **Ready-made rules** | Find common mistakes with no tests to write | ESLint, TypeScript |

CI recipes were usually copied from a template and adapted.

### What couldn't these tools do?
They didn't know what the program was **meant** to do. A generator could record that a 28-day streak gives ×2, but not whether ×2 was right. If the code had a bug, it could save the bug as the correct answer.

### What has AI changed?
AI can turn a plain-English wish into a test, which is much quicker. But when Claude writes both the code and its test, one misunderstanding can end up in both, and the test will pass. That's why WM still needs to try it.
