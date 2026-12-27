// Hash routes, so every screen (and later every daily and duel) has a shareable link and works on
// static hosting without server rewrites.
//
//   #/            Games (World)         #/china             Games (China)
//   #/home        Home, the globe       #/home/china
//   #/classic/world                     #/classic/china
//   #/classic/world/play  (start a round at once)   #/classic/world/resume  (resume the saved one)
//   #/daily/world/2026-12-01[/play|/resume]           #/daily/world  (today, UTC)
//   #/pinpoint/world/easy/all[/play|/resume]          #/pinpoint/world  (level easy, the whole map)
//   #/bigger/world[/play|/resume]                     Size Off
//   #/silhouette/world[/play|/resume]                 #/flight/world[/play|/resume]  (Capital Flight)
//   #/learn/world[/FRA]                               #/learn/china/CN-GD    #/learn/world/tables (Learn › Tables)
//   #/tables[/world|/china]  (an old-style link)      → #/learn/{scope}/tables
//   #/review/world[/play]                             #/review/china
//   #/characters[/play|/resume]                        (China only)
//   #/passport/world                                  #/passport/china
//   #/choice/world/all[/play|/resume]                  Quick Pick (#/choice/world/europe: one region)
//   #/results/world[/daily|/level|/streak]            Results (opened at the Daily, the level or the streak)
//   #/daily-history/world  (an old link)              → #/results/world/daily
//   #/settings/world                                  Settings (#/results/world/beta, an old link, opens it too)
//   #/beta                                             The data policy
//   #/about/world                                      About EarthQuiz, read from Settings (the site's own page is /about)
//   #/boards/world                                     Boards (beta testers)   #/league/world/K7QX2M  a league (/welcome: just joined)
//   #/join/K7QX2M  (#/join/china/K7QX2M)              An invitation to a league: its name, and Join
import { useEffect, useState } from 'react';
import { DAILY_EPOCH, utcDay } from '../engine/daily';
import { isTier, OPEN_OCEAN, Tier } from '../engine/pinpoint';
import { BETA_ON } from '../beta/switch';
import { GeoScope } from '../types';

export type Start = 'new' | 'resume';
export type ResultsFocus = 'daily' | 'level' | 'streak';
export type Route =
  | { name: 'home'; scope: GeoScope; retired?: string }
  // Home, the screen with the globe (WM, 22 Dec 2026): #/home and #/home/china. 'home' above is the Games page.
  | { name: 'front'; scope: GeoScope }
  | { name: 'classic'; scope: GeoScope; start?: Start }
  | { name: 'daily'; scope: GeoScope; day: string; start?: Start }
  | { name: 'pinpoint'; scope: GeoScope; tier: Tier; region: string; start?: Start }
  | { name: 'learn'; scope: GeoScope; place?: string; view?: 'tables' }
  | { name: 'review'; scope: GeoScope; start?: Start }
  | { name: 'silhouette'; scope: GeoScope; start?: Start }
  | { name: 'bigger'; scope: GeoScope; start?: Start }
  | { name: 'flight'; scope: GeoScope; start?: Start }
  | { name: 'characters'; scope: 'china'; start?: Start }
  | { name: 'passport'; scope: GeoScope }
  | { name: 'results'; scope: GeoScope; focus?: ResultsFocus }
  | { name: 'settings'; scope: GeoScope }
  | { name: 'choice'; scope: GeoScope; region: string; start?: Start }
  | { name: 'beta' }
  | { name: 'about'; scope: GeoScope }
  | { name: 'boards'; scope: GeoScope }
  | { name: 'league'; scope: GeoScope; code: string; welcome?: true }
  | { name: 'join'; scope: GeoScope; code: string };

const parseStart = (value: string | undefined): Start | undefined =>
  value === 'play' ? 'new' : value === 'resume' ? 'resume' : undefined;
const startSuffix = (start: Start | undefined): string => (start === 'new' ? '/play' : start === 'resume' ? '/resume' : '');

