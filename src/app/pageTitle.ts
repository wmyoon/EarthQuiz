// The name of each screen: what the top bar calls it, and the browser tab's title (search and AI visibility
// audit, 15 Dec 2026: every screen's tab said "EarthQuiz"). The tab, the history list, bookmarks and screen
// readers now name the screen: "Learn: France · EarthQuiz". Home (World) keeps the site's own title, the one
// written into index.html, which is the line a search result shows.
import { useEffect } from 'react';
import { boardWords } from '../beta/text';
import { loadRegistry } from '../lib/registry';
import { shortEnglishName } from '../lib/strings';
import type { GeoScope } from '../types';
import type { Route } from './router';

/** index.html's <title>, and Home's (scripts/tests/page.test.ts keeps the two the same). */
export const SITE_TITLE = 'EarthQuiz: daily geography quiz and map games';

/** What the top bar calls each screen. Visual only: each screen's own h1 names it for screen readers. */
const SCREEN_TITLE: Record<Route['name'], string> = {
  home: 'EarthQuiz',
  front: 'EarthQuiz',
  classic: 'Free Practice',
  daily: 'Daily',
  pinpoint: 'Pinpoint',
  review: 'Review',
  silhouette: 'Silhouette',
  bigger: 'Size Off',
  flight: 'Capital Flight',
  characters: 'Characters',
  choice: 'Quick Pick',
  learn: 'Learn',
  passport: 'Passport',
  results: 'Results',
  dailyHistory: 'Daily History', // WM, 23 Dec 2026
  settings: 'Settings',
  beta: 'Data policy',
  boards: 'Leaderboards',
  league: 'League',
  join: 'Invitation',
  about: 'About EarthQuiz',
};
export const screenTitle = (route: Route): string => (route.name === 'boards' ? boardWords().title : SCREEN_TITLE[route.name]);

const SCOPE_NAME: Record<GeoScope, string> = { world: 'World', china: 'China' };
const titled = (screen: string): string => `${screen} · EarthQuiz`;

/**
 * The tab's title for a screen: its name, then World or China where the screen has both. `place` is the name of
 * the place a Learn page is about, once it's known.
 */
export const pageTitle = (route: Route, place?: string): string => {
  switch (route.name) {
    case 'home':
      return titled(`Games: ${SCOPE_NAME[route.scope]}`);
    case 'front':
      // The page the site opens on for a new player, and for a search engine: it keeps the site's own title.
      return route.scope === 'world' ? SITE_TITLE : titled(`Home: ${SCOPE_NAME[route.scope]}`);
    case 'learn':
      return titled(`${route.view ? 'Tables' : 'Learn'}: ${place ?? SCOPE_NAME[route.scope]}`);
    case 'beta':
    case 'about':
    case 'settings':
    case 'boards':
    case 'league':
    case 'join':
      return titled(screenTitle(route));
    default:
      return titled(`${screenTitle(route)}: ${SCOPE_NAME[route.scope]}`);
  }
};

/**
 * Names the browser tab after the screen (Root.tsx); `null` is the site's own title. A Learn page first says
 * World or China, then the place's name once the maps say what it is: the same download Learn itself waits for.
 */
export const usePageTitle = (route: Route | null): void => {
  const title = route ? pageTitle(route) : SITE_TITLE;
  const view = route?.name === 'learn' ? route.view : undefined;
  const scope = route?.name === 'learn' ? route.scope : undefined;
  const place = route?.name === 'learn' ? route.place : undefined;
  useEffect(() => {
    document.title = title;
    if (!scope || !place) return undefined;
    let current = true;
    loadRegistry(scope)
      .then((registry) => {
        const unit = registry.units.find((candidate) => candidate.id === place);
        if (current && unit) document.title = pageTitle({ name: 'learn', scope, place, view }, shortEnglishName(unit.name));
      })
      .catch(() => undefined); // Learn says so itself; the tab keeps the screen's name
    return () => {
      current = false;
    };
  }, [title, scope, place, view]);
};
