// Top level: one screen per route. Screens share the cached registries and the v3 store.
import { ComponentProps, lazy, Suspense, useEffect, useRef, useState } from 'react';
import type AppType from './App';
import { navigate, Route, useRoute } from './app/router';
import { SiteBar, TabBar } from './ui/AppShell';
import { Home } from './screens/Home';
import { heroShapes } from './screens/HeroGlobe';
import { primeSound } from './ui/sound';
import { ErrorBoundary, SaveNote } from './ui/Recovery';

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
const StudyTables = lazy(() => import('./screens/StudyTables').then((m) => ({ default: m.StudyTables })));
const Silhouette = lazy(() => import('./screens/Silhouette').then((m) => ({ default: m.Silhouette })));
const Results = lazy(() => import('./screens/Results').then((m) => ({ default: m.Results })));
const Choice = lazy(() => import('./screens/Choice').then((m) => ({ default: m.Choice })));
const ScreenLoading = () => (
  <main className="app-shell">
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
    return (
      <App
        key={`daily:${route.scope}:${route.day}`}
        mode="daily"
        day={route.day}
        scope={route.scope}
        autoStart={route.start}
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
  if (route.name === 'learn' && route.view === 'tables') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <StudyTables key={`tables:${route.scope}`} scope={route.scope} focusOnMount={!first} />
      </Suspense>
    );
  }
  if (route.name === 'learn') {
    // Keyed by scope only: choosing another place keeps the globe and its camera.
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Learn key={`learn:${route.scope}`} scope={route.scope} place={route.place} onNavigate={navigate} />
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

const Root = () => {
  const route = useRoute();
  // Move focus to the new screen's heading on navigation, but not on the first load.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, []);
  return (
    <>
      <SiteBar route={route} onNavigate={navigate} />
      <div className="app-frame">
        <SaveNote />
        {/* A screen that fails (e.g. its file was removed by a deploy) never blanks the page; the bars stay. */}
        <ErrorBoundary resetKey={JSON.stringify(route)}>
          <Screen route={route} first={firstRender.current} />
        </ErrorBoundary>
      </div>
      <TabBar route={route} />
    </>
  );
};

export default Root;
