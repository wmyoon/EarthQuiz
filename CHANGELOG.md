# Changelog

Every release of EarthQuiz to earthquiz.org, newest first. How releases are numbered and recorded:
[docs/VERSIONING.md](docs/VERSIONING.md).

## 0.10.1 (31 December 2026)

Pinpoint lets you choose a region in the game itself, Games remembers it, and the Passport plays Pinpoint at your own
difficulty. Saved progress keeps its version and gains one optional setting, the region Pinpoint keeps for each map; it
stays on the device and is not among the things a visit records. An older copy of EarthQuiz drops it when it next
saves, and Pinpoint is then on the whole map again. The beta terms, the database and the data are as in 0.10.0: nothing
to migrate.

### Added

- Pinpoint's window has a Region row under the difficulties. It opens a list of the map's regions: the whole world and
  its six regions, or for 中国 all of China, the larger provinces and its five regions. The window's title, its counts
  and its round follow the region chosen. Oceania has no Hard: at Hard it is grey in the list and says "Easy and Normal
  only" ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).
- Passport: a region's page has your own difficulty on a button beside Play. The button opens the list of difficulties
  with that region's counts, and Play starts at the one chosen, where it always started at Easy
  ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).

### Changed

- Games keeps Pinpoint's region for each map, as it keeps the difficulty, and Pinpoint's line names it: "Find countries
  in Europe." The button on Pinpoint's row opens "Difficulty and region", so the region can be changed with the game's
  window skipped ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).
- The result of a Pinpoint round in a region ends its top line with the region, where it had the map's name
  ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).
- Pinpoint: on a phone under 600 px tall, the window before a round leaves out the line on leaving a round, to make
  room for the Region row. The game's ? still has it ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).

### Fixed

