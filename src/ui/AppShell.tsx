// The app frame (Phase 4, WM 6 Dec 2026: phone only, permanent navigation on every screen):
// a top bar with the wordmark and the one World / 中国 switch, and a tab bar at the foot with Play,
// Learn, Results and Passport (WM, 8 Dec 2026: Tables moved into Learn; Results took its place, then was renamed Achievements, then Awards on 9 Dec 2026, then back to Results on 11 Dec 2026). The scope switch is a two-button group with aria-pressed. During a round
// the screen sets data-in-round on <html> and both bars step aside (CSS): the question gets the space,
// and the screen's own header has the way out.
import { lazy, ReactNode, Suspense, useEffect } from 'react';
import { Route, routeHash } from '../app/router';
import { STAGE_LABEL } from '../app/stage';
import { BETA_ON } from '../beta/switch';
import { noteRoundStart } from '../beta/records';
import { boardWords, leaguesHome } from '../beta/text';
import { GeoScope } from '../types';
import './shell.css';
import { SoundToggle } from './SoundToggle';
import { dailyInScope } from '../app/dailyLink';
import logoUrl from './logo.webp';
import { untilReloaded } from './Recovery';

// On the league pages only, so it isn't in what Home loads.
const LeagueHelp = lazy(() => import('./LeagueHelp').then(untilReloaded).then((m) => ({ default: m.LeagueHelp })));

export type Tab = 'play' | 'learn' | 'results' | 'passport';

/** Which tab a screen belongs to: Learn includes its tables; leagues are under Results; every game screen is under Play. */
export const tabOf = (route: Route): Tab =>
  route.name === 'passport'
    ? 'passport'
    : route.name === 'learn'
      ? 'learn'
      : route.name === 'results' || route.name === 'boards' || route.name === 'league' || route.name === 'join'
        ? 'results'
        : 'play';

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
      return { name: 'results', scope };
    case 'classic':
    case 'review':
    case 'silhouette':
    case 'bigger':
      return { name: route.name, scope };
    case 'daily':
      // The other region's summary if it's finished there, else its Home: never a Daily intro (WM, 10 Dec 2026).
      return dailyInScope(scope, route.day);
    case 'pinpoint':
      return { name: 'pinpoint', scope, tier: route.tier, region: 'all' };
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

