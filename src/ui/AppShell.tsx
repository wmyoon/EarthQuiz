// The app frame (Phase 4, WM 6 Dec 2026: phone only, permanent navigation on every screen):
// a top bar with the wordmark and the one World / 中国 switch, and a tab bar at the foot with Games (Play until
// 22 Dec 2026), Learn, Results and Passport (WM, 8 Dec 2026: Tables moved into Learn; Results took its place, then was renamed Achievements, then Awards on 9 Dec 2026, then back to Results on 11 Dec 2026). The scope switch is a two-button group with aria-pressed. During a round
// the screen sets data-in-round on <html> and both bars step aside (CSS): the question gets the space,
// and the screen's own header has the way out.
import { lazy, ReactNode, Suspense, useEffect, useRef, useState } from 'react';
import { hashBeforePolicy, parseHash, Route, routeBeforeDaily, routeBeforeSettings, routeHash } from '../app/router';
import { STAGE_LABEL } from '../app/stage';
import { BETA_ON } from '../beta/switch';
import { noteRoundAway, noteRoundStart } from '../beta/records';
import { boardWords, leaguesHome } from '../beta/text';
import { GeoScope } from '../types';
import './shell.css';
import { ICON_PATHS, SOLID_TAB_PATHS } from './Icon';
import { SoundToggle } from './SoundToggle';
import { holdRound } from '../app/appUpdate';
import { dailyInScope } from '../app/dailyLink';
import { screenTitle } from '../app/pageTitle';
import { utcDay } from '../engine/daily';
import { tierIn } from '../engine/pinpoint';
import { loadDaily, loadSettings, loadStore } from '../store/progress';
import logoUrl from './logo.webp';
import { untilReloaded } from './Recovery';

// On the league pages only, so it isn't in what Home loads.
const LeagueHelp = lazy(() => import('./LeagueHelp').then(untilReloaded).then((m) => ({ default: m.LeagueHelp })));

export type Tab = 'play' | 'learn' | 'results' | 'passport';

/** Which tab a screen belongs to: Learn includes its tables; leagues are under Results; every game screen is under Games (the tab's key is still 'play'); Settings and About are under none. */
export const tabOf = (route: Route): Tab | null =>
  // Home is the cover, not a fifth place: no tab is lit on it (WM, 22 Dec 2026). Nor on Settings and the pages read
  // from it; the data policy lit Games until WM's word of 26 Dec 2026.
  route.name === 'settings' || route.name === 'about' || route.name === 'beta' || route.name === 'front'
    ? null
    : route.name === 'passport'
      ? 'passport'
      : route.name === 'learn'
        ? 'learn'
        : route.name === 'results' || route.name === 'dailyHistory' || route.name === 'boards' || route.name === 'league' || route.name === 'join'
          ? 'results'
          : 'play';

/**
 * The other Daily is waiting (WM, 22 Dec 2026): today's is not played in that scope, and it is one this player plays,
 * having finished a Daily there in the last seven days. So someone who never plays 中国 is not nagged about it.
 */
const otherDailyWaiting = (scope: GeoScope): boolean => {
  const today = utcDay();
  if (loadDaily(scope, today)) return false;
  const dailies = loadStore().dailies ?? {};
  const midnight = Date.parse(`${today}T00:00:00Z`);
  for (let back = 1; back <= 7; back += 1) {
    if (dailies[`${scope}:${new Date(midnight - back * 86_400_000).toISOString().slice(0, 10)}`]) return true;
  }
  return false;
};

const SCOPES: Array<{ scope: GeoScope; label: string; local?: string }> = [
  { scope: 'world', label: 'World' },
  { scope: 'china', label: 'China', local: '中国' },
];

