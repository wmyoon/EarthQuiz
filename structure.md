# EarthQuiz source map

Every source file in `src/`, `server/` and `functions/` has an entry here: add one with a new file, and take it out with
the file. What a file does in detail is in the comment at its top.

```
index.html                 entry page: title, description and structured data, and the words search engines and AI
                           crawlers read (the app replaces them as it starts)
src/
  main.tsx                 mounts <Root>; loads fonts and the global CSS (ui/tokens.css, styles/, screens/home.css)
  Root.tsx                 one screen per route; lazy-loads every screen but Games, and what follows leaving the beta
  App.tsx                  the round screen for Free Practice (classic), the Daily, Pinpoint and Review: its state, and the
                           parts of app/ that draw it
  types.ts                 shared types: GeoScope, QuizDimension, registry records, QuestionResult
  vite-env.d.ts            types for what the build puts in (import.meta.env, __APP_VERSION__…)
  styles/                  the app's own styles, loaded by main.tsx in this order, which matters: where two rules weigh the
                           same, the later one wins. A screen with a stylesheet of its own has it beside it
    base.css               the page, cards, buttons and grid
    question.css           a question: its words, hint and fields; the marks and their key
    map.css                the flat map, its pins, and names on the globe
    tables.css             tables and lists
    feedback.css           what follows an answer: score, options marked, badges, bars; and reduced motion, for the whole app
    globe.css              the 3D globe and the pin's fall
    summary.css            the Daily's share card and the level's bar
    learn.css              Learn; and 44 px for every link and disclosure
    silhouette-guesses.css Silhouette's table and form, and the pictures of what a question compares
    passport.css           Passport, painted maps, Characters' question, and notices
    round.css              the frame of every round: its bar, the question, and the dock with the button
    silhouette.css         Silhouette's boxes
    quick-pick.css         Quick Pick, and what Size Off's screen shares with it
    size-off.css           Size Off's pair
    capital-flight.css     Capital Flight
    round-phone.css        the games that fill a phone's screen
    size-off-chain.css     Size Off's chain, level 2 and confetti
  app/router.ts            hash routes (#/classic/world, #/learn/china/CN-GD…): parseHash / routeHash
  app/pageTitle.ts         the name of each screen, for the top bar and the browser tab
  app/frontDoor.ts         where the site opens: the bare address is Home until a first Daily is finished here
  app/useOutlines.ts       the accurate outlines on a screen: loaded once, with the map's shape if one can't be had
  app/appUpdate.ts, app/updateText.ts   a new version of the app: finding it, when it may take over, and what is said as it does
  app/serviceWorker.ts     the offline copy: registering it, and keeping it out of development
  app/stage.ts             which copy of the site this is: live, staging or a pull request's preview
  app/tabletFit.ts         the larger column on a tablet held upright
  app/dailyLink.ts         where a Daily's address leads when it doesn't say to start or resume it
  app/howToPlay.tsx        how to play each game, in words, for its intro window and its ?
  app/DailyRules.tsx, app/daily-rules.css   how to play the Daily, in steps, with pictures
                           — the round screen (App.tsx), as rules with no React in them:
  app/roundReducer.ts      the state of one round, and every change to it
  app/roundSync.ts         resuming a round, and keeping it in step with other tabs
  app/roundEnd.ts, app/scoreRound.ts   what ends a round, and where its score is recorded
  app/roundHelpers.ts      small helpers shared by the round screen and its parts
                           — and as hooks:
  app/useRegistries.ts     the places' data, loaded for the map being played
  app/useDaily.ts          the Daily's clock: the screen drawn again at 00:00 UTC
  app/useDailyShare.ts     a finished Daily's text to share, and copying or sharing it
  app/useQuestionKeys.ts   where the focus goes on each question, and the number keys
  app/useSharedRoundSync.ts   word that another tab may have changed this round
  app/useBackAfterAway.ts  word that the player is back after a while away
                           — and as what is drawn:
  app/RoundHeader.tsx, app/RoundMarks.tsx   the round's bar, and its row of marks
  app/LoadingScreen.tsx    while the places load, or once they couldn't be
  app/PinpointIntro.tsx, app/ReviewIntro.tsx   what Pinpoint's window asks before a round (its difficulty and its region), and what Review shows when nothing is due
  app/QuestionView.tsx     the question on screen: the prompt, the picture or map, the answer and what came of it
  app/RoundSummaryView.tsx the end of a round
  app/ProgressPanel.tsx    strongest and weakest kinds of question, beside Free Practice while no round is on
  app/PostScore.tsx        posting a Daily's score, while the public boards are open
  app/AnswerRows.tsx       a result's list of answers, and the window each opens
  app/ScoringHelp.tsx      "How scoring works": the scoring table, or a game's own rule in words, behind a link on a result
  app/SummaryHead.tsx      the top of every result: the marks, what they are out of, and the medals won
  app/LeagueLine.tsx       a Daily's result, for someone in a league: that the score was sent, and their place
  screens/                 one file per page or mode
    Home.tsx, home.css     Games (#/): the Daily's banner and the list of games
    DifficultyDialog.tsx   the list a game's difficulty on Games opens: each one with its line, kept as it is pressed; Pinpoint's has its region under it, and the Passport opens it beside a region's Play
    Front.tsx              Home (#/home): the Daily's banner and the globe, lit as the Earth is now and turned by hand, with the day's five places once the Daily is played and, under it, the one in front named as its row on the result is, whose answer opens there (app/AnswerRows.tsx); what the logo opens
    frontPlaces.ts         where a played Daily's five places are, what each was asked and marked, and the view of the globe that shows the most of them (Front.tsx)
    DailyBanner.tsx        Today's Daily as a page's headline, shared by Games and Home
    UpdateNotice.tsx       the "A new version is ready" bar on Home and Games (src/app/appUpdate.ts)
    HeroGlobe.tsx          Home's globe (Front.tsx): static SVG first, then HeroGlobe3D.tsx (its scene: heroGlobeScene.ts) where the device can run it; reads the hand and says which place is in front (rules: engine/globeTurn.ts)
    globeHand.ts           the hand on Home's globe: a press read as a tap, a drag or a push (HeroGlobe.tsx)
    WarmUp.tsx             the warm-up on Home's globe, before today's Daily is begun: its words and Guess, under the globe (rules: engine/warmUp.ts)
    useWarmUp.ts           the warm-up as it is played: where it stands, its clock, and what it tells the globe
    TurnPrompt.tsx         "turn the globe" and an arrow, written by hand under Home's globe once it has been left untouched for two seconds, until the warm-up is begun
    GlobePaint.tsx         the places the warm-up is about, drawn over either globe in gold and claret
    Fireworks.tsx, HandArrow.tsx   a correct answer in the warm-up: fireworks out of the place, and an arrow drawn by hand (its words, and TurnPrompt.tsx's, as outlines: handWords.ts)
    Choice.tsx             Quick Pick
    Silhouette.tsx         Silhouette: the round (its six boxes and table of guesses: SilhouetteGuesses.tsx; the answer's row: SilhouetteReveal.tsx)
    Flight.tsx             Capital Flight (its reveal's 3D globe is FlightGlobe3D.tsx)
    FlightPlane.tsx        Capital Flight before the pick, while the globe is hidden: a plane flying from the question's capital
    Bigger.tsx             Size Off, first called Bigger or Smaller (its pair: components/PairStage.tsx)
    Characters.tsx         Characters (China only)
    Learn.tsx              Learn: a page per place
    StudyTables.tsx        Learn › Tables
    Passport.tsx           Passport: stamps and medals (PaintedGlobe3D.tsx, AlbersPainted.tsx)
    Results.tsx, results.css   Results: leagues, the Daily (DailyPart.tsx), level, skills, every stamp (StampsPart.tsx), history (ui/JumpBar.tsx goes to each)
    DailyCalendar.tsx      in Results' Daily part, under the streak: every Daily by month, each day's score (a perfect one's time) and whether it counted for the streak; a past day is played from it
    Settings.tsx, settings.css   Settings, behind the gear, in a phone's order: name, sound, metric or imperial, instructions, backup, help and about, reset, delete
    About.tsx, about.css   About EarthQuiz in the app, opened from Settings: the words of the site's own page (pages/About.tsx)
    MiniGlobe.tsx          small static globe for reveals
    Boards.tsx             a league's own page and its invitation; Leagues and the public boards (#/boards), while those are open (until then the address opens Results)
    Welcome.tsx, LeftBeta.tsx   the beta's join window, and the end of leaving it
    Moved.tsx              the page of a copy whose account is now played in another copy (one copy plays: beta/moved.ts)
    BetaInfo.tsx           the data policy (#/beta)
    DailyLinkDialog.tsx    the window that asks before a Daily starts: over Games when one is opened from a link, and over Results when a day is picked on its calendar
  engine/                  pure game rules, no DOM (covered by `npm test`)
    scoring.ts             the scoring table: an exact score out of 5,000, its mark out of 10 and its medal
    gameScoring.ts         how Quick Pick, Silhouette, Characters and Capital Flight are marked, in words (ScoringHelp.tsx)
    questions.ts           answer checking for each question type
    capitals.ts            the cities a capital is picked from
    dial.ts                the dial an estimate is answered on: its stops, and the rules a hand is read by
    estimateScale.ts       the scale on an estimate's answer: each medal's stretch, and where the figure said fell
    globeTurn.ts           Home's globe turned by hand: the place in front, a tap's meaning, the push and its run-on, with the settings to tune
    warmUp.ts              the warm-up on Home's globe: what it asks, what Guess answers with and what is shown, and when the globe is ready for "turn the globe", with the settings to tune
    picker.ts              which places a round asks about
    redeal.ts              what replaces a question seen and left unanswered
    daily.ts, share.ts     the Daily puzzle and its share text
    dailyResult.ts         a Daily's result: its name for each ten marks, and a perfect day's time
    leagueWeek.ts          a player's week in a league: the best six days of seven, for the server and the app
    dailyHistory.ts        the figures on Results' Daily part, from the kept Dailies, and the weeks of its calendar
    dailyDraw.ts           the Daily's draw from its set day: a fixed order, and a memory of what was asked
    dailyRecord.json       the days the Daily has already asked (made by scripts/build-daily-record.ts; never by hand)
    pinpoint.ts, choice.ts, silhouette.ts, flight.ts, bigger.ts, characters.ts   one per mode
    difficulty.ts          each game's difficulties side by side: Easy, Normal and Hard, with the line that says what each asks
    outlineLevels.ts, characterLevels.ts   Silhouette's and Characters' two levels by name, apart from their rules so that Games needn't load those
    srs.ts                 spaced repetition (FSRS) for Review
    passport.ts            stamps and medals
    levels.ts, results.ts  XP, levels and streaks; Results figures
    facts.ts, study.ts     facts about a place, for Learn and the public pages; which place "Study" opens
    sprint.ts              parked mode, kept type-checked and tested
  beta/                    the beta: joining, its text (text.ts, kept.ts), leagues
    records.ts             records of play: each round, error, help page and press, and the queue they are sent from
    answers.ts             a round's answers, held until it is recorded: counted in the totals, kept under no player
    visitRecord.ts         a tester's visits, one record each: the screens by name, settings, loading times, problems
    noticed.ts             how the rest of the app says that something loaded, or went wrong and was dealt with
    send.ts                a league member's Daily, sent to their leagues by itself, and what became of it
    league.ts              a league's tables, today's and the week's, and a player's place in words
    switch.ts              whether this build has the beta at all (VITE_BETA)
    state.ts               whether this device has joined, and which text it accepted
    membership.ts          joining, accepting a new text, the first choice of a name, and an account brought in with a file
    accountCheck.ts        asking, as the app opens, whether the server still has this account, and whether this copy still holds it
    moved.ts, movedWords.ts   one copy plays: the count of an account's moves that a copy holds, and what a copy left behind says
    outdated.ts            what is kept once the server has refused this copy as too old
    daily.ts               a Daily's answers as given, and what is sent of them
    roundRecord.ts         the round on screen, told to records.ts by every game
    visits.ts, policy.ts, invite.ts   the join window shown or put off, and the data policy opened by someone who hasn't joined, counted with no player; and an invitation accepted, remembered until its league is joined
  store/                   everything kept on the device
    progress.ts            the geofusion-v3 localStorage record (progress, settings, dailies, XP, streak…)
    round.ts               the round in progress (survives a refresh)
    sharedRun.ts           one run shared across tabs
    savedRuns.ts           the rounds the other games keep in this tab: read, written, and whether there is one
    difficulty.ts          the difficulty each game is at on each map, and Pinpoint's region, read and set (the Games page, and each game's own window)
    spotLedger.ts          Quick Pick's XP balance
  surfaces/                where a location answer is given
    LocationSurface.tsx    picks the 3D globe or the flat map (capability.ts)
    MapOptions.tsx         the one button on the map: globe or flat map, tap or crosshair, how to use the globe
    Globe3D.tsx            3D globe (lazy)
    landLoader.ts          the land of every 3D globe, built in a worker (landWorker.ts, workerWindow.ts) by landBuild.ts (winding.ts) and drawn as one mesh by landMesh.ts; and a sharper build, for the globe you answer on and for the others once zoomed in
    useShownGlobe.ts       what the 3D globes that take no answer share (PaintedGlobe3D, FlightGlobe3D): sea, land, camera
    globeCamera.ts         how the 3D globes follow a finger, and how near and far they go: Pinpoint's, Passport's and Capital Flight's (Home's has rules of its own: engine/globeTurn.ts)
    Map2D.tsx              flat map (Equal Earth / Albers, drawn by components/WorldMapPicker.tsx)
    describe.ts            screen-reader text for the pin
    types.ts               what a map is given and gives back, whichever it is
    fitScreen.ts           a map as tall as the screen has room for in a round
    stubs/                 empty modules for what three-globe names and the app never uses: h3-js.ts, three-tsl.ts, three-webgpu.ts (see vite.config.ts)
  components/              WorldMapPicker.tsx (flat map), SpotMap.tsx (Quick Pick map), PairStage.tsx (Size Off's pair), OutlinePreview.tsx (a place on its own)
  ui/                      the app frame and shared widgets
    AppShell.tsx           top bar and tab bar
    keyboard.ts            where the on-screen keyboard is, so it never covers a typed field
    press.ts               a button that still counts a touch when the finger slides a little (Quick Pick, Capital Flight, Size Off)
    tokens.css, shell.css  design tokens (light and dark) and the shared layout
    Dial.tsx               the dial an estimate is answered on (its stops and hand rules: engine/dial.ts)
    EstimateScale.tsx      the scale on an estimate's answer, drawn (rules: engine/estimateScale.ts)
    NamePicker.tsx         the window a place or a city is picked in, over the round
    OutdatedNote.tsx       "EarthQuiz needs updating", over every screen but a question, once the server has refused this copy as too old (src/beta/outdated.ts)
    StartScreen.tsx, useIntroWindow.ts   how every game starts: the window that says how to play, its ?, and its being up
    RoundBar.tsx, LeaveRound.tsx   a round's bar, and the way out of a round
    AwayNote.tsx           the line that says why a question was replaced
    JumpBar.tsx            the row of buttons that go to each part of Results
    StampRow.tsx           every stamp in a row that scrolls sideways, on Results and the Passport
    LetterRow.tsx          the letters A to Z under a list of names (NamePicker.tsx)
    ScoreChip.tsx, ScoreLegend.tsx, BestLine.tsx   an answer's mark in its medal's colour, the key to the medals, and the best to beat
    LevelProgress.tsx, NewStamps.tsx, Postmark.tsx, Confetti.tsx, Trophy.tsx   XP and level, stamps won and how one is drawn, confetti for a league just joined (Size Off's is in Bigger.tsx), and a cup
    ChainBar.tsx, ChainLinks.tsx   Size Off's chain, as it is built and as it ended
    SpotTimer.tsx          Quick Pick's countdown
    Sheet.tsx, BetaSheet.tsx, GlassDialog.tsx   a sheet with its own button, one the screen opens, and a window over the screen
    LeagueCard.tsx, LeagueTable.tsx, LeagueResult.tsx, LeagueHelp.tsx, BoardList.tsx   leagues: the card, its scores, a Daily's place in it, how they work; and a public board
    NameChoice.tsx, NameGate.tsx, ChangeName.tsx   a player name: choosing one, asking for it, and changing it in Settings
    LeaveBeta.tsx, ProgressFile.tsx   leaving the beta, and progress as a file, both in Settings
    ImportedNote.tsx       the window in a copy that has just imported an account: it is played here from now on
    Recovery.tsx           a screen that didn't load, progress that can't be saved, and what is offered then
    useLoad.ts             something loaded from the beta's API for a screen
    SoundToggle.tsx, sound.ts, Segmented.tsx (one of a few choices), Switch.tsx (on or off), Icon.tsx, MetricIcon.tsx, people.tsx, column.ts, theme.ts
    beta.css, dial.css, estimate-scale.css   the beta's windows and leagues, the dial, and the scale; logo.webp, the logo
    Wordmark.tsx           the name with the globe and pin as its Q, on Games, Home and the public pages
    SettingRow.tsx         a row of Settings: a name, a line about it and its control, or a row pressed whole, with an arrow
    FourNames.tsx          four names to pick one from (Quick Pick, Capital Flight)
    LevelChoice.tsx        a game's difficulties, each with its line, to choose one: in the window before a round, and in the list Games opens
    RegionChoice.tsx       Pinpoint's region: the row that says it, under the difficulties, and the list of regions that row opens
    TesterNote.tsx         what a tester sends in their own words: the Feedback row and its box (Settings) and the form for a mistake in a question (an answer's window)
    measure.ts             the player's choice of metric or imperial
  lib/
    registry.ts            loads and normalises the place registries from public/data (their shapes: registryArcs.ts)
    geo.ts                 point-in-polygon, distances, bounds, fitted outlines
    projection.ts          Equal Earth, Albers, Lambert and orthographic projections
    globeLens.ts           where a place is in the picture of Home's globe, flat or 3D, for what is drawn over it
    days.ts                UTC days (YYYY-MM-DD) for the app and the server
    sun.ts                 where the sun is overhead at a moment, the night side of a drawn globe, Home's opening view
    measure.ts             km and km² as a player on miles reads and types them; everything is kept and scored in km
    random.ts, strings.ts, smallPlaces.ts, spotFrame.ts
  api/                     client.ts (the app's calls), and what is shared with the server: contract.ts (the API's types and
                           limits), names.ts, codes.ts
  data/                    decoders for public/data (facts.ts, globe.ts, outlines.ts, and graph.ts, which only the tests use), answer aliases
                           (world-aliases.ts), China 简称 (china-abbreviations.ts), and small sample registries
                           (sample-world-registry.ts, sample-china-registry.ts)
  pages/                   the public pages, such as /about and /europe: plain HTML, no scripts of their own, for people
                           and search engines. The build draws them (scripts/pages.ts); the app doesn't load them
    render.tsx             the list of pages, and what they share: head, top bar, footer, site map
    MapQuizzes.tsx         /world, each region's page (/europe…) and /china; OtherQuizzes.tsx has the rest
    Places.tsx             a page for each place (/world/france, /china/guangdong); Tables.tsx has the lists of them all
                           (/world/capitals, /world/population…); notes.ts has what is written by hand about a few
    data.ts, maps.tsx      the places, from public/data, and their maps and outlines; PlaceTable.tsx lists them
    About.tsx, HowToPlay.tsx, pages.css   (About's words are shown in the app too: screens/About.tsx)
    Improve.tsx            How to improve: how to use Learn and Review, on About (site and app) and at the foot of How to play
  assets/tiles/            the games' pictures on the Games page, *-192.webp (quick-pick.svg is the drawing its picture was made from)
functions/api/[[path]].ts  Cloudflare Pages Function: hands every /api/* request to server/routes.ts
server/                    the beta API (Cloudflare D1)
  routes.ts                the routing; the routes are in api/, one file per topic:
  api/                     context.ts (keys, players, helpers), membership.ts, events.ts, daily.ts, boards.ts,
                           leagues.ts, reports.ts, totals.ts (answers counted for each place, with no player),
                           feedback.ts (what a tester writes: feedback, and a mistake reported in a question)
  boards.ts                the ranked board queries; answerKeys.ts re-scores the Daily; names.ts, rateLimit.ts,
                           time.ts, validate.ts, http.ts, types.ts; deletePlayer.ts, shared with the reports site
  generated/               answer-keys.js, made by each deploy (scripts/build-answer-keys.ts) and never committed; answer-keys.d.ts is its type
reports/                   the private reports site, a Cloudflare Worker of its own: reports/README.md
migrations/                the D1 tables
public/                    robots.txt and llms.txt (for crawlers), 404.html, icons, _headers
public/whats-new.json       the update notice's line: change it in a release players would notice
public/data/               generated JSON: *-registry(.min).json, *-facts.json, *-globe.json, *-graph.json, and
                           outlines/ (an accurate outline per World place; outlines.json has them all in one)
scripts/                   data build scripts (npm run build:data*), run-tests.ts and tests/ (the unit tests), and pages.ts
                           (makes the public pages and sitemap.xml in every build)
e2e/                       Playwright tests, a file for each part of the app; shots.spec.ts takes pictures of the screens
                           on request, and smoke.spec.ts checks a deployed site
docs/                      how a change goes live, versions, how offline works, and the plans and reports of the redesign
.github/workflows/         ci.yml and browser-tests.yml check a pull request; deploy-staging.yml, deploy.yml and
                           deploy-reports.yml deploy; beta-retention.yml deletes old records each day; screenshots.yml
                           takes a pull request's pictures when asked
```