/** Marks the page as mid-round, so the site bar steps aside (see shell.css). */
export const useInRound = (inRound: boolean): void => {
  useEffect(() => {
    const root = document.documentElement;
    if (!inRound) {
      delete root.dataset.inRound;
      return undefined;
    }
    root.dataset.inRound = 'true';
    // The round's clock for the beta's records of play (how long it took).
    noteRoundStart();
    // The on-screen keyboard covers the bottom of the page without resizing it (iOS): the pinned answer
    // dock rises by the covered height (--kb-inset), so the guess box and its button stay in view.
    const vv = window.visualViewport;
    const update = (): void => {
      // The page's own height: iOS 17 shrinks innerHeight along with the keyboard, clientHeight stays whole.
      const full = Math.max(window.innerHeight, root.clientHeight);
      const covered = vv ? Math.max(0, full - vv.height - vv.offsetTop) : 0;
      root.style.setProperty('--kb-inset', `${Math.round(covered)}px`);
      // The part of the page on show, for a typed answer's frame (styles.css): iOS slides the page under
      // the keyboard to keep the box in view, and the frame follows it.
      root.style.setProperty('--vv-top', `${Math.round(vv?.offsetTop ?? 0)}px`);
      root.style.setProperty('--vv-height', `${Math.round(vv?.height ?? window.innerHeight)}px`);
      // Layouts that shrink for the keyboard key off this, not focus: a focused field with no keyboard
      // (a hardware keyboard, or focus set by the page) shouldn't cost the outline its space (Gate 3, R3-3).
      // The keyboard's height, whatever the visual viewport's pan (offsetTop) — iOS pans it while typing.
      // Pinch-zoom also shrinks the visual viewport: not a keyboard (Gate 3, R6-1).
      // 'short' when little is left above it (an iPhone SE has 365 px over the plain keyboard, less with a
      // suggestions bar or a taller keyboard): a typed answer's layout drops to its tightest (styles.css).
      if (vv && vv.scale <= 1.01 && full - vv.height > 80) root.dataset.keyboard = vv.height < 330 ? 'short' : 'up';
      else delete root.dataset.keyboard;
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      root.style.removeProperty('--kb-inset');
      root.style.removeProperty('--vv-top');
      root.style.removeProperty('--vv-height');
      delete root.dataset.keyboard;
      delete root.dataset.inRound;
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

/** What the top bar calls each screen. Visual only: each screen's own h1 names it for screen readers. */
const SCREEN_TITLE: Record<Route['name'], string> = {
  home: 'EarthQuiz',
  classic: 'Classic',
  daily: 'Daily',
  pinpoint: 'Pinpoint',
  review: 'Review',
  silhouette: 'Silhouette',
  bigger: 'Size Off',
  characters: 'Characters',
  choice: 'Name It',
  learn: 'Learn',
  passport: 'Passport',
  results: 'Results',
  beta: 'The beta',
  boards: 'Leaderboards',
  league: 'League',
  join: 'Invitation',
};
const screenTitle = (route: Route): string => (route.name === 'boards' ? boardWords().title : SCREEN_TITLE[route.name]);

const GAME_SCREENS: Array<Route['name']> = ['classic', 'daily', 'pinpoint', 'review', 'silhouette', 'bigger', 'characters', 'choice'];

/** The top bar: the logo, the screen's name and the one World / 中国 switch. Mid-round it steps aside (shell.css). */
export const SiteBar = ({ route, onNavigate }: { route: Route; onNavigate: (route: Route) => void }) => {
  const scope = routeScope(route);
  // A league's way back is the title itself, small and out of the league's way (WM, 11 Dec 2026).
  const inLeague = route.name === 'league' && !route.welcome;
  const inGame = GAME_SCREENS.includes(route.name);
  return (
    <header className="site-bar">
      {/* A button, not an in-page link: the app's links are hash routes. */}
      <button type="button" className="skip-link" onClick={skipToContent}>
        Skip to content
      </button>
      <div className="site-bar-row">
        {/* On a game's start screen and summary the logo gives way to the round bar's own arrow, so the way
            back to Play is the same at every stage of every game (WM, 13 Dec 2026). */}
        {inGame ? (
          <a className="site-wordmark site-home-arrow" href={routeHash({ name: 'home', scope })} aria-label="EarthQuiz: back to Play">
            ←
          </a>
        ) : (
          <a className="site-wordmark" href={routeHash({ name: 'home', scope })} aria-label="EarthQuiz, Play">
            <Logo />
          </a>
        )}
        {/* Long titles step down a size on narrow phones so they aren't cut off; the rest
            keep the full size (WM, 9 Dec 2026). */}
        {inLeague ? (
          <button type="button" className="site-title site-back" aria-label={`${boardWords().title}, back to ${screenTitle(leaguesHome(scope))}`} onClick={() => onNavigate(leaguesHome(scope))}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M15 4l-8 8 8 8" />
            </svg>
            <span>{boardWords().title}</span>{/* WM, 12 Dec 2026: a league page is titled Leagues; the arrow goes back to Results */}
          </button>
        ) : (
          <p className={screenTitle(route).length > 12 ? 'site-title site-title-long' : 'site-title'}>
            <span aria-hidden="true">{screenTitle(route)}</span>
            {/* Play only, in builds with the beta test (WM, 9 Dec 2026): a "beta" mark that opens its part of Achievements. */}
            {route.name === 'home' && BETA_ON ? (
              <a className="beta-mark" href={routeHash({ name: 'results', scope, focus: 'beta' })} aria-label="The beta test">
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
        <SoundToggle />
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
            </button>
          ))}
        </div>
      </div>
    </header>
  );
};

// One set (WM, 8 Dec 2026): every icon's ink fills the same 18-unit box (3 to 21) in the 24-unit
// viewBox, centred on 12,12, with the stroke from shell.css. Keep new icons to that box.
const TAB_ICONS: Record<Tab, ReactNode> = {
  play: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm-2 5.5 6 3.5-6 3.5Z" />,
  learn: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.6 2.6 2.6 15.4 0 18M12 3c-2.6 2.6-2.6 15.4 0 18" />
    </>
  ),
  // A trophy: cup, two handles, stem and foot.
  results: <path d="M6.5 3h11v6.5a5.5 5.5 0 0 1-11 0ZM6.5 5H3v2a4 4 0 0 0 3.8 4.2M17.5 5H21v2a4 4 0 0 1-3.8 4.2M12 15v3M8 21h8l-1-3H9Z" />,
  passport: (
    <>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <circle cx="12" cy="10.5" r="3.5" />
      <path d="M9 17h6" />
    </>
  ),
};

const TABS: Array<{ tab: Tab; label: string }> = [
  { tab: 'play', label: 'Play' },
  { tab: 'learn', label: 'Learn' },
  { tab: 'results', label: 'Results' },
  { tab: 'passport', label: 'Passport' },
];

const tabRoute = (tab: Tab, scope: GeoScope): Route =>
  tab === 'play' ? { name: 'home', scope } : tab === 'learn' ? { name: 'learn', scope } : tab === 'results' ? { name: 'results', scope } : { name: 'passport', scope };

/**
 * The permanent tab bar at the foot of every screen (Phase 4, WM 6 Dec 2026): the same four places
 * everywhere, so the way around never changes. Links (each is a URL); the current one has
 * aria-current and a bar above it, not colour alone. Hidden mid-round (WM chose): the round's own
 * header has the way out, and the question gets the height.
 */
export const TabBar = ({ route }: { route: Route }) => {
  const scope = routeScope(route);
  const current = tabOf(route);
  return (
    <nav className="tab-bar" aria-label="Main">
      {TABS.map(({ tab, label }) => (
        <a key={tab} href={routeHash(tabRoute(tab, scope))} aria-current={tab === current ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            {TAB_ICONS[tab]}
          </svg>
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
};