/** Earliest playable Daily: the month of previews before Daily #1. */
export const FIRST_DAY = new Date(Date.parse(`${DAILY_EPOCH}T00:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);

/**
 * A real UTC calendar day between FIRST_DAY and today; anything else (typos, 2026-02-31, future dates,
 * 1900) means today. Round-tripping catches dates that Date.parse would roll over (Gate 1, F11).
 */
export const parseDay = (value: string | undefined, today = utcDay()): string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return today;
  const ms = Date.parse(`${value}T00:00:00Z`);
  const real = !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
  return real && value >= FIRST_DAY && value <= today ? value : today;
};

const isScope = (value: string | undefined): value is GeoScope => value === 'world' || value === 'china';

export const parseHash = (hash: string): Route => {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'classic' && isScope(parts[1])) {
    const start = parseStart(parts[2]);
    return start ? { name: 'classic', scope: parts[1], start } : { name: 'classic', scope: parts[1] };
  }
  if (parts[0] === 'daily' && isScope(parts[1])) {
    const hasDay = /^\d{4}-/.test(parts[2] ?? '');
    const day = parseDay(hasDay ? parts[2] : undefined);
    const start = parseStart(hasDay ? parts[3] : parts[2]);
    return start ? { name: 'daily', scope: parts[1], day, start } : { name: 'daily', scope: parts[1], day };
  }
  if (parts[0] === 'pinpoint' && isScope(parts[1])) {
    const tier = isTier(parts[2]) ? parts[2] : 'easy';
    const region = parts[3] && /^[a-z-]+$/.test(parts[3]) && parts[3] !== OPEN_OCEAN ? parts[3] : 'all';
    const start = parseStart(parts[4]);
    return start ? { name: 'pinpoint', scope: parts[1], tier, region, start } : { name: 'pinpoint', scope: parts[1], tier, region };
  }
  if (parts[0] === 'passport' && isScope(parts[1])) return { name: 'passport', scope: parts[1] };
  // With the beta off (src/beta/switch.ts) its screens aren't routes: they fall through to Games.
  if (BETA_ON && parts[0] === 'beta') return { name: 'beta' };
  if (BETA_ON && parts[0] === 'boards') return { name: 'boards', scope: isScope(parts[1]) ? parts[1] : 'world' };
  if (BETA_ON && parts[0] === 'league' && isScope(parts[1]) && /^[A-Z0-9]{6}$/.test(parts[2] ?? '')) {
    return { name: 'league', scope: parts[1], code: parts[2], ...(parts[3] === 'welcome' ? { welcome: true as const } : {}) };
  }
  if (BETA_ON && parts[0] === 'join') {
    // Tidied, as messages can add a full stop. Not a code at all: the Leagues page, where one can be typed.
    const [scope, raw] = isScope(parts[1]) ? [parts[1], parts[2]] : (['world', parts[1]] as const);
    const code = (raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return code.length === 6 ? { name: 'join', scope, code } : { name: 'boards', scope };
  }
  if (parts[0] === 'settings') return { name: 'settings', scope: isScope(parts[1]) ? parts[1] : 'world' };
  if (parts[0] === 'about') return { name: 'about', scope: isScope(parts[1]) ? parts[1] : 'world' };
  // Daily History's calendar is on Results, in the Daily's part (WM, 27 Dec 2026): an old link to the page opens there.
  if (parts[0] === 'daily-history') return { name: 'results', scope: isScope(parts[1]) ? parts[1] : 'world', focus: 'daily' };
  if (parts[0] === 'results' && isScope(parts[1])) {
    // The beta test's part of Results moved to Settings (16 Dec 2026): an old link to it opens there.
    if (parts[2] === 'beta') return { name: 'settings', scope: parts[1] };
    return parts[2] === 'daily' || parts[2] === 'level' || parts[2] === 'streak'
      ? { name: 'results', scope: parts[1], focus: parts[2] }
      : { name: 'results', scope: parts[1] };
  }
  if (parts[0] === 'choice' && isScope(parts[1])) {
    const region = parts[2] && /^[a-z-]+$/.test(parts[2]) && parts[2] !== 'play' ? parts[2] : 'all';
    const start = parseStart(parts[2] === 'play' ? parts[2] : parts[3]);
    return start ? { name: 'choice', scope: parts[1], region, start } : { name: 'choice', scope: parts[1], region };
  }
  if (parts[0] === 'characters') {
    const start = parseStart(parts[1]);
    return start ? { name: 'characters', scope: 'china', start } : { name: 'characters', scope: 'china' };
  }
  // Retired modes (WM, 5 Dec 2026): Hot & Cold was removed, Sprint is parked (tag sprint-parked).
  // Their old links land on Games in the same scope, with a one-time note.
  if (parts[0] === 'sprint' || parts[0] === 'hotcold') {
    return { name: 'home', scope: isScope(parts[1]) ? parts[1] : 'world', retired: parts[0] === 'sprint' ? 'Find them all, fast' : 'Hot & Cold' };
  }
  if (parts[0] === 'bigger' && isScope(parts[1])) {
    const start = parseStart(parts[2]);
    return start ? { name: 'bigger', scope: parts[1], start } : { name: 'bigger', scope: parts[1] };
  }
  if (parts[0] === 'flight' && isScope(parts[1])) {
    const start = parseStart(parts[2]);
    return start ? { name: 'flight', scope: parts[1], start } : { name: 'flight', scope: parts[1] };
  }
  if (parts[0] === 'silhouette' && isScope(parts[1])) {
    const start = parseStart(parts[2]);
    return start ? { name: 'silhouette', scope: parts[1], start } : { name: 'silhouette', scope: parts[1] };
  }
  if (parts[0] === 'review' && isScope(parts[1])) {
    const start = parseStart(parts[2]);
    return start ? { name: 'review', scope: parts[1], start } : { name: 'review', scope: parts[1] };
  }
  // Tables live in Learn (WM, 8 Dec 2026): a bare #/tables link lands there.
  if (parts[0] === 'tables') return { name: 'learn', scope: isScope(parts[1]) ? parts[1] : 'world', view: 'tables' };
  if (parts[0] === 'learn' && isScope(parts[1])) {
    // Learn › Tables (Phase 3b). Lower case, so it can't clash with a place code.
    if (parts[2] === 'tables') return { name: 'learn', scope: parts[1], view: 'tables' };
    const place = parts[2] && /^[A-Z]{3}$|^CN-[A-Z]{2}$/.test(parts[2]) ? parts[2] : undefined;
    return place ? { name: 'learn', scope: parts[1], place } : { name: 'learn', scope: parts[1] };
  }
  if (parts[0] === 'learn' && parts.length === 1) return { name: 'learn', scope: 'world' }; // a bare #/learn
  if (parts[0] === 'home') return { name: 'front', scope: isScope(parts[1]) ? parts[1] : 'world' };
  if (isScope(parts[0])) return { name: 'home', scope: parts[0] };
  return { name: 'home', scope: 'world' };
};

export const routeHash = (route: Route): string => {
  if (route.name === 'classic') return `#/classic/${route.scope}${startSuffix(route.start)}`;
  if (route.name === 'daily') return `#/daily/${route.scope}/${route.day}${startSuffix(route.start)}`;
  if (route.name === 'passport') return `#/passport/${route.scope}`;
  if (route.name === 'beta') return '#/beta';
  if (route.name === 'boards') return `#/boards/${route.scope}`;
  if (route.name === 'league') return `#/league/${route.scope}/${route.code}${route.welcome ? '/welcome' : ''}`;
  if (route.name === 'join') return `#/join/${route.scope === 'world' ? '' : `${route.scope}/`}${route.code}`;
  if (route.name === 'results') return `#/results/${route.scope}${route.focus ? `/${route.focus}` : ''}`;
  if (route.name === 'settings') return `#/settings/${route.scope}`;
  if (route.name === 'about') return `#/about/${route.scope}`;
  if (route.name === 'choice') return `#/choice/${route.scope}/${route.region}${startSuffix(route.start)}`;
  if (route.name === 'characters') return `#/characters${startSuffix(route.start)}`;
  if (route.name === 'bigger') return `#/bigger/${route.scope}${startSuffix(route.start)}`;
  if (route.name === 'flight') return `#/flight/${route.scope}${startSuffix(route.start)}`;
  if (route.name === 'silhouette') return `#/silhouette/${route.scope}${startSuffix(route.start)}`;
  if (route.name === 'review') return `#/review/${route.scope}${startSuffix(route.start)}`;
  if (route.name === 'learn') return `#/learn/${route.scope}${route.view ? `/${route.view}` : route.place ? `/${route.place}` : ''}`;
  if (route.name === 'pinpoint') return `#/pinpoint/${route.scope}/${route.tier}/${route.region}${startSuffix(route.start)}`;
  if (route.name === 'front') return route.scope === 'world' ? '#/home' : `#/home/${route.scope}`;
  return route.scope === 'world' ? '#/' : `#/${route.scope}`;
};

export const navigate = (route: Route): void => {
  const hash = routeHash(route);
  if (window.location.hash !== hash) {
    window.location.hash = hash;
  }
};

/** The address of the screen the data policy was opened from, in this page load; Games' if it was opened directly. */
let beforePolicy = '#/';
export const hashBeforePolicy = (): string => beforePolicy;
/** Likewise the screen Settings was opened from, whatever was read from there since (the data policy, About). */
let beforeSettings: Route | null = null;
export const routeBeforeSettings = (scope: GeoScope): Route => beforeSettings ?? { name: 'home', scope };
/**
 * And where a Daily was opened from: a day picked on Results' calendar leads back to Results, any other to Games.
 * The calendar says which day as it opens it.
 */
let picking: string | null = null;
let pickedDay: string | null = null;
export const pickDaily = (day: string): void => {
  picking = day;
};
export const routeBeforeDaily = (scope: GeoScope): Route => ({ name: pickedDay ? 'results' : 'home', scope });
/** The day picked on the calendar, when the screen just left was its Daily's: Results then opens where it was. */
let leftDaily = false;
export const dayLeft = (): string | null => (leftDaily ? pickedDay : null);

export const useRoute = (): Route => {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = (event: HashChangeEvent): void => {
      const from = new URL(event.oldURL).hash || '#/';
      const left = parseHash(from);
      if (left.name !== 'beta') beforePolicy = from;
      if (left.name !== 'beta' && left.name !== 'settings' && left.name !== 'about') beforeSettings = left;
      if (left.name !== 'daily') pickedDay = picking;
      picking = null;
      leftDaily = left.name === 'daily';
      setRoute(parseHash(window.location.hash));
      // A new screen starts at the top, and focus moves to its heading (set by the screen).
      window.scrollTo({ top: 0 });
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
};
