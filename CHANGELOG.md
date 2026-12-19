# Changelog

Every release of EarthQuiz to earthquiz.org, newest first. How releases are numbered and recorded:
[docs/VERSIONING.md](docs/VERSIONING.md).

## 0.3.1 (19 December 2026)

Fixes only, so What's new keeps 0.3.0's line. The beta terms, the database and the data are as in 0.3.0: nothing to
migrate. Saved progress keeps its version; it can also hold, for a short time, the key of an account the device is
leaving, which is never exported.

### Fixed

- Importing progress in Settings keeps your leagues: the device moves to the file's account, joins it to the leagues
  of the account it had, and deletes that one, instead of asking which name to keep. If the connection drops, it
  finishes the next time EarthQuiz opens ([#14](https://github.com/wmyoon/EarthQuiz/pull/14)).
- A file with less progress than the device says so before it replaces anything, in Settings and on the welcome
  screen ([#14](https://github.com/wmyoon/EarthQuiz/pull/14)).
- Leagues list and count only players seen in the last 30 days, so abandoned accounts drop off the table. Nobody is
  removed, and a player is listed again the day they play
  ([#15](https://github.com/wmyoon/EarthQuiz/pull/15)).

## 0.3.0 (18 December 2026)

What's new: "Import your progress on the welcome screen". Saved progress, the beta terms, the database and the
data are as in 0.2.0: nothing to migrate.

### Added

- Progress can be imported when you first open EarthQuiz, on the "Choose your player name" step. Your account moves
  to the new browser or the Home Screen app with your name and leagues, and you don't join a second time
  ([#11](https://github.com/wmyoon/EarthQuiz/pull/11)).

### Changed

- Where a player name is chosen, **Suggest** sits beside the name box on one line, and the name step no longer says
  "No need to use your real name" ([#11](https://github.com/wmyoon/EarthQuiz/pull/11)).
- Docs: a change the wiki describes names its wiki page in the pull request
  ([#10](https://github.com/wmyoon/EarthQuiz/pull/10)).

## 0.2.0 (18 December 2026)

What's new: "Results explains your skill scores". Saved progress, the beta terms, the database and
the data are as in 0.1.2: nothing to migrate.

### Added

- Results explains what your skill scores mean: a **?** in the corner of the Skills card opens a sheet on the
  bars, the percentages and the question counts ([#7](https://github.com/wmyoon/EarthQuiz/pull/7)).

### Changed

- Every help **?** (the round bars, the leagues card, the Skills card) is drawn in a circle, and the Chinese name
  question is labelled "Chinese name" everywhere ([#7](https://github.com/wmyoon/EarthQuiz/pull/7)).

## 0.1.2 (17 December 2026)

The first release from this repository (`docs/VERSIONING.md`, section 9). Nothing players will notice, so What's
new keeps 0.1.0's line. Saved progress, the beta terms, the database and the data are as in 0.1.1: nothing to
migrate.

### Changed

- Live deploys now check that earthquiz.org is serving the new version
  ([#236](https://github.com/wmyoon/Geofusion/pull/236), in the old repository).
- Pull request previews get their own Cloudflare token, which can't change a database
  ([#2](https://github.com/wmyoon/EarthQuiz/pull/2)).
- Docs describe the move to the EarthQuiz repository and the guard rails now in force
  ([#1](https://github.com/wmyoon/EarthQuiz/pull/1)), when changes are tested by hand, and what to set up before
  inviting testers to staging ([#3](https://github.com/wmyoon/EarthQuiz/pull/3)).

## 0.1.1 (17 December 2026)

Fixes only, so What's new keeps 0.1.0's line and players aren't told about it. Saved progress, the beta terms, the
database and the data are as in 0.1.0: nothing to migrate.

### Fixed

- Update no longer stalls when pressed while Play is still loading. Chrome could leave the new version waiting for
  30 s, with "That didn't work" after 8 ([#234](https://github.com/wmyoon/Geofusion/pull/234)).

### Changed

- Deploys use a pinned copy of Wrangler, installed with the other dependencies, instead of downloading the newest
  (SEC-4, [#230](https://github.com/wmyoon/Geofusion/pull/230)). Players won't notice it.
- Releases are numbered, tagged and listed here ([#228](https://github.com/wmyoon/Geofusion/pull/228)).

## 0.1.0 (17 December 2026)

The first numbered release ([#233](https://github.com/wmyoon/Geofusion/pull/233)). Builds from before it report
0.1.0 too, each with its own commit.

### Added

- Capitals are picked from a list of cities instead of typed ([#226](https://github.com/wmyoon/Geofusion/pull/226)).
- A back arrow at the top of the Data policy page ([#231](https://github.com/wmyoon/Geofusion/pull/231)).

### Changed

- Countries and capitals are picked in a window over the round, so the question and the outline stay in view
  ([#226](https://github.com/wmyoon/Geofusion/pull/226)).
- On Results, a tap on a button scrolls the page to its part ([#227](https://github.com/wmyoon/Geofusion/pull/227)).
- The Data policy page no longer has the World / 中国 switch, which did nothing there
  ([#231](https://github.com/wmyoon/Geofusion/pull/231)).
- Clearer words in Settings: "Show instructions, before a game" ([#231](https://github.com/wmyoon/Geofusion/pull/231)).
- Guards on the deploys, and the full browser tests on every change to staging
  ([#225](https://github.com/wmyoon/Geofusion/pull/225)). Players won't notice it.
- The What's new line for this release: "Pick capitals from a list, no spelling needed"
  ([#232](https://github.com/wmyoon/Geofusion/pull/232)).

### Fixed

- Importing a backup keeps the name you chose, without signing up again
  ([#229](https://github.com/wmyoon/Geofusion/pull/229)).