/** The same screen in the other scope (a place, a past day's region or Characters can't carry over). */
export const inScope = (route: Route, scope: GeoScope): Route => {
  switch (route.name) {
    case 'learn':
      return route.view ? { name: 'learn', scope, view: route.view } : { name: 'learn', scope };
    case 'passport':
      return { name: 'passport', scope };
    case 'results':
    case 'settings':
    case 'dailyHistory':
    case 'front':
      return { name: route.name, scope };
    case 'classic':
    case 'review':
    case 'silhouette':
    case 'bigger':
    case 'flight':
      return { name: route.name, scope };
    case 'daily':
      // The other region's summary if it's finished there, else its Home: never a Daily intro (WM, 10 Dec 2026).
      return dailyInScope(scope, route.day);
    case 'pinpoint':
      return { name: 'pinpoint', scope, tier: tierIn(scope, route.tier), region: 'all' };
    case 'choice':
      return { name: 'choice', scope, region: 'all' };
    case 'characters':
      return scope === 'china' ? route : { name: 'home', scope };
    case 'boards':
    case 'league':
    case 'join':
      return { ...route, scope };
    case 'beta':
      return route;
    case 'about':
      return { name: 'about', scope };
    default:
      return { name: 'home', scope };
  }
};

const routeScope = (route: Route): GeoScope => ('scope' in route ? route.scope : 'world');

/** One thing to do on this page (a league's invitation and welcome): the tab bar and the World / 中国 switch step aside (shell.css). */
export const useFocused = (focused: boolean): void => {
  useEffect(() => {
    if (!focused) return undefined;
    document.documentElement.dataset.focused = 'true';
    return () => {
      delete document.documentElement.dataset.focused;
    };
  }, [focused]);
};

type Tap = { x: number; y: number };

/**
 * A quick second tap on "See results" lands on whatever the results bring up under the finger: Play again, a row, the
 * tab bar. For a moment a tap at the same spot does nothing; one elsewhere, or from the keyboard, is meant.
 */
