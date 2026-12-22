// Top level: one screen per route. Screens share the cached registries and the v3 store.
import { ComponentProps, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type AppType from './App';
import { navigate, Route, routeHash, useRoute } from './app/router';
import { dailyLinkTarget } from './app/dailyLink';
import { usePageTitle } from './app/pageTitle';
import { utcDay } from './engine/daily';
import { SiteBar, TabBar } from './ui/AppShell';
import { useKeyboard } from './ui/keyboard';
import { Home } from './screens/Home';
import { primeSound } from './ui/sound';
import { ErrorBoundary, leaveFor, SaveNote, untilReloaded } from './ui/Recovery';
import { policyOpened } from './beta/policy';
import { betaStatus, LATER_KEY, useBeta, useLeftBeta } from './beta/state';
import { BETA_ON } from './beta/switch';
import { boardsOpen } from './beta/text';
import { LeftBeta } from './screens/LeftBeta';
import { loadDaily, loadDailyProgress, loadSettings, saveSettings } from './store/progress';

// Wake audio on the first tap or key press, so the first answer's sound isn't lost (see ui/sound.ts).
primeSound();
// Mode screens load on demand, so first paint carries only Home (budget: 150 kB). App holds Classic,
// the Daily, Pinpoint and Review, with the map picker and round store they share.
let appModule: typeof import('./App') | null = null;
const loadApp = () =>
  import('./App')
    .then(untilReloaded)
    .then((m) => {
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
// Home, the screen with the globe: its own file, so the page everyone opens on (Games) stays light.
const Front = lazy(() => import('./screens/Front').then(untilReloaded).then((m) => ({ default: m.Front })));
const Learn = lazy(() => import('./screens/Learn').then(untilReloaded).then((m) => ({ default: m.Learn })));
const Passport = lazy(() => import('./screens/Passport').then(untilReloaded).then((m) => ({ default: m.Passport })));
const Characters = lazy(() => import('./screens/Characters').then(untilReloaded).then((m) => ({ default: m.Characters })));
const Bigger = lazy(() => import('./screens/Bigger').then(untilReloaded).then((m) => ({ default: m.Bigger })));
const Silhouette = lazy(() => import('./screens/Silhouette').then(untilReloaded).then((m) => ({ default: m.Silhouette })));
const Flight = lazy(() => import('./screens/Flight').then(untilReloaded).then((m) => ({ default: m.Flight })));
const Results = lazy(() => import('./screens/Results').then(untilReloaded).then((m) => ({ default: m.Results })));
const Settings = lazy(() => import('./screens/Settings').then(untilReloaded).then((m) => ({ default: m.Settings })));
const Choice = lazy(() => import('./screens/Choice').then(untilReloaded).then((m) => ({ default: m.Choice })));
// The beta's join prompt: only on a first launch (or a changed text), so it isn't in the first-paint bundle.
const Welcome = lazy(() => import('./screens/Welcome').then(untilReloaded).then((m) => ({ default: m.Welcome })));
const BetaInfo = lazy(() => import('./screens/BetaInfo').then(untilReloaded).then((m) => ({ default: m.BetaInfo })));
const Boards = lazy(() => import('./screens/Boards').then(untilReloaded).then((m) => ({ default: m.Boards })));
const LeagueScreen = lazy(() => import('./screens/Boards').then(untilReloaded).then((m) => ({ default: m.LeagueScreen })));
const LeagueInvite = lazy(() => import('./screens/Boards').then(untilReloaded).then((m) => ({ default: m.LeagueInvite })));
const ScreenLoading = () => (
  <main className="app-shell screen-loading">
    <p className="card" aria-live="polite">
      Loading…
    </p>
  </main>
);

/**
 * On Games, fetch the round screens once the page has drawn and is idle, so a tap on a game doesn't wait for
 * them. Runs once; a failure here is ignored (the tap loads it again, with recovery). It waited for Home's globe
 * until the globe left the page (22 Dec 2026): the page no longer downloads the globe's shapes at all.
 */
let appPrefetched = false;
const prefetchApp = (): void => {
  if (appPrefetched) return;
  appPrefetched = true;
  const idle = (run: () => void) =>
    'requestIdleCallback' in window ? window.requestIdleCallback(run, { timeout: 4000 }) : globalThis.setTimeout(run, 1500);
  // After two frames have painted the page.
  requestAnimationFrame(() => requestAnimationFrame(() => idle(() => void loadApp().catch(() => undefined))));
};

const DailyIntro = lazy(() => import('./app/DailyIntro').then((m) => ({ default: m.DailyIntro })));

/**
 * How to play comes up before someone's first Daily, however they came to it (WM, 11 Dec 2026), and never
 * over one under way. A link to today's (shared, say) shows it in place of the window that asks "Play now?";
 * a link to a past one still asks, as that window says it won't count.
 */
const needsHowTo = (route: Route): route is Route & { name: 'daily' } =>
  route.name === 'daily' &&
  (route.start === 'new' || (!route.start && route.day === utcDay())) &&
  !loadSettings().dailyHelp &&
  !loadDaily(route.scope, route.day) &&
  !loadDailyProgress(route.scope, route.day);

/** The screen to leave behind that window: the one they were on, if a Daily can be started from it. */
const behindHowTo = (route: Route): Route | null =>
  route.name === 'home' ? { name: 'home', scope: route.scope } : route.name === 'front' || route.name === 'boards' || route.name === 'league' ? route : null;

/** The address to show in place of `current` for this route, or null to leave it. */
const shownAddress = (asked: Route, route: Route, current: string): string | null => {
  // An old link to the Leagues page, now Results: only while the address is still that link's, so a redraw
  // never puts it back over a newer one.
  if (route !== asked) return current.startsWith('#/boards') ? routeHash(route) : null;
  // A replaced date (typo, future, impossible) shows as the day actually being played.
  if (route.name === 'daily') {
    const suffix = route.start === 'new' ? '/play' : route.start === 'resume' ? '/resume' : '';
    return `#/daily/${route.scope}/${route.day}${suffix}`;
  }
  // An old link to the beta test's part of Results, now in Settings.
  if (route.name === 'settings') return current.startsWith('#/results') ? routeHash(route) : null;
  // An old-style #/tables link shows Learn's own address.
  if (route.name === 'learn') return current.startsWith('#/tables') ? routeHash(route) : null;
  // Home's own address after a retired link, so a reload doesn't repeat the note.
  if (route.name === 'home' && route.retired) return route.scope === 'world' ? '#/' : `#/${route.scope}`;
  return null;
};

const Screen = ({ route, first }: { route: Route; first: boolean }) => {

  if (route.name === 'classic') {
    return <App key={`classic:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />;
  }
  if (route.name === 'daily') {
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
  if (route.name === 'settings') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Settings key="settings" onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'beta') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <BetaInfo key="beta" />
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
        <LeagueScreen key={`league:${route.code}:${route.scope}`} scope={route.scope} code={route.code} welcome={route.welcome} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'join') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <LeagueInvite key={`join:${route.code}`} scope={route.scope} code={route.code} onNavigate={navigate} />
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
  if (route.name === 'flight') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Flight key={`flight:${route.scope}`} scope={route.scope} autoStart={route.start} onNavigate={navigate} />
      </Suspense>
    );
  }
  if (route.name === 'review') {
    return <App key={`review:${route.scope}`} mode="review" scope={route.scope} autoStart={route.start} onNavigate={navigate} />;
  }
  if (route.name === 'learn') {
    // Keyed by scope only: choosing another place, or Map / Tables, keeps the screen (and the globe's camera).
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Learn key={`learn:${route.scope}`} scope={route.scope} place={route.place} view={route.view} onNavigate={navigate} />
      </Suspense>
    );
  }
  prefetchApp(); // once per page; safe to call from render
  if (route.name === 'front') {
    return (
      <Suspense fallback={<ScreenLoading />}>
        <Front key={`front:${route.scope}`} scope={route.scope} onNavigate={navigate} focusOnMount={!first} />
      </Suspense>
    );
  }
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

/**
 * Where the tab goes when Not now is chosen on the first question: the app doesn't start (WM, 8 Dec 2026). About says
 * what EarthQuiz is, and its Play button asks again (WM, 15 Dec 2026; Wikipedia before that).
 */
export const NOT_NOW_URL = '/about';
/** Where Close sends the tab, on the last screen after leaving the beta (WM, 10 Dec 2026). */
const LEFT_URL = 'https://www.wikipedia.org';

/** As long as the guard on a new question (App.tsx): past this, a tap is meant for what's now on screen. */
const STRAY_TAP_MS = 350;

/** The second tap of a double tap on the sign-up's last button does nothing to the screen that replaces it. */
const ignoreStrayTaps = (): void => {
  const ignore = (event: Event): void => {
    event.preventDefault();
    event.stopPropagation();
  };
  // Both: a globe or a map answers a press, everything else a click.
  const kinds = ['pointerdown', 'click'];
  for (const kind of kinds) window.addEventListener(kind, ignore, true);
  window.setTimeout(() => {
    for (const kind of kinds) window.removeEventListener(kind, ignore, true);
  }, STRAY_TAP_MS);
};

const Root = () => {
  useKeyboard();
  const asked = useRoute();
  // No Leagues page while the public boards are hidden (WM, 11 Dec 2026): Results' card lists the leagues, so an
  // old link to the page opens Results, under its own address.
  const route = useMemo<Route>(() => (asked.name === 'boards' && !boardsOpen() ? { name: 'results', scope: asked.scope } : asked), [asked]);
  // The address bar shows the screen's own address, set after rendering rather than during it (audit C-10,
  // 13 Dec 2026).
  useLayoutEffect(() => {
    const hash = shownAddress(asked, route, window.location.hash);
    if (hash !== null && hash !== window.location.hash) window.history.replaceState(null, '', hash);
  }, [asked, route]);
  // Move focus to the new screen's heading on navigation, but not on the first load.
  const firstRender = useRef(true);
  useEffect(() => {
    firstRender.current = false;
  }, []);
  const beta = useBeta();
  const status = betaStatus(beta);
  // A switch of account that couldn't be finished at the time (beta/membership.ts): tried again when the app opens, and
  // once a newer data policy has been accepted. Nothing to show: it either works or waits for the next time.
  const leftBehind = status === 'joined' ? beta?.leftBehind : undefined;
  useEffect(() => {
    if (leftBehind) {
      void import('./beta/membership')
        .then((membership) => membership.finishSwitch())
        .catch(() => undefined);
    }
  }, [leftBehind]);
  // Each time the data policy opens (beta/policy.ts): once per opening, however often this effect runs.
  const policyOpen = BETA_ON && route.name === 'beta';
  const policyNoted = useRef(false);
  useEffect(() => {
    if (policyOpen && !policyNoted.current) policyOpened();
    policyNoted.current = policyOpen;
  }, [policyOpen]);
  const [later, setLater] = useState(askedLater);
  const welcomed = useRef(false);
  // The join prompt comes first, over Home, before anything is sent (the detail page can be read meanwhile).
  // Everyone sees it, whichever link they opened (WM, 10 Dec 2026: a link used to join silently); the
  // linked screen appears once they've joined.
  const showWelcome = BETA_ON && route.name !== 'beta' && (status === 'unasked' || (status === 'outdated' && !later));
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
  // Signing up for the first time (WM, 15 Dec 2026: nothing confusing on first entry). A link that starts a game at
  // once loses that part of its address while they're asked, so they arrive at the game's how to play; a Daily's
  // /play already shows its own (needsHowTo). Testers asked again about a changed text keep their link as it was.
  useEffect(() => {
    if (!showWelcome || status !== 'unasked' || !('start' in route) || !route.start) return;
    if (route.name === 'daily' && route.start === 'new') return;
    window.location.replace(routeHash({ ...route, start: undefined }));
  }, [showWelcome, status, route]);
  const signingUp = useRef(false);
  useLayoutEffect(() => {
    if (status === 'joined' && signingUp.current) ignoreStrayTaps();
    signingUp.current = status === 'unasked';
  }, [status]);
  const [howToRead, setHowToRead] = useState(false);
  // Play from a link: the window stays until the address says /play, or the link's own window would show meanwhile.
  const [starting, setStarting] = useState<string | null>(null);
  const waiting = route.name === 'daily' && route.start !== 'new' && starting === routeHash({ ...route, start: 'new' });
  useEffect(() => {
    if (route.name === 'daily' && route.start === 'new') setStarting(null);
  }, [route]);
  const howTo = !showWelcome && route.name === 'daily' && (waiting || (!howToRead && needsHowTo(route))) ? route : null;
  // A ref, so that noting it never redraws: a screen's redraw can put its own address back over a new one.
  const cameFrom = useRef<Route | null>(null);
  useEffect(() => {
    if (!howTo) cameFrom.current = behindHowTo(route);
  }, [howTo, route]);
  const leftBeta = useLeftBeta();
  // A backup brought in on the welcome (WM, 18 Dec 2026): the screen behind it, drawn before, starts again with the progress.
  const [imports, setImports] = useState(0);
  // While the prompt is open, Home is drawn behind it (inert): no game screen runs until it's answered.
  // Likewise how to play, before a first Daily: the screen they came from stays behind it, or Home.
  const shown: Route =
    showWelcome && route.name !== 'home' && route.name !== 'front'
      ? { name: 'home', scope: 'scope' in route ? route.scope : 'world' }
      : howTo
        ? (cameFrom.current ?? { name: 'home', scope: howTo.scope })
        : route;
  // A Daily link shows Home with a dialog (WM, 10 Dec 2026): the bars say Play, as on Home.
  const bars: Route =
    shown.name === 'daily' && !shown.start && ['dialog', 'home'].includes(dailyLinkTarget(shown.scope, shown.day))
      ? { name: 'home', scope: shown.scope }
      : shown;
  // The browser tab is named after the screen the bars name (app/pageTitle.ts).
  usePageTitle(leftBeta ? null : bars);
  // Left the beta: the final screen, and nothing else (no play continues).
  if (leftBeta) return <LeftBeta onClose={() => leaveFor(LEFT_URL)} />;
  return (
    <>
      <div className="beta-behind" inert={showWelcome}>
        <SiteBar route={bars} onNavigate={navigate} />
        <div className="app-frame">
          <SaveNote />
          {/* A screen that fails (e.g. its file was removed by a deploy) never blanks the page; the bars stay. */}
          <ErrorBoundary resetKey={JSON.stringify(shown)}>
            <Screen key={imports} route={shown} first={firstRender.current} />
          </ErrorBoundary>
        </div>
        <TabBar route={bars} />
      </div>
      {howTo ? (
        <Suspense fallback={null}>
          <DailyIntro
            scope={howTo.scope}
            onPlay={() => {
              saveSettings({ dailyHelp: 'seen' });
              setHowToRead(true);
              if (howTo.start === 'new') return;
              const play = routeHash({ ...howTo, start: 'new' });
              setStarting(play);
              window.location.replace(play);
            }}
            onLeave={() => (cameFrom.current ? window.history.back() : window.location.replace(routeHash({ name: 'home', scope: howTo.scope })))}
          />
        </Suspense>
      ) : null}
      {showWelcome ? (
        <Suspense fallback={null}>
          <Welcome
            changed={status === 'outdated'}
            beta={beta}
            invite={route.name === 'join' ? route.code : undefined}
            onNotNow={() => leaveFor(NOT_NOW_URL)}
            onDone={() => undefined}
            onImported={() => setImports((n) => n + 1)}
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
