// The site bar on every screen (Phase 3b, WM comments #1 and #9): the wordmark, the two top-level
// sections (Play | Learn) and the one World / 中国 switch. In Learn, a second row picks Explore,
// Tables or Passport.
//
// Links, not tabs: each section is a URL, so Back, reload and sharing work, and the current one is
// marked with aria-current (and an underline, not colour alone). The scope switch is a two-button group
// with aria-pressed, as before. During a round the screen sets data-in-round on <html> and the bar
// steps aside (CSS): the question gets the space, and the screen's own header has the way out.
import { useEffect } from 'react';
import { Route, routeHash } from '../app/router';
import { GeoScope } from '../types';
import './shell.css';

export type Section = 'play' | 'learn';

export const sectionOf = (route: Route): Section => (route.name === 'learn' || route.name === 'passport' ? 'learn' : 'play');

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

export const Logo = () => (
  <svg className="logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <circle cx="16" cy="16" r="14" className="logo-ocean" />
    <circle cx="16" cy="16" r="8" className="logo-ring" />
    <circle cx="16" cy="16" r="2.5" className="logo-dot" />
  </svg>
);

const skipToContent = (): void => {
  const main = document.querySelector<HTMLElement>('main');
  if (!main) return;
  const target = main.querySelector<HTMLElement>('h1, h2') ?? main;
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus();
};

export const SiteBar = ({ route, onNavigate }: { route: Route; onNavigate: (route: Route) => void }) => {
  const scope = routeScope(route);
  const section = sectionOf(route);
  const learnView = route.name === 'passport' ? 'passport' : route.name === 'learn' && route.view === 'tables' ? 'tables' : 'explore';
  const play = routeHash({ name: 'home', scope });
  const learn = routeHash({ name: 'learn', scope });

  return (
    <header className="site-bar">
      {/* A button, not an in-page link: the app's links are hash routes. */}
      <button type="button" className="skip-link" onClick={skipToContent}>
        Skip to content
      </button>
      <div className="site-bar-row">
        <a className="site-wordmark" href={play} aria-label="Geofusion, Play">
          <Logo />
          <span aria-hidden="true">Geofusion</span>
        </a>
        <nav className="site-nav" aria-label="Main">
          <a href={play} aria-current={section === 'play' ? 'page' : undefined}>
            Play
          </a>
          <a href={learn} aria-current={section === 'learn' ? 'page' : undefined}>
            Learn
          </a>
        </nav>
        <div className="scope-switch" role="group" aria-label="World or China">
          {SCOPES.map((item) => (
            <button
              key={item.scope}
              type="button"
              className={item.scope === scope ? 'scope-option active' : 'scope-option'}
              aria-pressed={item.scope === scope}
              onClick={() => item.scope !== scope && onNavigate(inScope(route, item.scope))}
            >
              <span className="scope-label">{item.label}</span>
              {item.local ? (
                <span lang="zh-Hans" className="cjk">
                  {' '}
                  {item.local}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
      {section === 'learn' ? (
        <nav className="sub-nav" aria-label="Learn">
          <a href={learn} aria-current={learnView === 'explore' ? 'page' : undefined}>
            Explore
          </a>
          <a href={routeHash({ name: 'learn', scope, view: 'tables' })} aria-current={learnView === 'tables' ? 'page' : undefined}>
            Tables
          </a>
          <a href={routeHash({ name: 'passport', scope })} aria-current={learnView === 'passport' ? 'page' : undefined}>
            Passport
          </a>
        </nav>
      ) : null}
    </header>
  );
};