const SECOND_TAP_MS = 350;
const SAME_SPOT_PX = 40;
const ignoreSecondTap = (first: Tap): (() => void) => {
  const drop = (event: MouseEvent): void => {
    if (event.detail === 0 || Math.hypot(event.clientX - first.x, event.clientY - first.y) > SAME_SPOT_PX) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const stop = (): void => window.removeEventListener('click', drop, true);
  window.addEventListener('click', drop, true);
  const timer = window.setTimeout(stop, SECOND_TAP_MS);
  return () => {
    window.clearTimeout(timer);
    stop();
  };
};

/**
 * Marks the page as mid-round, so the site bar steps aside (see shell.css). Once a round gives way to its results, the
 * second half of a double tap is dropped.
 */
export const useInRound = (inRound: boolean): void => {
  const lastTap = useRef<Tap | null>(null);
  useEffect(() => {
    const root = document.documentElement;
    if (!inRound) {
      delete root.dataset.inRound;
      return lastTap.current ? ignoreSecondTap(lastTap.current) : undefined;
    }
    root.dataset.inRound = 'true';
    const note = (event: MouseEvent): void => {
      lastTap.current = { x: event.clientX, y: event.clientY };
    };
    window.addEventListener('click', note, true);
    // The round's clock for the beta's records of play (how long it took): it runs while the round is on screen.
    noteRoundStart();
    // Other tabs can tell that a round is under way here, and don't update EarthQuiz underneath it.
    const release = holdRound();
    return () => {
      release();
      window.removeEventListener('click', note, true);
      delete root.dataset.inRound;
      noteRoundAway();
    };
  }, [inRound]);
};

// The globe-and-arrow logo (WM, 7 Dec 2026), cut to a circle; 40 px since WM, 9 Dec 2026 (was 28), drawn from the 2000 px master at 192 px so it is sharp on 3× screens. Decorative: the link around it is labelled.
export const Logo = () => <img className="logo" src={logoUrl} alt="" width={40} height={40} decoding="async" />;

const skipToContent = (): void => {
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return;
  const target = main.querySelector<HTMLElement>('h1, h2') ?? main;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus();
};

/** The title as the way back, small and out of the page's way (a league: WM, 11 Dec 2026; Settings; the data policy: WM, 17 Dec 2026). */
const BackTitle = ({ title, back, onNavigate, children }: { title: string; back: Route; onNavigate: (route: Route) => void; children: ReactNode }) => (
  <button
    type="button"
    className="site-title site-back"
    data-long={title.length > 12 || undefined}
    aria-label={`${title}, back to ${back.name === 'home' ? 'Games' : back.name === 'front' ? 'Home' : screenTitle(back)}`}
    onClick={() => onNavigate(back)}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M15 4l-8 8 8 8" />
    </svg>
    {children}
  </button>
);

/** Eight teeth, filling the icons' 18-unit box (TAB_ICONS, below). */
const GEAR =
  'M10.44 5.48L10.61 3.11L13.39 3.11L13.56 5.48L15.5 6.29L17.31 4.73L19.27 6.69L17.71 8.5L18.52 10.44L20.89 10.61L20.89 13.39L18.52 13.56L17.71 15.5L19.27 17.31L17.31 19.27L15.5 17.71L13.56 18.52L13.39 20.89L10.61 20.89L10.44 18.52L8.5 17.71L6.69 19.27L4.73 17.31L6.29 15.5L5.48 13.56L3.11 13.39L3.11 10.61L5.48 10.44L6.29 8.5L4.73 6.69L6.69 4.73L8.5 6.29Z';

const GAME_SCREENS: Array<Route['name']> = ['classic', 'daily', 'pinpoint', 'review', 'silhouette', 'bigger', 'flight', 'characters', 'choice'];

/**
 * The top bar: the logo, the screen's name, the one World / 中国 switch and, in the top right corner, the gear that opens
 * Settings (WM, 26 Dec 2026; it stood before the switch). A game's start screen and summary have the speaker in the
 * gear's place, as its rounds do: with both, "EarthQuiz" is cut short on Play (16 Dec 2026). Mid-round the bar steps
 * aside (shell.css).
 */
export const SiteBar = ({ route, onNavigate }: { route: Route; onNavigate: (route: Route) => void }) => {
  const scope = routeScope(route);
  const inLeague = route.name === 'league' && !route.welcome;
  const inGame = GAME_SCREENS.includes(route.name);
  // Games, but for a Daily picked on Daily History, which leads back to it.
  const gameBack: Route = route.name === 'daily' ? routeBeforeDaily(scope) : { name: 'home', scope };
  // Opened from another screen and nothing on them depends on the map: the arrow beside their title, and no World / 中国
  // switch (WM, 16 and 17 Dec 2026). No gear either: the data policy can be read before joining, with nothing to set yet.
  // About is read from Settings, and its arrow leads back there (WM, 26 Dec 2026).
  const aside = route.name === 'settings' || route.name === 'beta' || route.name === 'about';
  return (
    // On Results it stays in view as the page scrolls, with the row of buttons in it (ui/JumpBar.tsx; WM, 17 Dec 2026).
    <header className={route.name === 'results' ? 'site-bar site-bar-stays' : 'site-bar'}>
      {/* A button, not an in-page link: the app's links are hash routes. */}
      <button type="button" className="skip-link" onClick={skipToContent}>
        Skip to content
      </button>
      <div className="site-bar-row">
        {/* On a game's start screen and summary the logo gives way to the round bar's own arrow, so the way
            back to Games is the same at every stage of every game (WM, 13 Dec 2026). */}
        {inGame ? (
          <a className="site-wordmark site-home-arrow" href={routeHash(gameBack)} aria-label={gameBack.name === 'home' ? 'EarthQuiz: back to Games' : `Back to ${screenTitle(gameBack)}`}>
            ←
          </a>
        ) : (
          // The logo opens Home, the screen with the globe (WM, 22 Dec 2026); the Games tab opens the games.
          <a className="site-wordmark" href={routeHash({ name: 'front', scope })} aria-label="EarthQuiz, Home" aria-current={route.name === 'front' ? 'page' : undefined}>
            <Logo />
          </a>
        )}
        {/* Long titles step down a size on narrow phones so they aren't cut off; the rest
            keep the full size (WM, 9 Dec 2026). */}
        {inLeague ? (
          <BackTitle title={boardWords().title} back={leaguesHome(scope)} onNavigate={onNavigate}>
            <span>{boardWords().title}</span>{/* WM, 12 Dec 2026: a league page is titled Leagues; the arrow goes back to Results */}
          </BackTitle>
        ) : route.name === 'dailyHistory' ? (
          <BackTitle title={screenTitle(route)} back={{ name: 'results', scope }} onNavigate={onNavigate}>
            {screenTitle(route)}
          </BackTitle>
        ) : aside ? (
          <BackTitle
            title={screenTitle(route)}
            back={route.name === 'settings' ? routeBeforeSettings(scope) : route.name === 'about' ? { name: 'settings', scope } : parseHash(hashBeforePolicy())}
            onNavigate={onNavigate}
          >
            {screenTitle(route)}
          </BackTitle>
        ) : (
          <p className={route.name === 'home' || route.name === 'front' ? 'site-title site-title-home' : screenTitle(route).length > 12 ? 'site-title site-title-long' : 'site-title'}>
            {/* The site's name opens Home too, as the logo beside it does (WM, 22 Dec 2026). For a finger or a mouse only:
                a keyboard and a screen reader have the logo's link, so the same link is not met twice. */}
            {route.name === 'home' || route.name === 'front' ? (
              <a className="site-name" href={routeHash({ name: 'front', scope })} tabIndex={-1} aria-hidden="true">
                {screenTitle(route)}
              </a>
            ) : (
              <span aria-hidden="true">{screenTitle(route)}</span>
            )}
            {/* Games and Home only, in builds with the beta test (WM, 9 Dec 2026): a "beta" mark that opens Settings, where the beta test's parts are. */}
            {(route.name === 'home' || route.name === 'front') && BETA_ON ? (
              <a className="beta-mark" href={routeHash({ name: 'settings', scope })} aria-label="The beta test">
                beta
              </a>
            ) : null}
          </p>
        )}
        {/* Staging site and PR previews only (never in the live build): which copy of the site this is. It
            floats over the top left corner (shell.css), so it takes no room from the title. */}
        {STAGE_LABEL && <span className="stage-badge">{STAGE_LABEL}</span>}
        {inLeague || route.name === 'boards' ? (
          <Suspense fallback={null}>
            <LeagueHelp />
          </Suspense>
        ) : null}
        {aside ? null : (
          <div className="scope-switch" role="group" aria-label="World or China">
            {SCOPES.map((item) => (
              <button
                key={item.scope}
                type="button"
                className={item.scope === scope ? 'scope-option active' : 'scope-option'}
                aria-pressed={item.scope === scope}
                onClick={() => item.scope !== scope && onNavigate(inScope(route, item.scope))}
              >
                {/* China shows only 中国 (WM, 7 Dec 2026); "China" stays in its name for screen readers. */}
                {item.local ? (
                  <>
                    <span className="sr-only">{item.label} </span>
                    <span lang="zh-Hans" className="cjk">
                      {item.local}
                    </span>
                  </>
                ) : (
                  <span className="scope-label">{item.label}</span>
                )}
                {item.scope !== scope && otherDailyWaiting(item.scope) ? <i className="scope-dot" role="img" aria-label="Today’s Daily is waiting" /> : null}
              </button>
            ))}
          </div>
        )}
        {/* Last, in the top right corner (WM, 26 Dec 2026), where a phone's apps keep their settings. */}
        {inGame ? (
          <SoundToggle />
        ) : aside ? null : (
          <a className="settings-link" href={routeHash({ name: 'settings', scope })} aria-label="Settings" title="Settings">
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d={GEAR} />
              <circle cx="12" cy="12" r="2.9" />
            </svg>
          </a>
        )}
      </div>
    </header>
  );
};

// The tabs' icons are from the app's one set (ui/Icon.tsx).
// The first tab is called Games and drawn as four tiles (WM, 22 Dec 2026): Play is a button that starts something,
// never a place. Its key stays 'play'. The tab you are on has its drawing filled in.
const TAB_ICONS: Record<Tab, ReactNode> = { play: ICON_PATHS.games, learn: ICON_PATHS.learn, results: ICON_PATHS.results, passport: ICON_PATHS.passport };
const TAB_SOLID: Record<Tab, ReactNode> = { play: SOLID_TAB_PATHS.games, learn: SOLID_TAB_PATHS.learn, results: SOLID_TAB_PATHS.results, passport: SOLID_TAB_PATHS.passport };

const TABS: Array<{ tab: Tab; label: string }> = [
  { tab: 'play', label: 'Games' },
  { tab: 'learn', label: 'Learn' },
  { tab: 'results', label: 'Results' },
  { tab: 'passport', label: 'Passport' },
];

const tabRoute = (tab: Tab, scope: GeoScope): Route =>
  tab === 'play' ? { name: 'home', scope } : tab === 'learn' ? { name: 'learn', scope } : tab === 'results' ? { name: 'results', scope } : { name: 'passport', scope };

/** Coming to Learn from another tab, it opens as it was left: on its tables if they were last up. */
const learnAsLeft = (scope: GeoScope): Route => (loadSettings().learnView === 'tables' ? { name: 'learn', scope, view: 'tables' } : { name: 'learn', scope });

/**
 * The permanent tab bar at the foot of every screen (Phase 4, WM 6 Dec 2026): the same four places
 * everywhere, so the way around never changes. Links (each is a URL); the current one has
 * aria-current, a filled drawing and a line above it, not colour alone. Hidden mid-round (WM chose): the round's own
 * header has the way out, and the question gets the height. While today's Daily is still to play, the first tab
 * carries a dot (WM, 22 Dec 2026). On the Games page itself, Games opens Home, the screen with the globe (WM, 23 Dec
 * 2026): from anywhere else it opens the games, so the first tab goes between the two.
 */
export const TabBar = ({ route }: { route: Route }) => {
  const scope = routeScope(route);
  const current = tabOf(route);
  const gamesToHome = route.name === 'home';
  const to = (tab: Tab): Route =>
    tab === 'play' && gamesToHome ? { name: 'front', scope } : tab === 'learn' && current !== 'learn' ? learnAsLeft(scope) : tabRoute(tab, scope);
  // Read again when the tab comes back into view or another tab plays the Daily; a route change redraws the bar anyway.
  // And when a round ends: the bar steps aside for a round by CSS and comes back without being redrawn, so the dot
  // would outlast the Daily just played (seen in the iPhone Simulator, 22 Dec 2026).
  const [, setSeen] = useState(0);
  useEffect(() => {
    const again = (): void => setSeen((n) => n + 1);
    window.addEventListener('storage', again);
    document.addEventListener('visibilitychange', again);
    const round = new MutationObserver(again);
    round.observe(document.documentElement, { attributes: true, attributeFilter: ['data-in-round'] });
    return () => {
      window.removeEventListener('storage', again);
      document.removeEventListener('visibilitychange', again);
      round.disconnect();
    };
  }, []);
  const dailyWaiting = !loadDaily(scope, utcDay());
  return (
    <nav className="tab-bar" aria-label="Main">
      {TABS.map(({ tab, label }) => (
        <a
          key={tab}
          href={routeHash(to(tab))}
          aria-current={tab === current ? 'page' : undefined}
          // Read out where it goes: the tab's own word alone would name the page you are already on. A label takes
          // the place of what the link holds, so the dot's words are said here too.
          aria-label={tab === 'play' && gamesToHome ? `Games, back to Home${dailyWaiting ? '. Today’s Daily is waiting' : ''}` : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {tab === current ? TAB_SOLID[tab] : TAB_ICONS[tab]}
          </svg>
          <span>{label}</span>
          {/* After the label, so the tab's text is still its name alone; it is drawn at the drawing's corner. */}
          {tab === 'play' && dailyWaiting ? <i className="tab-dot" role="img" aria-label="Today’s Daily is waiting" /> : null}
        </a>
      ))}
    </nav>
  );
};
