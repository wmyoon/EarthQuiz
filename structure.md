# Geofusion source map

```
index.html                 entry page: title, description and structured data, and the words search engines and AI
                           crawlers read (the app replaces them as it starts)
src/
  main.tsx                 mounts <Root>; loads fonts and the global CSS (tokens, styles, home)
  Root.tsx                 one screen per route; lazy-loads every screen except Home and the core round
  App.tsx                  the round screen for Classic, Daily, Pinpoint and Review (intro, questions, summary)
  types.ts                 shared types: GeoScope, QuizDimension, registry records, QuestionResult
  styles.css               global styles (rounds, cards, maps, Learn, Passport, Characters…)
  app/router.ts            hash routes (#/classic/world, #/learn/china/CN-GD…): parseHash / routeHash
  app/pageTitle.ts         the name of each screen, for the top bar and the browser tab
  app/frontDoor.ts         where the site opens: the bare address is Home until a first Daily is finished here
  app/useOutlines.ts       the accurate outlines on a screen: loaded once, with the map's shape if one can't be had
  app/ScoringHelp.tsx      "How scoring works": the scoring table, or a game's own rule in words, behind a link on a result
  app/SummaryHead.tsx      the top of every result: the marks, what they are out of, and the medals won
  app/LeagueLine.tsx       a Daily's result, for someone in a league: that the score was sent, and their place
  screens/                 one file per page or mode
    Home.tsx, home.css     Games (#/): the Daily's banner and the list of games
    Front.tsx              Home (#/home): the Daily's banner and the globe, lit as the Earth is now and turned by hand, with the day's five places once the Daily is played and, under it, the one in front named as its row on the result is, whose answer opens there (app/AnswerRows.tsx); what the logo opens
    frontPlaces.ts         where a played Daily's five places are, what each was asked and marked, and the view of the globe that shows the most of them (Front.tsx)
    DailyBanner.tsx        Today's Daily as a page's headline, shared by Games and Home
    UpdateNotice.tsx       Play's "A new version is ready" bar (src/app/appUpdate.ts)
    HeroGlobe.tsx          Home's globe (Front.tsx): static SVG first, then HeroGlobe3D.tsx where the device can run it; reads the hand and says which place is in front (rules: engine/globeTurn.ts)
    globeHand.ts           the hand on Home's globe: a press read as a tap, a drag or a push (HeroGlobe.tsx)
    WarmUp.tsx             the warm-up on Home's globe, before today's Daily is begun: its words and Guess, under the globe (rules: engine/warmUp.ts)
    useWarmUp.ts           the warm-up as it is played: where it stands, its clock, and what it tells the globe
    GlobePaint.tsx         the places the warm-up is about, drawn over either globe in gold and claret
    Fireworks.tsx, HandArrow.tsx   a correct answer in the warm-up: fireworks out of the place, and an arrow drawn by hand (its words, as outlines: handWords.ts)
    Choice.tsx             Quick Pick
    Silhouette.tsx         Silhouette
    Flight.tsx             Capital Flight (its reveal's 3D globe is FlightGlobe3D.tsx)
    Bigger.tsx             Size Off, first called Bigger or Smaller (its pair: components/PairStage.tsx)
    Characters.tsx         Characters (China only)
    Learn.tsx              Learn: a page per place
    StudyTables.tsx        Learn › Tables
    Passport.tsx           Passport: stamps and medals (PaintedGlobe3D.tsx, AlbersPainted.tsx)
    Results.tsx, results.css   Results: leagues, the Daily (DailyPart.tsx), level, streak, skills, history (ui/JumpBar.tsx goes to each)
    DailyHistory.tsx, daily-history.css   Daily History, opened from Results: the Daily's figures, and a calendar of past Dailies to play
    Settings.tsx, settings.css   Settings, behind the gear, in a phone's order: name, sound, metric or imperial, instructions, backup, help and about, reset, delete
    About.tsx, about.css   About EarthQuiz in the app, opened from Settings: the words of the site's own page (pages/About.tsx)
    MiniGlobe.tsx          small static globe for reveals
  engine/                  pure game rules, no DOM (covered by `npm test`)
    scoring.ts             the scoring table: an exact score out of 5,000, its mark out of 10 and its medal
    gameScoring.ts         how Quick Pick, Silhouette, Characters and Capital Flight are marked, in words (ScoringHelp.tsx)
    questions.ts           answer checking for each question type
    capitals.ts            the cities a capital is picked from
    dial.ts                the dial an estimate is answered on: its stops, and the rules a hand is read by
    estimateScale.ts       the scale on an estimate's answer: each medal's stretch, and where the figure said fell
    globeTurn.ts           Home's globe turned by hand: the place in front, a tap's meaning, the push and its run-on, with the settings to tune
    warmUp.ts              the warm-up on Home's globe: what it asks, what Guess answers with and what is shown, with the settings to tune
    picker.ts              which places a round asks about
    daily.ts, share.ts     the Daily puzzle and its share text
    dailyResult.ts         a Daily's result: its name for each ten marks, and a perfect day's time
    leagueWeek.ts          a player's week in a league: the best six days of seven, for the server and the app
    dailyHistory.ts        the figures on Results' Daily part and on Daily History, from the kept Dailies
    dailyDraw.ts           the Daily's draw from its set day: a fixed order, and a memory of what was asked
    dailyRecord.json       the days the Daily has already asked (made by scripts/build-daily-record.ts; never by hand)
    pinpoint.ts, choice.ts, silhouette.ts, flight.ts, bigger.ts, characters.ts   one per mode
    srs.ts                 spaced repetition (FSRS) for Review
    passport.ts            stamps and medals
    levels.ts, results.ts  XP, levels and streaks; Results figures
    facts.ts, study.ts     reveal facts; which place "Study" opens
    sprint.ts              parked mode, kept type-checked and tested
  beta/                    the beta: joining, its text (text.ts, kept.ts), leagues
    records.ts             records of play: each round, error, help page and press, and the queue they are sent from
    answers.ts             a round's answers, held until it is recorded: counted in the totals, kept under no player
    visitRecord.ts         a tester's visits, one record each: the screens by name, settings, loading times, problems
    noticed.ts             how the rest of the app says that something loaded, or went wrong and was dealt with
    send.ts                a league member's Daily, sent to their leagues by itself, and what became of it
    league.ts              a league's tables, today's and the week's, and a player's place in words
  store/                   everything kept on the device
    progress.ts            the geofusion-v3 localStorage record (progress, settings, dailies, XP, streak…)
    round.ts               the round in progress (survives a refresh)
    sharedRun.ts           one run shared across tabs
    spotLedger.ts          Quick Pick's XP balance
  surfaces/                where a location answer is given
    LocationSurface.tsx    picks the 3D globe or the flat map (capability.ts)
    MapOptions.tsx         the one button on the map: globe or flat map, tap or crosshair, how to use the globe
    Globe3D.tsx            3D globe (lazy; land built by landWorker.ts, landBuild.ts, landMesh.ts)
    globeCamera.ts         how the 3D globes follow a finger, and how near and far they go (Globe3D, Passport)
    Map2D.tsx              flat map (Equal Earth / Albers, drawn by components/WorldMapPicker.tsx)
    describe.ts            screen-reader text for the pin
    stubs/                 empty modules for three.js entry points the app never uses (see vite.config.ts)
  components/              WorldMapPicker.tsx (flat map), SpotMap.tsx (Quick Pick map), PairStage.tsx (Size Off's pair), OutlinePreview.tsx (a place on its own)
  ui/                      the app frame and shared widgets
    AppShell.tsx           top bar and tab bar
    keyboard.ts            where the on-screen keyboard is, so it never covers a typed field
    press.ts               a button that still counts a touch when the finger slides a little (Quick Pick)
    tokens.css, shell.css  design tokens (light and dark) and the shared layout
    Dial.tsx               the dial an estimate is answered on (its stops and hand rules: engine/dial.ts)
    EstimateScale.tsx      the scale on an estimate's answer, drawn (rules: engine/estimateScale.ts)
    NamePicker.tsx         the window a place or a city is picked in, over the round
    OutdatedNote.tsx       "EarthQuiz needs updating", over every screen but a question, once the server has refused this copy as too old (src/beta/outdated.ts)
    RoundBar.tsx, Sheet.tsx, LevelProgress.tsx, NewStamps.tsx, SpotTimer.tsx,
    SoundToggle.tsx, sound.ts, Segmented.tsx (one of a few choices), Switch.tsx (on or off), MetricIcon.tsx, people.tsx, column.ts, theme.ts
    SettingRow.tsx         a row of Settings: a name, a line about it and its control, or a row pressed whole, with an arrow
    FourNames.tsx          four names to pick one from (Quick Pick, Capital Flight)
    LevelChoice.tsx        what a round asks, chosen in the window before it (Pinpoint, Quick Pick, Characters)
    TesterNote.tsx         what a tester sends in their own words: the Feedback row and its box (Settings) and the form for a mistake in a question (an answer's window)
    measure.ts             the player's choice of metric or imperial
  lib/
    registry.ts            loads and normalises the place registries from public/data
    geo.ts                 point-in-polygon, distances, bounds, fitted outlines
    projection.ts          Equal Earth, Albers, Lambert and orthographic projections
    globeLens.ts           where a place is in the picture of Home's globe, flat or 3D, for what is drawn over it
    days.ts                UTC days (YYYY-MM-DD) for the app and the server
    sun.ts                 where the sun is overhead at a moment, the night side of a drawn globe, Home's opening view
    measure.ts             km and km² as a player on miles reads and types them; everything is kept and scored in km
    random.ts, strings.ts, smallPlaces.ts, spotFrame.ts
  api/                     shared with the server: contract.ts (the API's types and limits), names.ts, codes.ts
  data/                    decoders for public/data (facts.ts, globe.ts, graph.ts, outlines.ts), answer aliases,
                           China 简称, and small sample registries for tests and dev
  pages/                   the public pages, such as /about and /europe: plain HTML, no scripts of their own, for people
                           and search engines. The build draws them (scripts/pages.ts); the app doesn't load them
    render.tsx             the list of pages, and what they share: head, top bar, footer, site map
    MapQuizzes.tsx         /world, each region's page (/europe…) and /china; OtherQuizzes.tsx has the rest
    Places.tsx             a page for each place (/world/france, /china/guangdong); Tables.tsx has the lists of them all
                           (/world/capitals, /world/population…); notes.ts has what is written by hand about a few
    data.ts, maps.tsx      the places, from public/data, and their maps and outlines; PlaceTable.tsx lists them
    About.tsx, HowToPlay.tsx, pages.css   (About's words are shown in the app too: screens/About.tsx)
    Improve.tsx            How to improve: how to use Learn and Review, on About (site and app) and at the foot of How to play
  assets/tiles/            mode tile pictures (quick-pick.svg is the drawing its picture was made from)
functions/api/[[path]].ts  Cloudflare Pages Function: hands every /api/* request to server/routes.ts
server/                    the beta API (Cloudflare D1)
  routes.ts                the routing; the routes are in api/, one file per topic:
  api/                     context.ts (keys, players, helpers), membership.ts, events.ts, daily.ts, boards.ts,
                           leagues.ts, reports.ts, totals.ts (answers counted for each place, with no player),
                           feedback.ts (what a tester writes: feedback, and a mistake reported in a question)
  boards.ts                the ranked board queries; answerKeys.ts re-scores the Daily; names.ts, rateLimit.ts,
                           time.ts, validate.ts, http.ts; deletePlayer.ts, shared with the reports site
migrations/                the D1 tables
public/                    robots.txt and llms.txt (for crawlers), 404.html, icons, _headers
public/whats-new.json       the update notice's line: change it in a release players would notice
public/data/               generated JSON: *-registry(.min).json, *-facts.json, *-globe.json, *-graph.json, and
                           outlines/ (an accurate outline per World place; outlines.json has them all in one)
scripts/                   data build scripts (npm run build:data*), run-tests.ts (the unit tests), and pages.ts (makes
                           the public pages and sitemap.xml in every build)
e2e/                       Playwright tests (app.spec.ts); shots.spec.ts takes PR screenshots on request
docs/                      redesign plans, gate reports and PR screenshots
.github/workflows/deploy.yml   tests, builds and deploys to Cloudflare Pages on push to master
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
