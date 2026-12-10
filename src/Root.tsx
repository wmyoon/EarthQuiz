// Top level: one screen per route. Screens share the cached registries and the v3 store.
import { ComponentProps, lazy, Suspense, useEffect, useRef, useState } from 'react';
import type AppType from './App';
import { navigate, Route, routeHash, useRoute } from './app/router';
import { dailyLinkTarget } from './app/dailyLink';
import { SiteBar, TabBar } from './ui/AppShell';
import { Home } from './screens/Home';
import { heroShapes } from './screens/HeroGlobe';
import { primeSound } from './ui/sound';
import { ErrorBoundary, SaveNote } from './ui/Recovery';
import { betaStatus, hasLeftMarker, LATER_KEY, useBeta, useLeftBeta } from './beta/state';
import { BETA_ON } from './beta/switch';
import { LeftBeta } from './screens/LeftBeta';
import { loadBeta } from './store/progress';

// Wake audio on the first tap or key press, so the first answer's sound isn't lost (see ui/sound.ts).
primeSound();
// Mode screens load on demand, so first paint carries only Home (budget: 150 kB). App holds Classic,
// the Daily, Pinpoint and Review, with the map picker and round store they share.
let appModule: typeof import('./App') | null = null;
const loadApp = () =>
  import('./App').then((m) => {
    appModule = m;
    return m;
  });
const LazyApp = lazy(loadApp);
/**
 * Once its file is here (prefetched from Home), App renders at once, with no Loading… flash. The
 * boundary lives in here, not in Screen: a Suspense shared with the next screen would keep App mounted
 * but hidden while that screen loads, so its effects (e.g. the in-round flag) wouldn't clean up.
 */
const App = (props: ComponentProps<typeof AppType>) => {
  const [Loaded] = useState(() => appModule?.default ?? null); // fixed at mount, so App is never remounted
  return Loaded ? (
    <Loaded {...props} />
  ) : (
    <Suspense fallback={<ScreenLoading />}>
      <LazyApp {...props} />
    </Suspense>
  );
};
const Learn = lazy(() => import('./screens/Learn').then((m) => ({ default: m.Learn })));
const Passport = lazy(() => import('./screens/Passport').then((m) => ({ default: m.Passport })));
const Characters = lazy(() => import('./screens/Characters').then((m) => ({ default: m.Characters })));
const Bigger = lazy(() => import('./screens/Bigger').then((m) => ({ default: m.Bigger })));
const Silhouette = lazy(() => import('./screens/Silhouette').then((m) => ({ default: m.Silhouette })));
const Results = lazy(() => import('./screens/Results').then((m) => ({ default: m.Results })));
const Choice = lazy(() => import('./screens/Choice').then((m) => ({ default: m.Choice })));
// The beta's join prompt: only on a first launch (or a changed text), so it isn't in the first-paint bundle.
const Welcome = lazy(() => import('./screens/Welcome').then((m) => ({ default: m.Welcome })));
const BetaInfo = lazy(() => import('./screens/BetaInfo').then((m) => ({ default: m.BetaInfo })));
const Boards = lazy(() => import('./screens/Boards').then((m) => ({ default: m.Boards })));
const LeagueScreen = lazy(() => import('./screens/Boards').then((m) => ({ default: m.LeagueScreen })));
const ScreenLoading = () => (
  <main className="app-shell screen-loading">
    <p className="card" aria-live="polite">
      Loading…
    </p>
  </main>
);

/**
 * On Home, fetch the round screens once the globe has drawn and the page is idle, so a tap on Play
 * doesn't wait for them. Runs once; a failure here is ignored (the tap loads it again, with recovery).
 */
let appPrefetched = false;
const prefetchApp = (): void => {
  if (appPrefetched) return;
  appPrefetched = true;
  const idle = (run: () => void) =>
    'requestIdleCallback' in window ? window.requestIdleCallback(run, { timeout: 4000 }) : globalThis.setTimeout(run, 1500);
  // After the globe's outline arrives and two frames have painted it.
  void heroShapes()
    .catch(() => undefined)
    .then(() => requestAnimationFrame(() => requestAnimationFrame(() => idle(() => void loadApp().catch(() => undefined)))));
};