## A round, in brief

```mermaid
sequenceDiagram
  actor Player
  participant Root as Root.tsx + router
  participant Screen as Mode screen (App.tsx, Choice.tsx…)
  participant Registry as lib/registry.ts
  participant Engine as engine/*
  participant Store as store/progress.ts (localStorage)

  Player->>Root: open a route (#/classic/world/play)
  Root->>Screen: render the screen for the route
  Screen->>Registry: load the scope's registry (public/data/*.min.json)
  Screen->>Engine: build the round (picker.ts or the mode's engine)
  loop each question
    Player->>Screen: answer
    Screen->>Engine: check and score (questions.ts, scoring.ts)
    Screen-->>Player: reveal and score
  end
  Screen->>Store: save progress, XP, streak, SRS cards, passport, history
  Screen-->>Player: summary
```

## Codes in comments

Comments cite the finding or the decision behind a line. Where each kind is written down:

`D1` is also the name of Cloudflare's database.

| Code | What it is |
|---|---|
| `SEC-`, `COR-`, `MNT-`, `PERF-`, `TST-`, `OPS-` and a number | A finding of the audit of December 2026: [AUDIT.md](AUDIT.md) |
| `A-`, `C-`, `M-`, `P-`, `S-` and two digits | A finding of an earlier audit, of 13 December 2026, fixed that day; it has no document of its own |
| `R9-2`, `F7`, `N3` | A finding of the redesign's review rounds. The [gate reports](docs/redesign/) sum the rounds up; the full lists weren't kept, so the comment itself says what matters |
| `MNT-1 D1` to `D7`, `U1` to `U7` | What the round screen keeps to: the Daily's rules (`D`), and what looked unintended (`U`), some of it since fixed. Listed under MNT-1 in [AUDIT.md](AUDIT.md) |
| `B1` to `B6`, `D4a` to `D4c`, and `D1` in `round-reducer.test.ts` | An item of an improvement plan of December 2026 that was never committed; again, the comment says what it is for |
| "decision D2" and such | A decision taken at the start of the redesign: [PHASE0-PLAN.md](docs/redesign/PHASE0-PLAN.md) |
| `A4`, `C5`, `E3`, "plan", "brief", "the Daily plan", "board S4" | Working papers that aren't here. That same improvement plan, the redesign's brief and the Daily's audit with its drawings were never committed; the leaderboards plan, the server's "plan", is only on the branch `docs/leaderboard-plan` |
| `WM` and a date | A decision of WM's, on that day |