- A round of Pinpoint played from the Passport no longer puts Games back to Easy
  ([#148](https://github.com/wmyoon/EarthQuiz/pull/148)).
- A browser test of a Daily's result took the Daily's own number for a rank, and failed on every pull request from
  30 December ([#149](https://github.com/wmyoon/EarthQuiz/pull/149)).

## 0.10.0 (29 December 2026)

EarthQuiz has a new logo: its name, with the globe and pin as the Q. The welcome says what joining shares in friendlier
words. What EarthQuiz records has not changed, so nobody is asked to agree again. Saved progress, the beta terms, the
database and the data are as in 0.9.2: nothing to migrate.

### Changed

- The new logo takes the place of the round one and the name beside it: at the top of Games and Home, of the public
  pages, and of the page a copy shows once its account has moved. It is in line with the Daily under it, and light in
  dark mode. Learn, Results and Passport keep the round logo beside their own titles, and the app's icon is the same
  ([#144](https://github.com/wmyoon/EarthQuiz/pull/144)).
- The welcome, and a league's invitation, now say "By joining, you agree to share how you play with EarthQuiz, to help
  make it better" ([#144](https://github.com/wmyoon/EarthQuiz/pull/144)).
- The picture shown when a link to EarthQuiz is shared has the new logo. Apps that keep a copy of a link's picture can
  show the old one for a while ([#145](https://github.com/wmyoon/EarthQuiz/pull/145)).

### Fixed

- On the narrowest phones, 320 px wide, the "beta" mark beside the name was cut off
  ([#144](https://github.com/wmyoon/EarthQuiz/pull/144)).
- A browser test of the globe's keys no longer fails for a few minutes each morning
  ([#141](https://github.com/wmyoon/EarthQuiz/pull/141)).

## 0.9.2 (29 December 2026)

Leagues say who is ahead when players are level. A week level on points and on how close the answers were now goes to
the quicker total time, where the players shared the place and were listed A to Z. Places in the week under way can
change for players who are level. Saved progress, the beta terms, the database and the data are as in 0.9.1: nothing
to migrate.

### Added

- `docs/scoring_explanation.md` says how league positions are worked out, in players' words
  ([#140](https://github.com/wmyoon/EarthQuiz/pull/140)).

### Changed

- A league's week goes by points, then the closer answers, then the quicker total time over the six days that count.
  The total shows under the names of the players it separates ([#140](https://github.com/wmyoon/EarthQuiz/pull/140)).
- Once all seven days are played, the lowest still falls away. Where the lowest are level, as seven perfect days are,
  it is now the slowest, where it was the latest, so a quick Sunday counts
  ([#140](https://github.com/wmyoon/EarthQuiz/pull/140)).
- Players with the same time too share the place, shown as 1= in both of a league's tables and read aloud as "joint
  1st". They are listed by who joined the league first, not A to Z
  ([#140](https://github.com/wmyoon/EarthQuiz/pull/140)).

### Fixed

- The line about your league under a Daily's result could say "quicker" where the closer answers had settled the place
  ([#140](https://github.com/wmyoon/EarthQuiz/pull/140)).

## 0.9.1 (29 December 2026)

Every stamp you have earned is now a drawing you can look through: in a row on Results, in a row on the Passport, and
in each region's window, which shows every place there, stamped or not. A correct answer is called "correct"
everywhere. Saved progress, the beta terms, the database and the data are as in 0.9.0: nothing to migrate.

### Added

- Results has a new part, Stamps, between Skills and History, with its own button in the row at the top: every stamp of
  the map on show, the newest first, in one row that scrolls sideways, with how many you have of how many there are
  ([#137](https://github.com/wmyoon/EarthQuiz/pull/137)).

### Changed

- Passport: every stamp is in a row that scrolls sideways, where only the latest five were shown. More phones have it
  in Safari: an iPhone 13, 16 or 17 Pro now shows it for 中国, and a 13 mini for the World, with a smaller map to make
  room. Where it would push a region out of view, as on an iPhone SE, the line on how a stamp is earned stays instead
  ([#137](https://github.com/wmyoon/EarthQuiz/pull/137)).
- Passport: a region's window shows every place in it as a stamp, in place of the lists of names: stamped with its
  date, started in the lighter colour, or not yet as a dashed ring. The window reaches up to the top bar, and its name,
  Close, the count, the bar and Play stay in view while the stamps scroll
  ([#137](https://github.com/wmyoon/EarthQuiz/pull/137)).
- A correct answer is called "correct" where Quick Pick, Characters, the Passport and Size Off said "right", on screen
  and read aloud. A Quick Pick round from before the marks reads "7 of 10 correct" in Results' list; nothing saved is
  changed ([#136](https://github.com/wmyoon/EarthQuiz/pull/136)).

## 0.9.0 (28 December 2026)

Every game's difficulty is Easy, Normal or Hard, shown on its row on the Games page and changed there. Quick Pick's
Easy has no clock, and Capital Flight's globe is hidden until you ask for it. Progress you import now moves with you:
an account is played in one copy of EarthQuiz at a time. The smallest countries can be found and tapped. Saved
progress keeps its version and gains optional fields: each map's own difficulty, a Pinpoint round's difficulty in
Results' list, and what a copy knows of its account's moves. **Capital Flight's bests start afresh.** The database
gains migration 0008: three columns on `players` for an account's moves. The beta terms stay at version 3: the data
policy names what the three columns hold, says "difficulty" where it said "level", and is dated 28 December 2026; no
tester is asked to agree again. The data: Sint Maarten's and Saint Martin's outlines are rebuilt, and the places' own
data is unchanged, so the Daily asks what it would have.

### Added

- Games: each game with difficulties shows the one it is at, on a button at the end of its name's line. A press opens
  a list over Games, each difficulty with what it asks, and the choice is kept as it is pressed; a press anywhere else
  on the row plays. So the difficulty can be changed with the game's window skipped. The World and 中国 each keep their
  own. A round left under way shows its difficulty in plain words
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Quick Pick has an Easy with no clock: 125 countries, 10 marks for a correct pick however long it takes, and a
  question you leave counts as a miss. Normal (125 countries) and Hard (175) are against the clock, 10 seconds each,
  as its two levels were ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Capital Flight has "Show globe −10": each question begins with the globe hidden and a plane flying from the
  question's capital, and the button shows the globe for that question, at 10 marks off what the pick earns
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).

### Changed

- Every game's difficulties are named Easy, Normal and Hard, and the word is "difficulty" wherever a game's level or
  set-up was named: the windows before a round, the results, Results' list of rounds, the public pages and the
  reports. "Level" now means your XP level alone ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Pinpoint in the World: Easy is 125 countries, Normal all 212 countries and territories, Hard the 159 joined to
  another, with no borders. "All but the smallest" (175) has gone from Pinpoint: its players are at Normal, and its
  best is not carried over. In 中国 its three are Easy (in English), Normal (in Chinese, in full) and Hard (in full or
  short) ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Quick Pick's bests go with what they asked: Well-known's to Normal, All but the smallest's to Hard. Silhouette is
  Normal (north at the top) or Hard (rotated); Characters is Normal (in full) or Hard (one character)
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- **Breaking:** Capital Flight's bests start afresh, as a score made with the globe in view can't be compared with one
  made without. The old bests stay in saved progress and are no longer shown. In 中国 its two rounds are now Easy and
  Normal: "one capital is only just furthest" is Normal there and Hard in the World
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Size Off in 中国 says "Level Up" where it said "Level 2" ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- **Breaking:** importing your progress now moves it. The copy that imports a file's account takes it, and the copy
  the file came from shows one page that says where to play, with "Play here instead" to take it back; a league's
  invitation can still be accepted there. One account can no longer be played in two places at once. A copy older than
  this release whose account has been taken plays on with what it has, and shows "Your progress has moved to another
  copy of EarthQuiz." where it sends something, until it updates
  ([#129](https://github.com/wmyoon/EarthQuiz/pull/129)).
- The circles round the smallest places show on land in every map round, and when Andorra, Liechtenstein, Monaco or
  San Marino is the answer on the globe its circle is in the answer's colour. Pinpoint with no borders keeps its land
  blank until the answer is in ([#130](https://github.com/wmyoon/EarthQuiz/pull/130)).
- Sint Maarten and Saint Martin are each drawn with their whole island, the other's part in grey, wherever a place is
  drawn on its own: Learn's card, Silhouette, Size Off, the quiz's outline question and the place pages
  ([#128](https://github.com/wmyoon/EarthQuiz/pull/128)).
- The data policy's full list says how many times an account has moved, when it last did and whether into an app on a
  Home Screen ([#129](https://github.com/wmyoon/EarthQuiz/pull/129)), and says "difficulty" where it said "level"
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)). It is dated 28 December 2026. What is recorded has not
  changed in kind, so no tester is asked to agree again.

### Fixed

- Learn: capital names can be read in dark mode ([#128](https://github.com/wmyoon/EarthQuiz/pull/128)).
- Learn: Andorra, Liechtenstein, Monaco and San Marino can be chosen by tapping. A tap inside the country's circle, or
  just outside it, chooses it ([#128](https://github.com/wmyoon/EarthQuiz/pull/128)).
- On the globe, a press on the line of a small place's circle is no longer lost, in Learn and in rounds
  ([#128](https://github.com/wmyoon/EarthQuiz/pull/128)).
- Games: Capital Flight's row says Resume when a round was left under way
  ([#133](https://github.com/wmyoon/EarthQuiz/pull/133)).
- Behind the app: four browser tests no longer fail by chance, three of the warm-up
  ([#126](https://github.com/wmyoon/EarthQuiz/pull/126)), ([#131](https://github.com/wmyoon/EarthQuiz/pull/131)) and
  the globe's with no borders ([#127](https://github.com/wmyoon/EarthQuiz/pull/127)); and notes in the code say the
  words of "one copy plays" are approved ([#132](https://github.com/wmyoon/EarthQuiz/pull/132)).

### Data

- Sint Maarten's and Saint Martin's outline files each hold the whole island, with the other's part marked. No line is
  changed: a new script, `scripts/share-island-outlines.mjs`, joins the two files along the border they share. The
  other 210 outlines are the same to the byte, and the registry files are unchanged, so the Daily's questions are as
  they were ([#128](https://github.com/wmyoon/EarthQuiz/pull/128)).

## 0.8.5 (27 December 2026)

Home's globe now says that it can be turned: left untouched for two seconds, it has "turn the globe" written under it
by hand. Saved progress, the beta terms, the database and the data are as in 0.8.4: nothing to migrate.

### Added

- Home: when the globe has been left untouched for two seconds, "turn the globe" is written under it by hand, with an
  arrow the way the globe turns. Turning the globe begins the warm-up, and the words go at the first touch. They are
  on the World's Home only, until today's Daily is begun ([#123](https://github.com/wmyoon/EarthQuiz/pull/123)).

## 0.8.4 (27 December 2026)

On the calendar in Results, a perfect Daily shows your time in a yellow circle, and your streak is a gold band behind
its days. Saved progress, the beta terms, the database and the data are as in 0.8.3: nothing to migrate.

### Changed

- Results' calendar: a Daily of 50 out of 50 is a yellow circle with your time in place of the number 50. The circle
  is empty where the time wasn't kept, as for a day from before EarthQuiz kept times, and where it was 100 minutes or
  more. A screen reader says the time with the score ([#120](https://github.com/wmyoon/EarthQuiz/pull/120)).
- Results' calendar: your streak is a pale gold band behind the days that counted, in place of the line under them. It
  runs on from week to week, and is closed where a streak starts and ends. A day a freeze covered has its snowflake
  beside the date, and a thin line through it joins the streak on either side
  ([#120](https://github.com/wmyoon/EarthQuiz/pull/120)).

## 0.8.3 (27 December 2026)

Small fixes: Pinpoint's instructions say what happens if you leave a round, and How to play and Settings list the games
in the Games page's order. Saved progress, the beta terms, the database and the data are as in 0.8.2: nothing to
migrate.

### Fixed

- Pinpoint: How to play says what happens if you leave during a round, as in every other game: the place you were on is
  replaced by a new one. On a small phone the World's four levels leave no room for it before a round, and it is in the
  game's ? alone ([#116](https://github.com/wmyoon/EarthQuiz/pull/116)).
- How to play and Settings' "Instructions before a game" list the games in the Games page's order: Capital Flight,
  Characters, Silhouette. Review stays last ([#116](https://github.com/wmyoon/EarthQuiz/pull/116)).
- Behind the app: comments that no longer matched the code are corrected, and the script that builds China's data dates
  Macau's area 2024, from the data's next rebuild ([#116](https://github.com/wmyoon/EarthQuiz/pull/116)).

## 0.8.2 (27 December 2026)

Daily History is no longer a page of its own: Results holds your streak and one calendar of every Daily, with each
day's score and whether it counted for your streak. Behind the app, the code is tidier and its documents are
corrected, with a few small faults put right. A visit's record no longer names a Daily History screen: time on the
calendar is recorded as time on Results. Saved progress, the beta terms, the database and the data are as in 0.8.1:
nothing to migrate.

### Changed

- Results shows your streak and every Daily on one calendar, in the Daily's part: a month to a page, each day with
  its score or the sign to play it, a line under the days that counted for your streak, and a snowflake where a
  freeze covered one. A day you played opens its answers; a day you missed can be played, for practice XP. The Daily
  History page is gone, with its two charts, and an old link to it opens Results at the Daily
  ([#114](https://github.com/wmyoon/EarthQuiz/pull/114)).
- Results' row of buttons is Leagues, Daily, Level, Skills, History. The streak is in the Daily's part, which is
  there before a first Daily is finished, and in China too ([#114](https://github.com/wmyoon/EarthQuiz/pull/114)).
- Free Practice's How to play and the capitals page no longer say that an answer is typed: names are picked from a
  list, and numbers set on a dial ([#113](https://github.com/wmyoon/EarthQuiz/pull/113)).
- Tidier code behind the same app: the stylesheet is 17 files, one for each part of the app, and the README, the
  source map and the guides match the code ([#113](https://github.com/wmyoon/EarthQuiz/pull/113)).

### Fixed

- Settings: the Import button shows the keyboard's focus ([#113](https://github.com/wmyoon/EarthQuiz/pull/113)).
- Pinpoint: a screen reader is told that one Enter drops the pin and submits it. It said to press Enter again
  ([#113](https://github.com/wmyoon/EarthQuiz/pull/113)).
- Silhouette: on a short screen, such as an iPhone SE's, the outline no longer grows at the answer
  ([#113](https://github.com/wmyoon/EarthQuiz/pull/113)).

## 0.8.1 (27 December 2026)

About and How to play now say how to improve with Learn and Review, and Learn opens with a short window that says how
to use it. Saved progress keeps its version and gains one optional setting, whether Learn's window is switched off; it
stays on the device and is not among the things a visit records. The beta terms, the database and the data are as in
0.8.0: nothing to migrate.

### Added

- How to improve, on About (the site's page and the app's) and at the foot of How to play: six questions on using
  Learn and Review, with a button that opens Learn ([#108](https://github.com/wmyoon/EarthQuiz/pull/108)).
- Learn opens with a short window that says how to use it. Its box, Skip this screen next time, switches it off, and
  so does a switch for Learn in Settings, under Instructions before a game. It never comes up over a place opened from
  an answer or a link ([#108](https://github.com/wmyoon/EarthQuiz/pull/108)).

### Fixed

- The browser test of Learn's switch no longer fails by chance
  ([#109](https://github.com/wmyoon/EarthQuiz/pull/109)).
- The iPhone Safari script works again: its checks match the app, and it says plainly where the driver can't reach
  Safari ([#110](https://github.com/wmyoon/EarthQuiz/pull/110)).

## 0.8.0 (26 December 2026)

Settings is laid out like a phone's own settings, each game's opening window says what the game is for and lists its
levels, and two games have new names: Name It is now Quick Pick, and Free Play is now Free Practice. Saved progress
keeps its version and gains one optional field, Capital Flight's last level; rounds and records made under the old
names go on under the new ones. The beta terms, the database and the data are as in 0.7.4: nothing to migrate.

### Added

- Quick Pick's World map has a button at its top right that shows more of the world round the place
  ([#104](https://github.com/wmyoon/EarthQuiz/pull/104)).
- Capital Flight is played at one level, Easy, Normal or Hard, chosen before the round; China has no Easy level
  ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)).
- About is a page inside the app, opened from Settings ([#104](https://github.com/wmyoon/EarthQuiz/pull/104)).

### Changed

- Settings is laid out like a phone's own settings, with a switch for each game's instructions, and the gear is in
  the top right corner. The window for your name lists your leagues, and each opens its league
  ([#104](https://github.com/wmyoon/EarthQuiz/pull/104)).
- Name It is now Quick Pick, with a stopwatch for its picture
  ([#104](https://github.com/wmyoon/EarthQuiz/pull/104)), and Free Play is now Free Practice
  ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)). Their addresses and records are unchanged.
- Each game's opening window says what the game is for and lists every level with what it asks. Two of the World's
  levels have new names: All but the smallest, and Borders hidden
  ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)).
- The games are on a card under the Daily, and a played Daily shows its score, its streak and the wait for the next
  one ([#103](https://github.com/wmyoon/EarthQuiz/pull/103)). Size Off comes before Quick Pick in the list
  ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)).
- Silhouette: the list of countries is one name to a line, and the outline stays still while you choose
  ([#102](https://github.com/wmyoon/EarthQuiz/pull/102)).
- Quick Pick in China shows its four names in Chinese alone ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)).
- The beta's update screen has two answers, Leave the beta and Stay in the beta: Not now has gone
  ([#105](https://github.com/wmyoon/EarthQuiz/pull/105)).
- The data policy calls Settings' row for leaving by its new name, Delete everything, and is dated 26 December 2026.
  What is recorded is unchanged, so no tester is asked to agree again
  ([#104](https://github.com/wmyoon/EarthQuiz/pull/104)).

### Fixed

- Pinpoint's Skip and Drop pin buttons stay at the foot of the screen
  ([#101](https://github.com/wmyoon/EarthQuiz/pull/101)).

## 0.7.4 (25 December 2026)

A Daily's score goes to your leagues by itself, a league shows medals and the best six days of the week, and testers
can send feedback and report a mistake in a question. **The beta terms are now version 3:** every tester is asked to
agree again before anything new is recorded. The database gains migrations 0005 to 0007 (visits and games, answer
totals, feedback); `daily_scores.untimed` and `streak` are no longer read and are still to be dropped. Saved progress
and the data are as in 0.7.0. There are no releases numbered 0.7.1 to 0.7.3.

### Added

- Testers can send feedback from Settings, and report a mistake in a question from its answer's window
  ([#97](https://github.com/wmyoon/EarthQuiz/pull/97)).
- Once testers agree, EarthQuiz also records visits, how each game was set up and went, and more about errors
  ([#81](https://github.com/wmyoon/EarthQuiz/pull/81)).
- Once testers agree, each answer adds to a total for its place, kept under no ID or name
  ([#93](https://github.com/wmyoon/EarthQuiz/pull/93)).
- Reports: a Questions page shows how each game's questions are answered
  ([#94](https://github.com/wmyoon/EarthQuiz/pull/94)), and a Feedback page shows what testers wrote and the mistakes
  they reported ([#98](https://github.com/wmyoon/EarthQuiz/pull/98)).

### Changed

- **Breaking:** your Daily score goes to your leagues by itself as you finish, and the Post button has gone. A league
  shows everyone's medals today and their best six days of the week; streaks have gone from leagues. A copy older than
  this release can't open a league and says it needs updating ([#79](https://github.com/wmyoon/EarthQuiz/pull/79)).
- The data policy and the welcome say what version 3 records; the policy is dated 25 December 2026
  ([#79](https://github.com/wmyoon/EarthQuiz/pull/79)), ([#81](https://github.com/wmyoon/EarthQuiz/pull/81)),
  ([#93](https://github.com/wmyoon/EarthQuiz/pull/93)), ([#97](https://github.com/wmyoon/EarthQuiz/pull/97)).

## 0.7.0 (24 December 2026)

A new Home page with a globe, a Games tab, and a Daily with no clock: every answer is now marked out of 10, with
medals, and estimates are set on a dial. Saved progress keeps its version and gains optional fields: a round's marks,
Name It's and Silhouette's last level, and Pinpoint's new level; a Daily's clock is no longer kept. The beta terms,
the database and the data are as in 0.6.1: nothing to migrate. Leagues: a day posted before this release keeps the
score it was given, so the week of 21 December adds days in points to days in marks.

### Added

- New Home page with a globe lit by day and night as they are right now, and a Games tab with every game in one list.
  Once the Daily is played, its five places show on the globe, each in the colour of your answer
  ([#59](https://github.com/wmyoon/EarthQuiz/pull/59)), ([#65](https://github.com/wmyoon/EarthQuiz/pull/65)). The
  globe turns by hand, and a tap brings each of the day's places to the front
  ([#72](https://github.com/wmyoon/EarthQuiz/pull/72)).
- A warm-up on Home's globe before the Daily: touch it and turn it to find a country. Not scored
  ([#73](https://github.com/wmyoon/EarthQuiz/pull/73)).
- A population or an area is set on a dial: no more typing zeros ([#66](https://github.com/wmyoon/EarthQuiz/pull/66)),
  ([#70](https://github.com/wmyoon/EarthQuiz/pull/70)). After an estimate, a scale shows how close you were
  ([#77](https://github.com/wmyoon/EarthQuiz/pull/77)).
- Results shows your Daily average and medals, and Daily History has every past Daily to play
  ([#76](https://github.com/wmyoon/EarthQuiz/pull/76)).
- Choose what Pinpoint, Name It and Characters ask, the same way in each; Name It gets well-known countries
  ([#74](https://github.com/wmyoon/EarthQuiz/pull/74)).
- Silhouette: choose to have each outline rotated by a random amount
  ([#83](https://github.com/wmyoon/EarthQuiz/pull/83)).
- Pinpoint has a new level, No borders: find countries on a map with no borders drawn
  ([#89](https://github.com/wmyoon/EarthQuiz/pull/89)).
- An out-of-date copy of EarthQuiz says it needs updating ([#64](https://github.com/wmyoon/EarthQuiz/pull/64)).

### Changed

- **Breaking:** from Monday 11 January 2027 the Daily asks its five questions in the same order every day, and stops
  repeating places. A copy older than this release can't play the Daily from that day and says it needs updating
  ([#68](https://github.com/wmyoon/EarthQuiz/pull/68)).
- The Daily has no clock, no time limit and no hints ([#64](https://github.com/wmyoon/EarthQuiz/pull/64)).
- Every answer is marked out of 10, with gold, silver and bronze medals; a Daily is out of 50. A league goes by marks,
  then by the exact score ([#69](https://github.com/wmyoon/EarthQuiz/pull/69)). Every game's score is in marks: Name
  It, Characters and Capital Flight out of 100, Silhouette out of 50. Rounds played before are still shown in points
  ([#71](https://github.com/wmyoon/EarthQuiz/pull/71)).
- Every question has its button in one place at the foot, a map answer fits the screen, and a first Daily opens on its
  first question ([#63](https://github.com/wmyoon/EarthQuiz/pull/63)). After each answer more of the map shows, most
  of all on small phones ([#87](https://github.com/wmyoon/EarthQuiz/pull/87)).
- Once the Daily is played, its five marks line up over the button, which now says Answers
  ([#67](https://github.com/wmyoon/EarthQuiz/pull/67)). The Daily keeps its place between Home and the games, and your
  level and streak are on Results ([#92](https://github.com/wmyoon/EarthQuiz/pull/92)).
- Name It has a bigger map, with the four names in a clear window over it and the answer in their place
  ([#75](https://github.com/wmyoon/EarthQuiz/pull/75)).
- Size Off has a new look: two larger outlines side by side on the sea, with the names in a window below and the
  answer in their place ([#85](https://github.com/wmyoon/EarthQuiz/pull/85)).
- Silhouette: your guess goes in the next box, and the outline fills most of the screen while you choose a name. In
  every list of names, slide a finger along one row of letters ([#90](https://github.com/wmyoon/EarthQuiz/pull/90)).
- Pinpoint: the pin falls onto the map like a dropped pin, and its tap sounds as it lands
  ([#86](https://github.com/wmyoon/EarthQuiz/pull/86)). On taller phones the globe fills its whole frame
  ([#88](https://github.com/wmyoon/EarthQuiz/pull/88)).
- Every button, box to type in and stepper has the same slightly rounded corner
  ([#58](https://github.com/wmyoon/EarthQuiz/pull/58)), ([#91](https://github.com/wmyoon/EarthQuiz/pull/91)).

### Fixed

- In several leagues, the buttons to switch between them look right again after posting a Daily
  ([#78](https://github.com/wmyoon/EarthQuiz/pull/78)).
- After a round of ten, every answer shows, however long the name on the Study button
  ([#80](https://github.com/wmyoon/EarthQuiz/pull/80)).
- Characters: a tap low on the map no longer skips the answer ([#82](https://github.com/wmyoon/EarthQuiz/pull/82)).
- A quick second tap on See results no longer starts a new round ([#84](https://github.com/wmyoon/EarthQuiz/pull/84)).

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
