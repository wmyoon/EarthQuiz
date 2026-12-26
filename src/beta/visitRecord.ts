// One record for each visit (WM, 23 Dec 2026): when EarthQuiz was opened and for how long, the screens by name, and how
// well it ran. Only for a tester who has joined on the current text: for anyone else nothing is kept or sent.
//
// - A visit is one tab's, from opening EarthQuiz until it has been out of sight for half an hour. A reload carries it
//   on, so it's kept in this tab (sessionStorage) as it goes.
// - Its time is the time on screen, counted as a round's is (records.ts): not in the background or behind a locked phone.
// - It goes with whatever is sent next (or by itself after a minute) when the screen has changed, and as the page goes out
//   of sight. Each time it's the whole visit again, and the server keeps the newest: one row a visit.
// - Never which place, day or league a screen showed, and never the address that led here.
import { useEffect } from 'react';
import type { LoadName, ScreenName, VisitEvent, WayIn } from '../api/contract';
import { VISIT_PROBLEMS_MAX, VISIT_SCREENS_MAX } from '../api/contract';
import { api } from '../api/client';
import type { Route } from '../app/router';
import { hasSaveFailed, loadBeta, loadDaily, loadSettings, MAP_GAMES, mapChoice, onSaveFailure, savingIsStopped, START_GAMES } from '../store/progress';
import { newRunId } from '../store/sharedRun';
import { noteLoad, noteProblem, onNoticed } from './noticed';
import { APP_VERSION, CLOCK_TICK_MS, deviceClass, noteScreenAfterRound, recordNewest, recordPress, sendAsLeaving } from './records';
import { activeBeta, BetaStatus, betaStatus } from './state';

export const VISIT_KEY = 'geofusion-beta-visit';
/** Out of sight for this long: coming back is a new visit. */
export const NEW_VISIT_MS = 30 * 60_000;
/** It isn't worth a request of its own for each screen: it waits this long for something else to go with. */
const SEND_MS = 60_000;
const MAX_SECONDS = 86_400;

/** The visit so far. Times in milliseconds; `last`: when it was last on screen. */
type Visit = {
  id: string;
  at: number;
  last: number;
  ms: number;
  screens: Array<[ScreenName, number]>;
  home?: true;
  via?: WayIn;
  offline?: true;
  loads: Partial<Record<LoadName, number>>;
  problems: Record<string, number>;
};

let visit: Visit | null = null;
/** When its time last began to run; null while the page is out of sight. */
let since: number | null = null;
let screenNow: ScreenName | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;
/** What was last sent as the page left, so that hiding and then closing don't send it twice. */
let sentLeaving = '';

const inSight = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** The screen's name, and nothing more of its address. */
export const screenName = (route: Pick<Route, 'name'>): ScreenName => {
  switch (route.name) {
    case 'front': return 'home';
    case 'home': return 'games';
    case 'choice': return 'nameit';
    case 'dailyHistory': return 'history';
    case 'beta': return 'policy';
    // Read from Settings, and counted with it: a name of its own would be something new to record.
    case 'about': return 'settings';
    case 'join': return 'invitation';
    default: return route.name;
  }
};

// ---- How it was opened --------------------------------------------------------------------------

/**
 * A league's invitation, a shared result (a Daily's own address, not yet played here), or a link on another site, whose
 * address isn't looked at any further. Null for the rest: typed, a bookmark, the Home Screen, a reload.
 */
export const wayIn = (hash: string, referrer: string, origin: string, fresh: boolean, played: (scope: 'world' | 'china', day: string) => boolean): WayIn | null => {
  if (!fresh) return null;
  if (/^#\/join\//.test(hash)) return 'invite';
  const daily = /^#\/daily\/(world|china)\/(\d{4}-\d{2}-\d{2})$/.exec(hash);
  if (daily) return played(daily[1] as 'world' | 'china', daily[2]) ? null : 'shared';
  if (!referrer) return null;
  try {
    const from = new URL(referrer);
    // Not from this site's own pages, nor from the sign-in in front of staging and previews.
    return from.origin === origin || from.hostname.endsWith('.cloudflareaccess.com') ? null : 'link';
  } catch {
    return null;
  }
};

let openedBy: WayIn | null = null;

/**
 * How this page was opened, before the app changes its address (main.tsx). For someone not in the beta, an invitation or
 * a shared result is one more in that day's total, with nothing about them (`countVisit`, server/api/membership.ts).
 */
export const noteWayIn = (): void => {
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  openedBy = wayIn(window.location.hash, document.referrer, window.location.origin, !navigation || navigation.type === 'navigate', (scope, day) => Boolean(loadDaily(scope, day)));
  if ((openedBy === 'invite' || openedBy === 'shared') && betaStatus(loadBeta()) === 'unasked') api.count(openedBy).catch(() => undefined);
};

/** Opened from the Home Screen (or installed): the browser's own bars aren't there. */
const fromHomeScreen = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);

