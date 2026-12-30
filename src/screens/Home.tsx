// Games (#/ and #/china; called Play until 22 Dec 2026). One phone screen, no scrolling to reach anything (WM #1, #3):
//   today's Daily, as the page's headline · the list of games, each with one line that asks a real question from the
//   game (WM, 22 Dec 2026).
// A game with difficulties says the one it is at, at the end of its name's line, on a small button that opens the list
// of them (WM, 28 Dec 2026: DifficultyDialog.tsx); a press anywhere else on the row plays.
// The games are on a card, narrower than the page, so that the Daily stands out; and the white space under the Daily
// is the white space over Home's globe, held to the banner's own height (WM, 25 Dec 2026: layout B with a ceiling).
// The Daily is where Home, the screen with the globe, has it, so it stays still when the Games tab goes from one to the
// other (WM, 24 Dec 2026). The level and the streak were over it here until then; both are on Results.
// No globe and no regions here any more: a game that can be narrowed to a region asks on its own start screen.
// Loads nothing but the page: a game's maps load when it opens.
import { CSSProperties, ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { utcDay } from '../engine/daily';
import { DIFFICULTY_GAMES, type DifficultyGame, difficultiesOf, difficultyName } from '../engine/difficulty';
import { ALL_REGIONS, isTier, pinpointAim, REGION_IDS, REGION_OFF, regionHasTier, regionName, TIERS } from '../engine/pinpoint';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { flightBestKey, flightBestKeyBefore, FLIGHT_LEVELS } from '../engine/flight';
import { difficultyOf, pinpointRegion, pinpointTier, setDifficulty, setPinpointRegion } from '../store/difficulty';
import { focusAfterRegions, RegionDialog, RegionRow } from '../ui/RegionChoice';
import { loadBest, loadCards, loadDaily, loadDailyProgress, pendingYesterdayDaily } from '../store/progress';
import { hasSavedRun, savedChoiceRegion, savedRunLevel } from '../store/savedRuns';
import { readSavedRound } from '../store/round';
import { GeoScope } from '../types';
import { DailyBanner, useFresh } from './DailyBanner';
import { DailyLinkDialog } from './DailyLinkDialog';
import { DifficultyDialog } from './DifficultyDialog';
import { UpdateNotice } from './UpdateNotice';
import tileBigger from '../assets/tiles/bigger-192.webp';
import tileCharacters from '../assets/tiles/characters-192.webp';
import tileClassic from '../assets/tiles/classic-192.webp';
import tileClassicChina from '../assets/tiles/classic-china-192.webp';
import tileFlight from '../assets/tiles/flight-192.webp';
import tileQuickPick from '../assets/tiles/quick-pick-192.webp';
import tilePinpoint from '../assets/tiles/pinpoint-192.webp';
import tileReview from '../assets/tiles/review-192.webp';
import tileSilhouette from '../assets/tiles/silhouette-192.webp';

/**
 * What each game says under its name (WM, 22 Dec 2026): one line, a real question from the game asked as a challenge.
 * Every pair or place named is one the game does ask: Quick Pick offers Chad with Mali and Hubei with Hunan among its
 * four; Italy is a quarter larger than Romania, Guangdong a seventh than Shandong; Characters asks by Chinese name.
 * Free Practice's line says what it is for; "With hints." is WM's of 23 Dec 2026, when the Daily lost its clock and its hints.
 * The same line is read to screen readers. Quick Pick's in the World loses its ten seconds at Easy, which has no clock
 * (WM, 28 Dec 2026: UNTIMED_LINE).
 */
const LINES: Record<GeoScope, Record<string, string>> = {
  world: {
    classic: 'Unlimited practice for the Daily. With hints.',
    pinpoint: 'Can you find Paraguay on the globe?',
    choice: 'Can you tell Chad from Mali in ten seconds?',
    bigger: 'Which is bigger: Italy or Romania?',
    flight: 'Which is further from Manila: Kabul or Dhaka?',
    silhouette: 'Would you know Laos by its outline alone?',
  },
  china: {
    classic: 'Unlimited practice for the Daily. With hints.',
    pinpoint: 'Can you find Guizhou on the map?',
    choice: 'Can you tell Hubei from Hunan in ten seconds?',
    bigger: 'Which is bigger: Guangdong or Shandong?',
    flight: 'Which is further from Jinan: Xining or Wuhan?',
    characters: 'Can you find 吉林省 on the map?',
    silhouette: 'Would you know Anhui by its outline alone?',
  },
};

/** Quick Pick's line in the World while it is at Easy. */
const UNTIMED_LINE = 'Can you tell Chad from Mali?';
/** The title of the list Pinpoint's row opens: its difficulties, and its region under them (WM, 30 Dec 2026). */
const DIFFICULTY_AND_REGION = 'Difficulty and region';
const hasDifficulty = (id: string): id is DifficultyGame => (DIFFICULTY_GAMES as readonly string[]).includes(id);

/** A line of more than one sentence breaks between them, never inside one: each stays whole on a narrow phone. */
const sentences = (line: string): ReactNode => {
  const parts = line.split(/(?<=\.) /);
  if (parts.length < 2) return line;
  // The space is outside the sentences' own boxes: it is the one place the line may break.
  return parts.flatMap((part, i) => [
    i ? ' ' : null,
    <span key={i} className="mode-tile-sentence">
      {part}
    </span>,
  ]);
};

type HomeProps = {
  scope: GeoScope;
  onNavigate: (route: Route) => void;
  focusOnMount?: boolean;
  retired?: string;
  /** Opened from a link to this Daily (a day): a small dialog over the page offers it (WM, 10 Dec 2026). */
  dailyLink?: string;
};

export const Home = ({ scope, onNavigate, focusOnMount = false, retired, dailyLink }: HomeProps) => {
  const [tick, again] = useFresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => readSavedRound(), [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const today = useMemo(() => utcDay(), [tick]);
  const inScope = saved && saved.scope === scope && saved.index < saved.questions.length ? saved : null;
  const resumable = inScope && (inScope.mode ?? 'classic') === 'classic' ? inScope : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const due = useMemo(() => duePlaceCount(loadCards(), scope), [scope, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yesterdayPending = useMemo(() => pendingYesterdayDaily(scope, today) ?? pendingYesterdayDaily(null, today), [scope, today, tick]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // What Home's globe shares its room with (Front.tsx), which decides how far under the Daily it stands there, and so
  // how far under it the games start here (home.css, .games-space): the line that names the day's places once today's
  // Daily is played, the warm-up on the World's Home until it is begun, and nothing otherwise.
  const underGlobe = useMemo(
    () => (loadDaily(scope, today) ? 'places' : scope === 'world' && !loadDailyProgress(scope, today) ? 'warm-up' : 'nothing'),
    [scope, today, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  const closeDailyLink = (): void => window.location.replace(scope === 'world' ? '#/' : `#/${scope}`);
  const ids = useId();
  // The game whose difficulties are listed over the page.
  const [choosing, setChoosing] = useState<DifficultyGame | null>(null);
  // Pinpoint's region on this map, kept as its difficulty is (WM, 30 Dec 2026), and whether the list of regions is open
  // over the list of difficulties.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const keptRegion = useMemo(() => pinpointRegion(scope), [scope, tick]);
  const [regioning, setRegioning] = useState<false | 'pointer' | 'keys'>(false);
  const regionRow = useRef<HTMLButtonElement | null>(null);

  // The games, as a list (WM, 22 Dec 2026; a row of picture tiles that scrolled sideways from 21 Dec). Each has its
  // name and one line. Order (WM, 21 Dec 2026; Size Off before Quick Pick since 26 Dec 2026): Review when due, Free Practice,
  // Pinpoint, Size Off, Quick Pick, Capital Flight, Characters (China), and Silhouette last. Every game opens at its start screen, unless its "Skip this screen next
  // time" is ticked (WM, 13 Dec 2026); a screen with a round under way shows itself anyway, to offer it.
  type Tile = { id: string; title: string; detail: string; image: string; badge?: string; isNew?: boolean; go: () => void };
  // A round left under way shows on its row (WM, 13 Dec 2026); the tap opens the start screen, which offers it.
  const underWay = useMemo(
    () =>
      new Set<string>([
        ...(resumable ? ['classic'] : []),
        // (A Pinpoint round left at a difficulty the map no longer has isn't offered by its screen, so not here either.)
        ...(inScope && inScope.mode === 'pinpoint' && TIERS[scope].some((tier) => inScope.setup?.startsWith(`${tier}:`)) ? ['pinpoint'] : []),
        ...(inScope && inScope.mode === 'review' ? ['review'] : []),
        ...(['choice', 'bigger', 'silhouette', 'flight', 'characters'] as const).filter((game) => hasSavedRun(game, scope)),
      ]),
    [resumable, inScope, scope, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Capital Flight is marked New until a game of it is finished here, as the Daily is until it's played (WM, 21 Dec 2026).
  // A finished game leaves a best: in points from before the marks, in marks since, at whichever level it was played
  // (26 Dec 2026), and under a new name since the globe was hidden (28 Dec 2026). Any of them says it has been played,
  // so the mark doesn't come back for those who played it before.
  const flightNew = useMemo(
    () =>
      loadBest(`flight:${scope}`) === null &&
      FLIGHT_LEVELS[scope].every((level) => loadBest(flightBestKey(scope, level)) === null && loadBest(flightBestKeyBefore(scope, level)) === null),
    [scope, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Each game's difficulty, by its code: the one it is set to, or the one its round under way was begun at, which the
  // row then says in plain words and doesn't offer to change. None for a game that has none here, or whose round has
  // none (Quick Pick's of one region).
  const difficulty = useMemo(() => {
    const at: Partial<Record<DifficultyGame, { code: string; name: string }>> = {};
    for (const game of DIFFICULTY_GAMES) {
      if (!difficultiesOf(game, scope).length) continue;
      const begun = game === 'pinpoint' ? inScope?.setup?.split(':')[0] : savedRunLevel(game, scope);
      const code = underWay.has(game) ? begun : difficultyOf(game, scope);
      const name = code ? difficultyName(game, scope, code) : undefined;
      if (code && name) at[game] = { code, name };
    }
    return at;
  }, [inScope, scope, underWay, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Pinpoint's line names the one region its row plays: the one kept, or that of a round left under way. It is the
  // title of the game's window there, as a sentence: "Find countries in Europe."
  const pinRegion = (underWay.has('pinpoint') ? inScope?.setup?.split(':')[1] : keptRegion) ?? ALL_REGIONS;
  const line: Record<string, string> = {
    ...(scope === 'world' && difficulty.choice?.code === 'untimed' ? { ...LINES.world, choice: UNTIMED_LINE } : LINES[scope]),
    ...(pinRegion !== ALL_REGIONS && REGION_IDS[scope].includes(pinRegion) ? { pinpoint: `${pinpointAim(scope, pinRegion)}.` } : {}),
  };
  const games: Tile[] = [
    // Review, there only when places are due, comes first.
    ...(due
      ? [
          {
            id: 'review',
            title: 'Review',
            detail: `${Math.min(due, REVIEW_SIZE)} ${due === 1 ? 'place' : 'places'} due`,
            image: tileReview,
            badge: String(Math.min(due, REVIEW_SIZE)),
            go: () => onNavigate({ name: 'review', scope }),
          },
        ]
      : []),
    // Free Practice (WM, 26 Dec 2026; Free Play before that, Classic until 21 Dec 2026): as many rounds as you like in the Daily's format. Its id, route and saved
    // rounds keep the name classic. As many cards as questions in its picture: China's has a sixth, 中 (WM, 16 Dec 2026).
    { id: 'classic', title: 'Free Practice', detail: line.classic, image: scope === 'china' ? tileClassicChina : tileClassic, go: () => onNavigate({ name: 'classic', scope }) },
    // Pinpoint opens at the difficulty and the region kept, Quick Pick (after Size Off) on the whole scope; or either
    // on the setup of a round left under way (it may be one region's, from the Passport or a public page's link), so
    // that Resume finds it.
    {
      id: 'pinpoint',
      title: 'Pinpoint',
      detail: line.pinpoint,
      image: tilePinpoint,
      go: () => {
        const [tier, region] = (inScope?.mode === 'pinpoint' ? inScope.setup : undefined)?.split(':') ?? [];
        onNavigate({
          name: 'pinpoint',
          scope,
          tier: isTier(tier) && underWay.has('pinpoint') ? tier : pinpointTier(scope),
          region: (underWay.has('pinpoint') && region) || keptRegion,
        });
      },
    },
    { id: 'bigger', title: 'Size Off', detail: line.bigger, image: tileBigger, go: () => onNavigate({ name: 'bigger', scope }) },
    { id: 'choice', title: 'Quick Pick', detail: line.choice, image: tileQuickPick, go: () => onNavigate({ name: 'choice', scope, region: savedChoiceRegion(scope) ?? ALL_REGIONS }) },
    { id: 'flight', title: 'Capital Flight', detail: line.flight, image: tileFlight, isNew: flightNew, go: () => onNavigate({ name: 'flight', scope }) },
    ...(scope === 'china'
      ? [{ id: 'characters', title: 'Characters', detail: line.characters, image: tileCharacters, go: () => onNavigate({ name: 'characters', scope: 'china' as const }) }]
      : []),
    { id: 'silhouette', title: 'Silhouette', detail: line.silhouette, image: tileSilhouette, go: () => onNavigate({ name: 'silhouette', scope }) },
  ];
  // A round under way says Resume in place of New: it can only be the first one.
  const tiles = games.map((tile) => ({ ...tile, paused: underWay.has(tile.id), isNew: Boolean(tile.isNew) && !underWay.has(tile.id) }));

  return (
    <main className="app-shell home play screen-fit" data-under-globe={underGlobe}>
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Games: {scope === 'world' ? 'World' : 'China'}
      </h1>
      {retired ? (
        <p className="notice" role="status">
          {retired} isn't available any more. Pick another game below.
        </p>
      ) : null}

      <DailyBanner scope={scope} tick={tick} again={again} onNavigate={onNavigate} />

      {yesterdayPending?.day ? (
        <section className="play-card daily-strip yesterday-card" aria-labelledby="yesterday-heading">
          <div>
            <h2 id="yesterday-heading">Finish yesterday’s {yesterdayPending.scope === scope ? '' : yesterdayPending.scope === 'world' ? 'World ' : 'China '}Daily</h2>
            <p className="meta">Started before midnight UTC: it still counts for your streak.</p>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => onNavigate({ name: 'daily', scope: yesterdayPending.scope, day: yesterdayPending.day!, start: 'resume' })}
          >
            Finish yesterday’s Daily
          </button>
        </section>
      ) : null}

      <div className="games-stage">
        <UpdateNotice />
        {/* The white space under the Daily: it gives way before a game's row gets too short to press (home.css). */}
        <span className="games-space" aria-hidden="true" />
        {/* Over the card, not on it, and in line with the pictures (WM, 25 Dec 2026: "Keep the title"). */}
        <h2 className="games-head">The games</h2>
      <nav className="mode-tiles" aria-label="Games" style={{ '--rows': tiles.length } as CSSProperties}>
        {tiles.map((tile) => (
          // The row is not itself the button: it holds two. The game's name is the one that plays, stretched over the
          // whole row (home.css); the difficulty, where the game has any, is the other, over the row's end.
          <div key={tile.id} className={`mode-tile mode-${tile.id}`}>
            {/* The slot is as tall as the row; the picture in it is as large as the row allows, so a short row has a smaller one. */}
            <span className="mode-tile-slot">
              <span className="mode-tile-art">
                <img src={tile.image} alt="" width={48} height={48} />
                {tile.paused ? (
                  <span className="mode-tile-badge mode-tile-paused" aria-hidden="true">
                    Resume
                  </span>
                ) : tile.isNew ? (
                  <span className="mode-tile-badge mode-tile-new" aria-hidden="true">
                    New
                  </span>
                ) : tile.badge ? (
                  <span className="mode-tile-badge" aria-hidden="true">
                    {tile.badge}
                  </span>
                ) : null}
              </span>
            </span>
            <span className="mode-tile-text">
              <span className="mode-tile-head">
                {/* Named by its title and its line, as the row was when the whole of it was the button. */}
                <button type="button" className="mode-tile-play" aria-labelledby={`${ids}-${tile.id}-name ${ids}-${tile.id}`} onClick={tile.go}>
                  <span className="mode-tile-title" id={`${ids}-${tile.id}-name`}>
                    {tile.title}
                  </span>
                </button>
                {hasDifficulty(tile.id) && difficulty[tile.id] ? (
                  tile.paused ? (
                    // A round under way is at the difficulty it was begun at: said, and not to be pressed.
                    <span className="mode-tile-at">
                      <span className="sr-only">Difficulty: </span>
                      {difficulty[tile.id]!.name}
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="mode-tile-difficulty"
                      // Named from what it shows, so that voice control's "tap Easy" finds it, and "tap Pinpoint"
                      // finds only the button that plays.
                      aria-label={`${difficulty[tile.id]!.name}, ${tile.title} difficulty`}
                      aria-haspopup="dialog"
                      onClick={() => setChoosing(tile.id as DifficultyGame)}
                    >
                      {difficulty[tile.id]!.name}
                      <span className="mode-tile-difficulty-mark" aria-hidden="true">
                        ▾
                      </span>
                    </button>
                  )
                ) : null}
              </span>{' '}
              <span className="mode-tile-line" id={`${ids}-${tile.id}`}>
                {tile.paused || tile.isNew ? (
                  <span className="sr-only">
                    {tile.paused ? 'In progress. ' : 'New. '}
                    {tile.id === 'classic' && resumable ? `Question ${Math.min(resumable.index + 1, resumable.questions.length)} of ${resumable.questions.length}. ` : ''}
                  </span>
                ) : null}
                {sentences(tile.detail)}
              </span>
            </span>
          </div>
        ))}
      </nav>
      </div>

      {choosing ? (
        <DifficultyDialog
          game={choosing}
          name={tiles.find((tile) => tile.id === choosing)?.title ?? ''}
          scope={scope}
          value={difficultyOf(choosing, scope)}
          onChange={(code) => {
            setDifficulty(choosing, scope, code);
            again();
          }}
          onClose={() => {
            setChoosing(null);
            setRegioning(false);
          }}
          // Pinpoint's: the difficulties the region kept has, with its own counts, and the region on a row under them.
          {...(choosing === 'pinpoint'
            ? {
                options: difficultiesOf('pinpoint', scope, keptRegion),
                title: DIFFICULTY_AND_REGION,
                under: <RegionRow value={regionName(keptRegion, scope)} buttonRef={regionRow} onOpen={(keyed) => setRegioning(keyed ? 'keys' : 'pointer')} />,
              }
            : {})}
        />
      ) : null}
      {/* The list that row opens, over the other: kept as it is pressed, as a difficulty is. */}
      {choosing === 'pinpoint' && regioning ? (
        <RegionDialog
          game="Pinpoint"
          options={REGION_IDS[scope].map((id) => ({ id, label: regionName(id, scope, true), playable: regionHasTier(scope, id, pinpointTier(scope)) }))}
          value={keptRegion}
          off={REGION_OFF}
          onChange={(id) => {
            setPinpointRegion(scope, id);
            again();
          }}
          onClose={() => {
            setRegioning(false);
            focusAfterRegions(regionRow.current, regioning === 'keys');
          }}
        />
      ) : null}

      {dailyLink ? <DailyLinkDialog scope={scope} day={dailyLink} onClose={closeDailyLink} onNavigate={onNavigate} /> : null}
    </main>
  );
};
