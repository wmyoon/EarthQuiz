// Games (#/ and #/china; called Play until 22 Dec 2026). One phone screen, no scrolling to reach anything (WM #1, #3):
//   your level · today's Daily, as the page's headline · the list of games, each with one line that asks a real
//   question from the game (WM, 22 Dec 2026).
// No globe and no regions here any more: a game that can be narrowed to a region asks on its own start screen.
// Loads nothing but the page: a game's maps load when it opens.
import { ReactNode, useEffect, useMemo, useRef } from 'react';
import { isFirstDaily } from '../app/frontDoor';
import { Route, routeHash } from '../app/router';
import { utcDay } from '../engine/daily';
import { ALL_REGIONS } from '../engine/pinpoint';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { formatNumber } from '../lib/strings';
import { marksBestKey } from '../engine/scoring';
import { loadBest, loadCards, loadDaily, loadDayStreak, loadFreezes, loadLevel, loadSettings, loadXp, pendingYesterdayDaily } from '../store/progress';
import { hasSavedRun, savedChoiceRegion } from '../store/savedRuns';
import { readSavedRound } from '../store/round';
import { GeoScope } from '../types';
import { Icon } from '../ui/Icon';
import { LevelProgress } from '../ui/LevelProgress';
import { DailyBanner, useFresh } from './DailyBanner';
import { DailyLinkDialog } from './DailyLinkDialog';
import { UpdateNotice } from './UpdateNotice';
import tileBigger from '../assets/tiles/bigger-192.webp';
import tileCharacters from '../assets/tiles/characters-192.webp';
import tileClassic from '../assets/tiles/classic-192.webp';
import tileClassicChina from '../assets/tiles/classic-china-192.webp';
import tileFlight from '../assets/tiles/flight-192.webp';
import tileNameIt from '../assets/tiles/name-it-192.webp';
import tilePinpoint from '../assets/tiles/pinpoint-192.webp';
import tileReview from '../assets/tiles/review-192.webp';
import tileSilhouette from '../assets/tiles/silhouette-192.webp';

/**
 * What each game says under its name (WM, 22 Dec 2026): one line, a real question from the game asked as a challenge.
 * Every pair or place named is one the game does ask: Name It offers Chad with Mali and Hubei with Hunan among its
 * four; Italy and Romania, and Guangdong and Shandong, are a quarter apart in size; Characters asks by Chinese name.
 * Free Play's line says what it is for; "With hints." is WM's of 23 Dec 2026, when the Daily lost its clock and its hints.
 * The same line is read to screen readers.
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
  /** Opened from a link to this Daily (a day): a small dialog over Home offers it (WM, 10 Dec 2026). */
  dailyLink?: string;
};

