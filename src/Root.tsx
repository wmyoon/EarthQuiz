// Top level: one screen per route. Screens share the cached registries and the v3 store.
import { lazy, Suspense, useEffect, useRef } from 'react';
import App from './App';
import { navigate, useRoute } from './app/router';
import { Home } from './screens/Home';
// Mode screens load on demand, so first paint carries only Home and the core round (budget: 150 kB).
const Learn = lazy(() => import('./screens/Learn').then((m) => ({ default: m.Learn })));
const Passport = lazy(() => import('./screens/Passport').then((m) => ({ default: m.Passport })));
const Characters = lazy(() => import('./screens/Characters').then((m) => ({ default: m.Characters })));
const Sprint = lazy(() => import('./screens/Sprint').then((m) => ({ default: m.Sprint })));
const HotCold = lazy(() => import('./screens/HotCold').then((m) => ({ default: m.HotCold })));
const Bigger = lazy(() => import('./screens/Bigger').then((m) => ({ default: m.Bigger })));
const Silhouette = lazy(() => import('./screens/Silhouette').then((m) => ({ default: m.Silhouette })));
const ScreenLoading = () => (
  <main className="app-shell">
    <p className="card" aria-live="polite">
      Loading…
    </p>
  </main>
);

const Root = () => {
  const route = useRoute();
  // Move focus to the new screen's heading on navigation, but not on the first load.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, []);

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
  if (route.name === 'characters') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Characters key="characters" autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'sprint') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Sprint key={`sprint:${route.scope}:${route.region}`} scope={route.scope} region={route.region} autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'hotcold') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <HotCold key={`hotcold:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />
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
    // Keyed by scope only: choosing another place keeps the globe and its camera.
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Learn key={`learn:${route.scope}`} scope={route.scope} place={route.place} onNavigate={navigate} />
      </Suspense>
    );
  }
  return <Home key={route.scope} scope={route.scope} onNavigate={navigate} focusOnMount={!firstRender.current} />;
};

export default Root;
