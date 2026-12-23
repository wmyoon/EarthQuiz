# Changelog

Every release of EarthQuiz to earthquiz.org, newest first. How releases are numbered and recorded:
[docs/VERSIONING.md](docs/VERSIONING.md).

## 0.6.1 (23 December 2026)

Capital Flight in China is tougher. Saved progress, the beta terms, the database and the data are as in 0.6.0: nothing
to migrate.

### Changed

- Capital Flight, China: no more easy questions, whose answer was nearly always Urumqi, Lhasa or Harbin. A game is now
  three medium questions, then two hard, for up to 7,000 points. World is unchanged. Best scores are kept, and a game
  already under way finishes as it began, out of 5,000 ([#60](https://github.com/wmyoon/EarthQuiz/pull/60)).

## 0.6.0 (22 December 2026)

A new game, Capital Flight, and Play now leads with the Daily; Classic is renamed Free Play. Saved progress keeps its
version and gains one optional setting, whether Learn's Capitals switch is on. For testers, each unfinished round's
time so far is also kept on the device until the round is recorded. The beta terms, the database and the data are as
in 0.5.1: nothing to migrate.

### Added

- New game: Capital Flight. Pick which of four capitals is furthest from a given one, in World and China: five
  questions, two easy, two medium and one hard, for up to 5,000 points
  ([#39](https://github.com/wmyoon/EarthQuiz/pull/39)), ([#44](https://github.com/wmyoon/EarthQuiz/pull/44)),
  ([#46](https://github.com/wmyoon/EarthQuiz/pull/46)), ([#50](https://github.com/wmyoon/EarthQuiz/pull/50)). The
  capitals and China quiz pages mention it ([#51](https://github.com/wmyoon/EarthQuiz/pull/51)).
- Learn shows the chosen place's capital on the map, and a Capitals switch shows them all
  ([#43](https://github.com/wmyoon/EarthQuiz/pull/43)).
- Silhouette, World: finding a neighbour of the mystery country scores 500 even if you don't solve it
  ([#49](https://github.com/wmyoon/EarthQuiz/pull/49)).
- Streak freezes explain themselves: a missed day that a freeze covers shows at once, a "?" explains how freezes work,
  and results say when one is earned or used ([#52](https://github.com/wmyoon/EarthQuiz/pull/52)).

### Changed

- Play leads with the Daily, and the games are in a row that scrolls sideways
  ([#39](https://github.com/wmyoon/EarthQuiz/pull/39)), ([#45](https://github.com/wmyoon/EarthQuiz/pull/45)).
- Classic is now called Free Play: unlimited rounds in the Daily's format
  ([#45](https://github.com/wmyoon/EarthQuiz/pull/45)).
- Misses are drawn in ink, not red, and Passport stamps are drawn as postmarks
  ([#45](https://github.com/wmyoon/EarthQuiz/pull/45)).
- Silhouette: the outline holds still while you guess, the clues line up beneath it, and Give up asks twice
  ([#48](https://github.com/wmyoon/EarthQuiz/pull/48)).
- Silhouette, World: distances are rounded, a round never holds two places that border each other, and the tiniest
  outlines wait until you have answered 15 ([#49](https://github.com/wmyoon/EarthQuiz/pull/49)).
- The welcome no longer says "For adults (18+)" ([#47](https://github.com/wmyoon/EarthQuiz/pull/47)).
- The private reports site leads each page with its key figures, names every game as the app does, and reads far less
  of the database ([#53](https://github.com/wmyoon/EarthQuiz/pull/53)),
  ([#54](https://github.com/wmyoon/EarthQuiz/pull/54)).

### Fixed

- Silhouette: the small outline by the search box is named for screen readers
  ([#42](https://github.com/wmyoon/EarthQuiz/pull/42)).
- How long a round took, in the beta's records, counts only the time it was on screen
  ([#53](https://github.com/wmyoon/EarthQuiz/pull/53)).
- The browser test of the Passport globe's zoom no longer fails on a slow machine
  ([#55](https://github.com/wmyoon/EarthQuiz/pull/55)).

## 0.5.1 (21 December 2026)

Bigger China maps in Name It and Characters, with the Next button kept in one place. Saved progress, the beta terms
and the database are as in 0.5.0: nothing to migrate. The facts files now hold each capital's position, for Capital
Flight; the registries, and so the Daily, are unchanged.

### Changed

- Name It · China: a larger map, and the Next button always just above the names. The score card moves to the top
  of the map for a place in the south ([#34](https://github.com/wmyoon/EarthQuiz/pull/34)).
- Characters: the Next button stays in the same place on every question, and the map fills the screen. The score
  card moves to the top of the map for a place in the south ([#37](https://github.com/wmyoon/EarthQuiz/pull/37)).
- Capital Flight, a game still being built: its rules for building and scoring a game. Players won't see it yet
  ([#36](https://github.com/wmyoon/EarthQuiz/pull/36)).

### Fixed

- Classic: after another tab changes the question, the keyboard is ready to answer it. Enter did nothing until the
  player tabbed to the answer ([#38](https://github.com/wmyoon/EarthQuiz/pull/38)).

### Data

- The game data now knows where every capital is: 246 points, from Natural Earth's populated places (public domain)
  and, for a few, Wikidata (CC0), in the World and China facts files. China's facts file also gains the OpenStreetMap
  credit for the city outlines ([#35](https://github.com/wmyoon/EarthQuiz/pull/35)).

## 0.5.0 (21 December 2026)

Size Off gets harder as the chain grows, and a question left unanswered is now replaced on return. Saved progress keeps
its version; it also holds which places a Size Off chain or a round has shown and passed over, and the Learn tab's last
view and table, all on the device only. The beta terms, the database and the data are as in 0.4.0: nothing to migrate.

### Added

- Size Off: after a chain of 24 in China comes level 2, which sets a province against a country
  ([#29](https://github.com/wmyoon/EarthQuiz/pull/29)).
- Size Off: passing your best brings confetti, a gold banner and gold links, and confetti again on the results
  ([#29](https://github.com/wmyoon/EarthQuiz/pull/29)).

### Changed

- Size Off: pairs start far apart and get closer as your chain grows. The chain shows as a large number with your best
  beside it, and each answer gets a banner ([#29](https://github.com/wmyoon/EarthQuiz/pull/29)).
- In every game but the Daily, a question you have seen and not answered is replaced when you come back: after a
  reload or Save and leave, or after the page was hidden for three seconds or more. In Name It, a question running while
  the page is hidden counts as out of time ([#30](https://github.com/wmyoon/EarthQuiz/pull/30)).
- The Learn tab reopens on the view and table you left ([#31](https://github.com/wmyoon/EarthQuiz/pull/31)).

## 0.4.0 (20 December 2026)

Joining the beta no longer asks for a player name. Saved progress and the database are as in 0.3.2: nothing to migrate
(an account with no name yet is stored with an empty one). The beta terms keep their version: less is recorded, not
more, so testers aren't asked to accept again. The Data policy, About, Leave the beta and the welcome's backup note are
reworded to match.

### Changed

- Joining the beta is one tap: a player name is chosen when the first league is started or joined, in the same window.
  Until then the reports site shows the account as "Player" and the start of its ID
  ([#26](https://github.com/wmyoon/EarthQuiz/pull/26)).
- "Import your progress" is on the welcome window itself, as joining no longer has a name step
  ([#26](https://github.com/wmyoon/EarthQuiz/pull/26)).

## 0.3.2 (19 December 2026)

Small changes and fixes, so What's new keeps 0.3.0's line. Saved progress, the beta terms, the database and the data
are as in 0.3.1: nothing to migrate. The Data policy's wording changes, but nothing new is recorded, so testers aren't
asked to accept it again.

### Added

- The reports site can delete an account nobody uses: one not seen for 30 days, or a duplicate. Players see no change
  ([#20](https://github.com/wmyoon/EarthQuiz/pull/20)).

### Changed

- Every game's start screen can be skipped next time, Pinpoint and Characters included ([#19](https://github.com/wmyoon/EarthQuiz/pull/19)).
- Leaving the beta says that other browsers or Home Screen apps with the same player name lose it too
  ([#18](https://github.com/wmyoon/EarthQuiz/pull/18)).
- The Data policy says an unused or duplicate account may be deleted sooner than 12 months
  ([#21](https://github.com/wmyoon/EarthQuiz/pull/21)), and the beta update window says records are kept for up to 12 months
  ([#22](https://github.com/wmyoon/EarthQuiz/pull/22)).

### Fixed

- Coming back to an account that has been deleted shows the welcome straight away, not a game that vanishes
  ([#23](https://github.com/wmyoon/EarthQuiz/pull/23)).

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

### Changed

- Answers are picked in a window over the round, and capitals from a list of cities instead of typed
  ([#226](https://github.com/wmyoon/Geofusion/pull/226)). What's new: "Pick capitals from a list, no spelling
  needed" ([#232](https://github.com/wmyoon/Geofusion/pull/232)).
- A back arrow at the top of the Data policy page, no World / 中国 switch there, and clearer words in Settings
  ([#231](https://github.com/wmyoon/Geofusion/pull/231)).
- On Results, a tap on a button scrolls the page to its part
  ([#227](https://github.com/wmyoon/Geofusion/pull/227)).
- Guards on the deploy workflows, and the browser tests on every push to staging
  ([#225](https://github.com/wmyoon/Geofusion/pull/225)).

### Fixed

- Importing a backup keeps the name you chose, without signing up again
  ([#229](https://github.com/wmyoon/Geofusion/pull/229)).