export const Home = ({ scope, onNavigate, focusOnMount = false, retired, dailyLink }: HomeProps) => {
  const [tick, again] = useFresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => readSavedRound(), [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const today = useMemo(() => utcDay(), [tick]);
  const dailyDone = useMemo(() => loadDaily(scope, today), [scope, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const inScope = saved && saved.scope === scope && saved.index < saved.questions.length ? saved : null;
  const resumable = inScope && (inScope.mode ?? 'classic') === 'classic' ? inScope : null;
  const streak = useMemo(() => loadDayStreak(today), [today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const freezes = useMemo(() => loadFreezes(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const level = useMemo(() => loadLevel(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalXp = useMemo(() => loadXp(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const due = useMemo(() => duePlaceCount(loadCards(), scope), [scope, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yesterdayPending = useMemo(() => pendingYesterdayDaily(scope, today) ?? pendingYesterdayDaily(null, today), [scope, today, tick]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  // The banner has one more line until a first Daily is finished here (DailyBanner.tsx): the list makes room for it.
  const firstDaily = useMemo(() => isFirstDaily(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeDailyLink = (): void => window.location.replace(scope === 'world' ? '#/' : `#/${scope}`);

  // The games, as a list (WM, 22 Dec 2026; a row of picture tiles that scrolled sideways from 21 Dec). Each has its
  // name and one line. Order (WM, 21 Dec 2026): Review when due, Free Play, Pinpoint, Name It, Size Off, Capital Flight,
  // Characters (China), and Silhouette last. Every game opens at its start screen, unless its "Skip this screen next
  // time" is ticked (WM, 13 Dec 2026); a screen with a round under way shows itself anyway, to offer it.
  type Tile = { id: string; title: string; detail: string; image: string; badge?: string; isNew?: boolean; go: () => void };
  // A round left under way shows on its row (WM, 13 Dec 2026); the tap opens the start screen, which offers it.
  const underWay = useMemo(
    () =>
      new Set<string>([
        ...(resumable ? ['classic'] : []),
        ...(inScope && inScope.mode === 'pinpoint' ? ['pinpoint'] : []),
        ...(inScope && inScope.mode === 'review' ? ['review'] : []),
        ...(['choice', 'bigger', 'silhouette', 'flight', 'characters'] as const).filter((game) => hasSavedRun(game, scope)),
      ]),
    [resumable, inScope, scope, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Capital Flight is marked New until a game of it is finished here, as the Daily is until it's played (WM, 21 Dec 2026).
  // A finished game leaves a best: in points from before the marks, in marks since. Either says it has been played, so
  // the mark doesn't come back for those who played it before.
  const flightNew = useMemo(() => loadBest(`flight:${scope}`) === null && loadBest(marksBestKey(`flight:${scope}`)) === null, [scope, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const line = LINES[scope];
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
    // Free Play (Classic until 21 Dec 2026): as many rounds as you like in the Daily's format. Its id, route and saved
    // rounds keep the name classic. As many cards as questions in its picture: China's has a sixth, 中 (WM, 16 Dec 2026).
    { id: 'classic', title: 'Free Play', detail: line.classic, image: scope === 'china' ? tileClassicChina : tileClassic, go: () => onNavigate({ name: 'classic', scope }) },
    // Pinpoint and Name It ask for a region on their own start screens; from here they open on the whole scope, or on
    // the setup of a round left under way, so that Resume finds it.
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
          tier: tier === 'easy' || tier === 'medium' || tier === 'hard' ? tier : (loadSettings().pinTier?.[scope] ?? 'easy'),
          region: region || ALL_REGIONS,
        });
      },
    },
    { id: 'choice', title: 'Name It', detail: line.choice, image: tileNameIt, go: () => onNavigate({ name: 'choice', scope, region: savedChoiceRegion(scope) ?? ALL_REGIONS }) },
    { id: 'bigger', title: 'Size Off', detail: line.bigger, image: tileBigger, go: () => onNavigate({ name: 'bigger', scope }) },
    { id: 'flight', title: 'Capital Flight', detail: line.flight, image: tileFlight, isNew: flightNew, go: () => onNavigate({ name: 'flight', scope }) },
    ...(scope === 'china'
      ? [{ id: 'characters', title: 'Characters', detail: line.characters, image: tileCharacters, go: () => onNavigate({ name: 'characters', scope: 'china' as const }) }]
      : []),
    { id: 'silhouette', title: 'Silhouette', detail: line.silhouette, image: tileSilhouette, go: () => onNavigate({ name: 'silhouette', scope }) },
  ];
  // A round under way says Resume in place of New: it can only be the first one.
  const tiles = games.map((tile) => ({ ...tile, paused: underWay.has(tile.id), isNew: Boolean(tile.isNew) && !underWay.has(tile.id) }));

  return (
    <main className="app-shell home play screen-fit">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Games: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <section className="progress-row" aria-label="Your progress">
        {/* Just under the top bar (WM, 8 Dec 2026). Both open Achievements (WM, 7 Dec 2026): the level bar at Level, the streak chip at Streak. */}
        <a
          className="level-cell progress-link"
          href={routeHash({ name: 'results', scope, focus: 'level' })}
          aria-label={`Level ${level.level}, ${formatNumber(totalXp)} XP in all, ${formatNumber(level.into)} of ${formatNumber(level.needed)} XP to level ${level.level + 1}. See your results`}
        >
          <LevelProgress info={level} compact totalXp={totalXp} />
        </a>
        {streak > 0 ? (
          <a
            className="streak-chip streak-link"
            href={routeHash({ name: 'results', scope, focus: 'streak' })}
            aria-label={`${streak}-day streak${freezes ? `, ${freezes} streak ${freezes === 1 ? 'freeze' : 'freezes'} saved` : ''}. See your streak`}
          >
            <Icon name="flame" /> {streak}
            {freezes ? (
              <span className="freezes" aria-hidden="true">
                {' '}
                <Icon name="snowflake" />
                {freezes}
              </span>
            ) : null}
          </a>
        ) : null}
      </section>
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
      {/* Eight rows and the banner's extra line are more than the smallest iPhone holds: there the heading gives way. */}
      <nav className={tiles.length >= 8 && firstDaily && !dailyDone ? 'mode-tiles games-tight' : 'mode-tiles'} aria-label="Games" data-count={tiles.length}>
        <h2 className="games-head">The games</h2>
        {tiles.map((tile) => (
          <button key={tile.id} type="button" className={`mode-tile mode-${tile.id}`} onClick={tile.go}>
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
              <span className="mode-tile-title">{tile.title}</span>{' '}
              <span className="mode-tile-line">
                {tile.paused || tile.isNew ? (
                  <span className="sr-only">
                    {tile.paused ? 'In progress. ' : 'New. '}
                    {tile.id === 'classic' && resumable ? `Question ${Math.min(resumable.index + 1, resumable.questions.length)} of ${resumable.questions.length}. ` : ''}
                  </span>
                ) : null}
                {sentences(tile.detail)}
              </span>
            </span>
          </button>
        ))}
      </nav>
      </div>

      {dailyLink ? <DailyLinkDialog scope={scope} day={dailyLink} onClose={closeDailyLink} onNavigate={onNavigate} /> : null}
    </main>
  );
};