const Screen = ({ route, first }: { route: Route; first: boolean }) => {

  if (route.name === 'classic') {
    return <App key={`classic:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />;
  }
  if (route.name === 'daily') {
    // A replaced date (typo, future, impossible) shows as the day actually being played.
    const canonical = `#/daily/${route.scope}/${route.day}`;
    const suffix = route.start === 'new' ? '/play' : route.start === 'resume' ? '/resume' : '';
    if (window.location.hash !== canonical + suffix) window.history.replaceState(null, '', canonical + suffix);
    // No /play or /resume (a link, a bookmark, a refresh): no full-screen intro any more (WM, 10 Dec 2026).
    const target = route.start ? null : dailyLinkTarget(route.scope, route.day);
    if (target === 'dialog' || target === 'home') {
      prefetchApp();
      return (
        <Home
          key={route.scope}
          scope={route.scope}
          onNavigate={navigate}
          focusOnMount={!first}
          dailyLink={target === 'dialog' ? route.day : undefined}
        />
      );
    }
    return (
      <App
        key={`daily:${route.scope}:${route.day}`}
        mode="daily"
        day={route.day}
        scope={route.scope}
        autoStart={route.start ?? (target === 'resume' ? 'resume' : undefined)}
        onNavigate={navigate}
      />
    );
  }
  if (route.name === 'pinpoint') {
    return (
      <App
        key={`pinpoint:${route.scope}:${route.tier}:${route.region}`}
        mode="pinpoint"
        tier={route.tier}
        region={route.region}
        scope={route.scope}
        autoStart={route.start}
        onNavigate={navigate}
      />
    );
  }
  if (route.name === 'passport') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Passport key={`passport:${route.scope}`} scope={route.scope} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'results') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Results key={`results:${route.scope}:${route.focus ?? ''}`} scope={route.scope} focus={route.focus} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'beta') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <BetaInfo key="beta" onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'boards') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Boards key={`boards:${route.scope}`} scope={route.scope} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'league') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <LeagueScreen key={`league:${route.code}:${route.scope}`} scope={route.scope} code={route.code} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'characters') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Characters key="characters" autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'bigger') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Bigger key={`bigger:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'choice') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Choice key={`choice:${route.scope}:${route.region}`} scope={route.scope} region={route.region} autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'silhouette') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Silhouette key={`silhouette:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'review') {
    return <App key={`review:${route.scope}`} mode="review" scope={route.scope} autoStart={route.start} onNavigate={navigate} />;
  }
  if (route.name === 'learn') {
    // An old-style #/tables link shows Learn's own address.
    if (window.location.hash.startsWith('#/tables')) window.history.replaceState(null, '', routeHash(route));
    // Keyed by scope only: choosing another place, or Map / Tables, keeps the screen (and the globe's camera).
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Learn key={`learn:${route.scope}`} scope={route.scope} place={route.place} view={route.view} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.retired) {
    // Show Home's own address, so a reload doesn't repeat the note.
    window.history.replaceState(null, '', route.scope === 'world' ? '#/' : `#/${route.scope}`);
  }
  prefetchApp(); // once per page; safe to call from render
  return <Home key={route.scope} scope={route.scope} retired={route.retired} onNavigate={navigate} focusOnMount={!first} />;
};

/** Asked again about a changed beta text, and chose Not now: not again in this visit (nothing is sent meanwhile). */
const askedLater = (): boolean => {
  try {
    return sessionStorage.getItem(LATER_KEY) === '1';
  } catch {
    return false;
  }
};

/** A one-off note about the beta (e.g. it isn't open yet), above the screen until dismissed. */
const BetaNote = ({ note, onDismiss }: { note: string; onDismiss: () => void }) => (
  <div className="notice save-note" role="status">
    <span>{note}</span>{' '}
    <button type="button" className="text-button" onClick={onDismiss}>
      Dismiss
    </button>
  </div>
);