/** 'en', 'zh': never the region that can follow it, which would say the country. */
export const languageOf = (asked: string | undefined): string | undefined => /^[a-z]{2,3}(?=-|$)/.exec((asked ?? '').toLowerCase())?.[0];

// ---- Keeping it, and sending it -----------------------------------------------------------------

const read = (): Visit | null => {
  try {
    const kept = JSON.parse(sessionStorage.getItem(VISIT_KEY) ?? 'null') as Visit | null;
    return kept && typeof kept.id === 'string' && typeof kept.last === 'number' && typeof kept.ms === 'number' && Array.isArray(kept.screens) && kept.loads && kept.problems ? kept : null;
  } catch {
    return null;
  }
};

const keep = (): void => {
  if (!visit || savingIsStopped()) return; // left the beta: nothing is kept
  try {
    sessionStorage.setItem(VISIT_KEY, JSON.stringify(visit));
  } catch {
    // storage full or unavailable: a reload then begins another visit
  }
};

const eventOf = (v: Visit): VisitEvent => {
  const settings = loadSettings();
  const language = languageOf(navigator.language);
  const seconds = (ms: number): number => Math.min(MAX_SECONDS, Math.round(ms / 1000));
  return {
    kind: 'visit',
    at: new Date(v.at).toISOString(),
    visitId: v.id,
    seconds: seconds(v.ms),
    ...(v.home ? { home: true as const } : {}),
    ...(v.via ? { via: v.via } : {}),
    ...(v.offline ? { offline: true as const } : {}),
    ...(language ? { language } : {}),
    screens: v.screens.map(([name, ms]) => [name, seconds(ms)]),
    settings: {
      sound: settings.sound !== 'off',
      miles: settings.measure === 'imperial',
      flat: MAP_GAMES.filter((game) => mapChoice(game) === 'flat'),
      skip: START_GAMES.filter((game) => settings.skipStart?.[game]).map((game) => (game === 'choice' ? 'nameit' : game)),
    },
    ...(Object.keys(v.loads).length ? { loads: v.loads } : {}),
    ...(Object.keys(v.problems).length ? { problems: v.problems } : {}),
    device: deviceClass(),
    appVersion: APP_VERSION,
  };
};

const queue = (): VisitEvent | null => {
  if (!visit || !activeBeta()) return null;
  const event = eventOf(visit);
  recordNewest(event, (e) => e.kind === 'visit' && e.visitId === event.visitId, SEND_MS);
  return event;
};

/** Adds the time since it was last added up, as a round's clock does: a longer gap means the page wasn't running. */
const addUp = (now: number): void => {
  if (!visit || since === null) return;
  const ms = Math.min(Math.max(0, now - since), 2 * CLOCK_TICK_MS);
  since = now;
  visit.last = now;
  visit.ms += ms;
  const screen = visit.screens[visit.screens.length - 1];
  if (screen) screen[1] += ms;
  keep();
};

const enter = (screen: ScreenName): void => {
  if (!visit || visit.screens[visit.screens.length - 1]?.[0] === screen) return;
  visit.screens.push([screen, 0]);
  // A very long visit keeps how it began and how it ended.
  if (visit.screens.length > VISIT_SCREENS_MAX) visit.screens.splice(VISIT_SCREENS_MAX / 2, 1);
};

