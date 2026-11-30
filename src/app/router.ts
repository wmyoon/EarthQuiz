// Hash routes, so every screen (and later every daily and duel) has a shareable link and works on
// static hosting without server rewrites.
//
//   #/            Home (World)          #/china             Home (China)
//   #/classic/world                     #/classic/china
//   #/classic/world/play  (start a round at once)   #/classic/world/resume  (resume the saved one)
import { useEffect, useState } from 'react';
import { GeoScope } from '../types';

export type Route = { name: 'home'; scope: GeoScope } | { name: 'classic'; scope: GeoScope; start?: 'new' | 'resume' };

const isScope = (value: string | undefined): value is GeoScope => value === 'world' || value === 'china';

export const parseHash = (hash: string): Route => {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'classic' && isScope(parts[1])) {
    const start = parts[2] === 'play' ? 'new' : parts[2] === 'resume' ? 'resume' : undefined;
    return start ? { name: 'classic', scope: parts[1], start } : { name: 'classic', scope: parts[1] };
  }
  if (isScope(parts[0])) return { name: 'home', scope: parts[0] };
  return { name: 'home', scope: 'world' };
};

export const routeHash = (route: Route): string => {
  if (route.name === 'classic') {
    const suffix = route.start === 'new' ? '/play' : route.start === 'resume' ? '/resume' : '';
    return `#/classic/${route.scope}${suffix}`;
  }
  return route.scope === 'world' ? '#/' : `#/${route.scope}`;
};

export const navigate = (route: Route): void => {
  const hash = routeHash(route);
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
};

export const useRoute = (): Route => {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = (): void => {
      setRoute(parseHash(window.location.hash));
      // A new screen starts at the top, and focus moves to its heading (set by the screen).
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
};