/** Where the tab goes when Not now is chosen on the first question: the app doesn't start (WM, 8 Dec 2026). */
export const NOT_NOW_URL = 'https://www.google.com';

/** Any screen but Home and the beta's own detail page: opening one of these first joins the beta. */
const isDeepLink = (route: Route): boolean => route.name !== 'home' && route.name !== 'beta';

const Root = () => {
  const route = useRoute();
  // Move focus to the new screen's heading on navigation, but not on the first load.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, []);
  const beta = useBeta();
  const status = betaStatus(beta);
  // WM's decision, 8 Dec 2026: opening Geofusion first from a link to a screen other than Home joins
  // the beta silently, with a made-up name, and shows that screen. If the server can't be reached, the
  // same join is tried on the next start (status `pending`); nothing else is sent meanwhile.
  // A device that left the beta before is asked instead (WM, 8 Dec 2026).
  const [joiningFromLink] = useState(() => BETA_ON && isDeepLink(route) && loadBeta() === undefined && !hasLeftMarker());
  useEffect(() => {
    // Loaded only when needed (the made-up names stay out of the first-paint bundle).
    if (BETA_ON && (joiningFromLink || betaStatus(loadBeta()) === 'pending')) {
      void import('./beta/membership').then((m) => m.joinFromLink()).catch(() => undefined);
    }
  }, [joiningFromLink]);
  const [later, setLater] = useState(askedLater);
  const [betaNote, setBetaNote] = useState('');
  const welcomed = useRef(false);
  // The join prompt comes first, over Home, before anything is sent (the detail page can be read meanwhile).
  const showWelcome =
    BETA_ON &&
    route.name !== 'beta' && ((status === 'unasked' && !joiningFromLink) || (status === 'outdated' && !later));
  useEffect(() => {
    if (showWelcome) {
      welcomed.current = true;
      return;
    }
    // Just answered the prompt: focus moves to the screen behind it.
    if (welcomed.current) {
      welcomed.current = false;
      requestAnimationFrame(() => {
        const heading = document.querySelector<HTMLElement>('main h1, main h2');
        if (!heading) return;
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      });
    }
  }, [showWelcome]);
  // Left the beta: the final screen, and nothing else (no play continues).
  const leftBeta = useLeftBeta();
  if (leftBeta) return <LeftBeta onClose={() => window.location.replace(NOT_NOW_URL)} />;
  // While the prompt is open, Home is drawn behind it (inert): no game screen runs until it's answered.
  const shown: Route = showWelcome && route.name !== 'home' ? { name: 'home', scope: 'scope' in route ? route.scope : 'world' } : route;
  // A Daily link shows Home with a dialog (WM, 10 Dec 2026): the bars say Play, as on Home.
  const bars: Route =
    shown.name === 'daily' && !shown.start && ['dialog', 'home'].includes(dailyLinkTarget(shown.scope, shown.day))
      ? { name: 'home', scope: shown.scope }
      : shown;
  return (
    <>
      <div className="beta-behind" inert={showWelcome}>
        <SiteBar route={bars} onNavigate={navigate} />
        <div className="app-frame">
          <SaveNote />
          {betaNote ? <BetaNote note={betaNote} onDismiss={() => setBetaNote('')} /> : null}
          {/* A screen that fails (e.g. its file was removed by a deploy) never blanks the page; the bars stay. */}
          <ErrorBoundary resetKey={JSON.stringify(shown)}>
            <Screen route={shown} first={firstRender.current} />
          </ErrorBoundary>
        </div>
        <TabBar route={bars} />
      </div>
      {showWelcome ? (
        <Suspense fallback={null}>
          <Welcome
            changed={status === 'outdated'}
            beta={beta}
            onNotNow={() => window.location.replace(NOT_NOW_URL)}
            onDone={(note) => setBetaNote(note ?? '')}
            onLater={() => {
              try {
                sessionStorage.setItem(LATER_KEY, '1');
              } catch {
                // asked again on the next screen
              }
              setLater(true);
            }}
          />
        </Suspense>
      ) : null}
    </>
  );
};

export default Root;
