// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// A cover, not a second menu: today's Daily and the globe, as large as the screen allows, and nothing else to choose.
// The globe is lit as the Earth is at that moment: day where the sun is up, night where it is down (board P15).
// The games are on the Games page; no tab is lit here. It never scrolls (WM #1).
import { useEffect, useMemo, useRef } from 'react';
import { Route } from '../app/router';
import { daylightView, subsolar } from '../lib/sun';
import { GeoScope } from '../types';
import { DailyBanner, useFresh } from './DailyBanner';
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

export const Front = ({ scope, onNavigate, focusOnMount = false }: { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean }) => {
  const [tick, again] = useFresh();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  const centre = useMemo(() => opening(scope), [scope]);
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
        <HeroGlobe centre={centre} lit />
        <p className="hero-caption front-says" aria-hidden="true">
          Day and night, as they are right now.
        </p>
      </div>
    </main>
  );
};
