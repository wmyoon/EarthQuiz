// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// A cover, not a second menu: today's Daily and the globe, as large as the screen allows, and nothing else to choose.
// The globe is lit as the Earth is at that moment: day where the sun is up, night where it is down (board P15).
// Once today's Daily is played, the day's five places are marked on it (board P16, without its medals; WM, 23 Dec
// 2026). The games are on the Games page; no tab is lit here. It never scrolls (WM #1).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { loadFacts, peekFacts } from '../data/facts';
import { utcDay } from '../engine/daily';
import { daylightView, subsolar } from '../lib/sun';
import { loadDaily } from '../store/progress';
import { GeoScope, Point } from '../types';
import { DailyBanner, useFresh } from './DailyBanner';
import { marksFor, PLACES_SAYS, viewOfPlaces } from './frontPlaces';
import { HeroGlobe } from './HeroGlobe';
import { UpdateNotice } from './UpdateNotice';

/** 中国's globe faces China, by day or by night. */
const CHINA: [number, number] = [104, 33];
/** The World's is seen from this far north of the equator, as it always was. */
const WORLD_LAT = 22;

/**
 * Where the globe faces as it opens. The World's opens on the daylight, with dusk coming on at its eastern side
 * (src/lib/sun.ts): the old fixed view of Africa and Europe would be all night for half of every day. It then turns
 * all the way round, as before.
 */
const opening = (scope: GeoScope): [number, number] => (scope === 'china' ? CHINA : daylightView(subsolar(new Date()), WORLD_LAT));

/**
 * Where today's played Daily's places are (`places`), or null: before it is finished (a Daily under way would be
 * given away), and when they can't all be marked (frontPlaces.ts, marksFor). `waiting` while the facts that say where
 * they are are on their way. `tick` is the page's own (useFresh): the marks go when the day rolls over.
 */
const usePlaces = (scope: GeoScope, tick: number): { places: Point[] | null; waiting: boolean } => {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ids = useMemo(() => loadDaily(scope, utcDay())?.unitIds.join(' ') ?? '', [scope, tick]);
  const key = ids ? `${scope}:${ids}` : '';
  // The facts are often here already (the Games page reads them): the marks are then in the globe's first picture.
  const atOnce = useMemo(() => {
    const facts = key ? peekFacts(scope) : null;
    return facts ? { of: key, points: marksFor(facts.units, ids.split(' ')) } : null;
  }, [scope, ids, key]);
  const [found, setFound] = useState<{ of: string; points: Point[] | null } | null>(null);
  const [failed, setFailed] = useState('');
  const settled = atOnce ?? (found && found.of === key ? found : null);
  const done = settled !== null;
  // After a download that failed, each sign that the page is in use again (tick) is a reason to try once more.
  const again = !done && failed === key ? tick : 0;
  useEffect(() => {
    if (!key || done) return undefined;
    let alive = true;
    loadFacts(scope)
      .then((facts) => {
        if (alive) setFound({ of: key, points: marksFor(facts.units, ids.split(' ')) });
      })
      .catch(() => {
        if (alive) setFailed(key); // no marks: the globe is whole without them
      });
    return () => {
      alive = false;
    };
  }, [scope, ids, key, done, again]);
  return { places: settled?.points ?? null, waiting: Boolean(key) && !done && failed !== key };
};

export const Front = ({ scope, onNavigate, focusOnMount = false }: { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean }) => {
  const [tick, again] = useFresh();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  const daylight = useMemo(() => opening(scope), [scope]);
  const { places, waiting } = usePlaces(scope, tick);
  // With the places marked, the World's globe turns to where the most of them are in view; 中国's already faces them.
  const centre = useMemo<[number, number]>(() => (places && scope === 'world' ? viewOfPlaces(places, WORLD_LAT) : daylight), [places, scope, daylight]);
  return (
    <main className="app-shell home play front screen-fit">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Home: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <DailyBanner scope={scope} tick={tick} again={again} onNavigate={onNavigate} />
      {/* A picture only: it is hidden from screen readers and takes no focus (HeroGlobe.tsx), and a tap on it does nothing.
          The line under it says what the picture shows, so it is hidden with it. */}
      <div className="front-stage">
        <UpdateNotice />
        <HeroGlobe centre={centre} lit places={places} />
        <p className="hero-caption front-says" aria-hidden="true">
          {/* Empty for the moment it takes to learn where a played Daily's places are, so it never says one thing and then another. */}
          {waiting ? '' : places ? PLACES_SAYS : 'Day and night, as they are right now.'}
        </p>
      </div>
    </main>
  );
};
