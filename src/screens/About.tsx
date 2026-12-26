// About EarthQuiz, in the app (WM, 26 Dec 2026): opened from Settings, with the arrow in the top bar leading back to
// it (ui/AppShell.tsx), so that reading it never leaves the app. It used to open the site's own page, /about, which
// has no way back and needs a connection. The words are that page's (pages/About.tsx), the same in both places.
import { useEffect, useRef } from 'react';
import { routeHash } from '../app/router';
import { ABOUT_HEADING, aboutText } from '../pages/About';
import { GeoScope } from '../types';
import '../ui/beta.css';
import './about.css';

export const About = ({ scope }: { scope: GeoScope }) => {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="app-shell beta-info about-info">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        {ABOUT_HEADING}
      </h1>
      <div className="about-text">{aboutText}</div>
      {/* As at the foot of the data policy: the page is long, and the arrow is at its top. */}
      <p>
        <a className="mini-button" href={routeHash({ name: 'settings', scope })}>
          Back
        </a>
      </p>
    </main>
  );
};
