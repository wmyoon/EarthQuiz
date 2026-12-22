// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the logo and the site's name open.
// A cover, not a second menu: today's Daily and the globe, as large as the screen allows, and nothing else to choose.
// The games are on the Games page; no tab is lit here. It never scrolls (WM #1).
import { useEffect, useRef } from 'react';
import { Route } from '../app/router';
import { GeoScope } from '../types';
import { DailyBanner, useFresh } from './DailyBanner';
import { HeroGlobe } from './HeroGlobe';
import { UpdateNotice } from './UpdateNotice';

/** Where the globe faces: Africa and Europe for the world, China for 中国. */
const CENTRE: Record<GeoScope, [number, number]> = { world: [15, 22], china: [104, 33] };

export const Front = ({ scope, onNavigate, focusOnMount = false }: { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean }) => {
  const [tick, again] = useFresh();
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);
  return (
    <main className="app-shell home play front screen-fit">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Home: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <DailyBanner scope={scope} tick={tick} again={again} onNavigate={onNavigate} />
      {/* A picture only: it is hidden from screen readers and takes no focus (HeroGlobe.tsx), and a tap on it does nothing. */}
      <div className="front-stage">
        <UpdateNotice />
        <HeroGlobe centre={CENTRE[scope]} />
      </div>
    </main>
  );
};
