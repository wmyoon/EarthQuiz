// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// A cover, not a second menu: today's Daily and the globe, as large as the screen allows, and nothing else to choose.
// The globe is lit as the Earth is at that moment: day where the sun is up, night where it is down (board P15).
// Once today's Daily is played, the day's five places are marked on it, each in the colour of its answer's band
// (board P16; WM, 23 Dec 2026). The games are on the Games page; no tab is lit here. It never scrolls (WM #1).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { loadFacts, peekFacts } from '../data/facts';
import { utcDay } from '../engine/daily';
import { daylightView, subsolar } from '../lib/sun';
import { loadDaily } from '../store/progress';
import { GeoScope } from '../types';
import { DailyBanner, useFresh } from './DailyBanner';
import { marksFor, PlaceMark, PLACES_SAYS, viewOfPlaces } from './frontPlaces';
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
 * given away), and when they can't all be marked (frontPlaces.ts, marksFor). `played`: today's Daily is finished and
 * its places are kept, so marks are here or may be on their way. `tick` is the page's own (useFresh): the marks go
 * when the day rolls over.
 */
const usePlaces = (scope: GeoScope, tick: number): { places: PlaceMark[] | null; played: boolean } => {
  // The played Daily's places and scores as one line of text, so that nothing below runs again until one of them changes.
  const played = useMemo(() => {
    const daily = loadDaily(scope, utcDay());
    return daily && daily.unitIds.length ? `${daily.unitIds.join(' ')}|${daily.scores.join(' ')}` : '';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, tick]);
  const key = played ? `${scope}:${played}` : '';
  const marks = useMemo(() => {
    const [ids, scores] = played.split('|');
    return (units: Parameters<typeof marksFor>[0]) => marksFor(units, ids.split(' '), (scores ?? '').split(' ').map(Number));
  }, [played]);
  // The facts are often here already (the Games page reads them): the marks are then in the globe's first picture.
  const atOnce = useMemo(() => {
    const facts = key ? peekFacts(scope) : null;
    return facts ? { of: key, points: marks(facts.units) } : null;
  }, [scope, key, marks]);
  const [found, setFound] = useState<{ of: string; points: PlaceMark[] | null } | null>(null);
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
        if (alive) setFound({ of: key, points: marks(facts.units) });
      })
      .catch(() => {
        if (alive) setFailed(key); // no marks: the globe is whole without them
      });
    return () => {
      alive = false;
    };
  }, [scope, key, marks, done, again]);
  return { places: settled?.points ?? null, played: Boolean(key) };
};

export const Front = ({ scope, onNavigate, focusOnMount = false }: { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean }) => {
  const [tick, again] = useFresh();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  const daylight = useMemo(() => opening(scope), [scope]);
  const { places, played } = usePlaces(scope, tick);
  // With the places marked, the World's globe turns to where the most of them are in view; 中国's already faces them.
  const centre = useMemo<[number, number]>(() => (places && scope === 'world' ? viewOfPlaces(places, WORLD_LAT) : daylight), [places, scope, daylight]);
  return (
    <main className="app-shell home play front screen-fit">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Home: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <DailyBanner scope={scope} tick={tick} again={again} onNavigate={onNavigate} />
      {/* A picture only: it is hidden from screen readers and takes no focus (HeroGlobe.tsx), and a tap on it does nothing.
          Nothing is written under it (WM, 23 Dec 2026: a line saying it shows day and night was redundant) until the
          day's places are marked: a line then says what the marks are, and is hidden with the picture. */}
      <div className="front-stage">
        <UpdateNotice />
        <HeroGlobe centre={centre} lit places={places} />
        {played ? (
          <p className="hero-caption front-says" aria-hidden="true">
            {/* Its room is kept, empty, for the moment it takes to learn where the places are, so the globe doesn't move when it comes. */}
            {places ? PLACES_SAYS : ''}
          </p>
        ) : null}
      </div>
    </main>
  );
};
