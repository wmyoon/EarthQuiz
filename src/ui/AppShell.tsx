// The app frame (Phase 4, WM 6 Dec 2026: phone only, permanent navigation on every screen):
// a top bar with the wordmark and the one World / 中国 switch, and a tab bar at the foot with Play,
// Learn, Tables and Passport. The scope switch is a two-button group with aria-pressed. During a round
// the screen sets data-in-round on <html> and both bars step aside (CSS): the question gets the space,
// and the screen's own header has the way out.
import { useEffect } from 'react';
import { Route, routeHash } from '../app/router';
import { GeoScope } from '../types';
import './shell.css';
import { SoundToggle } from './SoundToggle';
import logoUrl from './logo.png';
import tabPlay from '../assets/tiles/classic-96.webp';
import tabLearn from '../assets/tiles/learn-96.webp';
import tabPassport from '../assets/tiles/passport-96.webp';
import tabTables from '../assets/tiles/tables-96.webp';

export type Tab = 'play' | 'learn' | 'tables' | 'passport';

/** Which tab a screen belongs to: every game screen is under Play. */
export const tabOf = (route: Route): Tab =>
  route.name === 'passport' ? 'passport' : route.name === 'learn' ? (route.view === 'tables' ? 'tables' : 'learn') : 'play';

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
      return { name: 'daily', scope, day: route.day };
    case 'pinpoint':
      return { name: 'pinpoint', scope, tier: route.tier, region: 'all' };
    case 'choice':
      return { name: 'choice', scope, region: 'all' };
    case 'characters':
      return scope === 'china' ? route : { name: 'home', scope };
    default:
      return { name: 'home', scope };
  }
};

const routeScope = (route: Route): GeoScope => ('scope' in route ? route.scope : 'world');

/** Marks the page as mid-round, so the site bar steps aside (see shell.css). */
export const useInRound = (inRound: boolean): void => {
  useEffect(() => {
    const root = document.documentElement;
    if (!inRound) {
      delete root.dataset.inRound;
      return undefined;
    }
    root.dataset.inRound = 'true';
    // The on-screen keyboard covers the bottom of the page without resizing it (iOS): the pinned answer
    // dock rises by the covered height (--kb-inset), so the guess box and its button stay in view.
    const vv = window.visualViewport;
    const update = (): void => {
      const covered = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
      root.style.setProperty('--kb-inset', `${Math.round(covered)}px`);
      // Layouts that shrink for the keyboard key off this, not focus: a focused field with no keyboard
      // (a hardware keyboard, or focus set by the page) shouldn't cost the outline its space (Gate 3, R3-3).
      // The keyboard's height, whatever the visual viewport's pan (offsetTop) — iOS pans it while typing.
      // Pinch-zoom also shrinks the visual viewport: not a keyboard (Gate 3, R6-1).
      if (vv && vv.scale <= 1.01 && window.innerHeight - vv.height > 80) root.dataset.keyboard = 'up';
      else delete root.dataset.keyboard;
    };
    update();
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      root.style.removeProperty('--kb-inset');
      delete root.dataset.keyboard;
      delete root.dataset.inRound;
    };
  }, [inRound]);
};

// The globe-and-arrow logo (WM, 7 Dec 2026), cut to a circle. Decorative: the link around it is labelled.
export const Logo = () => <img className="logo" src={logoUrl} alt="" width={28} height={28} decoding="async" />;

const skipToContent = (): void => {
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return;
  const target = main.querySelector<HTMLElement>('h1, h2') ?? main;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus();
};

/** What the top bar calls each screen. Visual only: each screen's own h1 names it for screen readers. */
const SCREEN_TITLE: Record<Route['name'], string> = {
  home: 'Geofusion',
  classic: 'Classic',
  daily: 'Daily',
  pinpoint: 'Pinpoint',
  review: 'Review',
  silhouette: 'Silhouette',
  bigger: 'Bigger or Smaller',
  characters: 'Characters',
  choice: 'Name It',
  learn: 'Learn',
  passport: 'Passport',
  results: 'Results',
};
const screenTitle = (route: Route): string => (route.name === 'learn' && route.view === 'tables' ? 'Tables' : SCREEN_TITLE[route.name]);

/** The top bar: the logo, the screen's name and the one World / 中国 switch. Mid-round it steps aside (shell.css). */
export const SiteBar = ({ route, onNavigate }: { route: Route; onNavigate: (route: Route) => void }) => {
  const scope = routeScope(route);
  return (
    <header className="site-bar">
      {/* A button, not an in-page link: the app's links are hash routes. */}
      <button type="button" className="skip-link" onClick={skipToContent}>
        Skip to content
      </button>
      <div className="site-bar-row">
        <a className="site-wordmark" href={routeHash({ name: 'home', scope })} aria-label="Geofusion, Play">
          <Logo />
        </a>
        <p className="site-title" aria-hidden="true">
          {screenTitle(route)}
        </p>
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

/** The tab pictures are the game tiles (WM, 7 Dec 2026): Play is Classic's hand of cards, Learn the book,
 *  Tables the book's table page, Passport the passport. */
const TAB_ICONS: Record<Tab, string> = { play: tabPlay, learn: tabLearn, tables: tabTables, passport: tabPassport };

const TABS: Array<{ tab: Tab; label: string }> = [
  { tab: 'play', label: 'Play' },
  { tab: 'learn', label: 'Learn' },
  { tab: 'tables', label: 'Tables' },
  { tab: 'passport', label: 'Passport' },
];

const tabRoute = (tab: Tab, scope: GeoScope): Route =>
  tab === 'play' ? { name: 'home', scope } : tab === 'learn' ? { name: 'learn', scope } : tab === 'tables' ? { name: 'learn', scope, view: 'tables' } : { name: 'passport', scope };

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
          <img src={TAB_ICONS[tab]} alt="" width={28} height={28} />
          <span>{label}</span>
        </a>
      ))}
    </nav>
  );
};