/** Carries on the visit this tab had a moment ago (a reload), or begins one. */
const begin = (now: number): void => {
  const kept = read();
  visit =
    kept && now - kept.last < NEW_VISIT_MS
      ? kept
      : { id: newRunId(), at: now, last: now, ms: 0, screens: [], ...(fromHomeScreen() ? { home: true as const } : {}), ...(openedBy ? { via: openedBy } : {}), loads: {}, problems: {} };
  openedBy = null; // the way in belongs to the visit it began
  since = inSight() ? now : null;
  if (navigator.onLine === false) visit.offline = true;
};

/** A screen is showing (or the player has just joined on it). */
export const visitScreen = (screen: ScreenName, now = Date.now()): void => {
  const changed = screen !== screenNow;
  screenNow = screen;
  if (changed) noteScreenAfterRound(screen, now);
  if (!activeBeta()) {
    visit = null; // left, or a changed text not accepted yet
    return;
  }
  if (visit) addUp(now);
  else begin(now);
  enter(screen);
  if (changed && screen === 'league') recordPress('league', now);
  keep();
  queue();
};

/** The page has gone out of sight, or is closing: the visit's time stops, and it's sent now, as it may be over. */
export const visitHidden = (now = Date.now()): void => {
  if (!visit || !activeBeta()) return;
  addUp(now);
  since = null;
  const event = queue();
  const text = JSON.stringify(event);
  if (!event || text === sentLeaving) return;
  sentLeaving = text;
  sendAsLeaving(event);
};

/** The page is showing again: the same visit, or a new one after half an hour. */
export const visitShown = (now = Date.now()): void => {
  if (!visit || since !== null || !activeBeta()) return;
  if (now - visit.last < NEW_VISIT_MS) {
    since = now;
    return;
  }
  visit = null;
  begin(now);
  if (screenNow) enter(screenNow);
  keep();
  queue();
};

/** For the unit tests, which have no timer: what the tick does. */
export const tickVisit = (now: number): void => addUp(now);
/** For the unit tests, which share one page. */
export const forgetVisitForTests = (): void => {
  visit = null;
  since = null;
  screenNow = null;
  sentLeaving = '';
};

// Said by the rest of the app (noticed.ts). A problem waits for the visit's next sending: one with sending itself would
// otherwise be tried again at once, for ever.
onNoticed({
  problem: (what) => {
    if (!visit || !activeBeta()) return;
    if (!(what in visit.problems) && Object.keys(visit.problems).length >= VISIT_PROBLEMS_MAX) return;
    visit.problems[what] = (visit.problems[what] ?? 0) + 1;
    keep();
  },
  load: (what, ms) => {
    if (!visit || !activeBeta() || what in visit.loads) return;
    visit.loads[what] = Math.min(3_600_000, Math.max(0, Math.round(ms)));
    keep();
    queue();
  },
});

let installed = false;
const install = (): void => {
  if (installed) return;
  installed = true;
  // How long until the first screen is drawn. Not for a page opened behind another, which isn't drawn until it's seen.
  if (inSight()) requestAnimationFrame(() => requestAnimationFrame(() => noteLoad('app', performance.now())));
  document.addEventListener('visibilitychange', () => (inSight() ? visitShown() : visitHidden()));
  window.addEventListener('pagehide', () => visitHidden());
  window.addEventListener('pageshow', () => {
    if (inSight()) visitShown();
  });
  window.addEventListener('offline', () => {
    if (visit) visit.offline = true;
  });
  if (hasSaveFailed()) noteProblem('save');
  else onSaveFailure(() => noteProblem('save'));
  // The rule that covers the app with "Turn your phone upright" (ui/shell.css).
  const sideways = window.matchMedia('(orientation: landscape) and (max-height: 500px) and (pointer: coarse)');
  const turned = (): void => {
    if (sideways.matches) noteProblem('upright');
  };
  turned();
  sideways.addEventListener?.('change', turned);
  ticker ??= setInterval(() => addUp(Date.now()), CLOCK_TICK_MS);
};

/** The screen on show, for the visit's record (Root.tsx). `status`: a visit begins once the player has joined. */
export const useVisit = (route: Route, status: BetaStatus): void => {
  const screen = screenName(route);
  useEffect(() => {
    visitScreen(screen);
    install();
  }, [screen, status]);
};
