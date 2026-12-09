// "What the beta collects" (docs/LEADERBOARD-PLAN.md, "Detail page"): who runs the beta, what it
// records and what it doesn't, why, where and for how long, leaving, adults only, and the text's version.
// Reached from the welcome screen and from Results.
import { useEffect, useRef } from 'react';
import { BETA_TERMS_VERSION } from '../api/contract';
import { Route } from '../app/router';
import { betaStatus, TERMS_DATE, useBeta } from '../beta/state';
import '../ui/beta.css';

type Props = { onNavigate: (route: Route) => void };

/** Who runs the beta: a name only, no email address (a published address would be scraped). */
export const BETA_RUN_BY = 'WM';

export const BetaInfo = ({ onNavigate }: Props) => {
  const beta = useBeta();
  const status = betaStatus(beta);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  const back = status === 'unasked' ? 'Back to the welcome' : 'Back to Achievements';
  return (
    <main className="app-shell beta-info">
      <h1 className="beta-title" tabIndex={-1} ref={headingRef}>
        What the beta collects
      </h1>

      <section aria-labelledby="beta-who">
        <h2 id="beta-who">Who runs the beta</h2>
        <p>
          {BETA_RUN_BY}, who makes EarthQuiz. To ask about your data, contact me the way you received your invite.
        </p>
      </section>

      <section aria-labelledby="beta-what">
        <h2 id="beta-what">What’s recorded</h2>
        <ul>
          <li>Each round you finish: the game, World or 中国, your score, the number of questions and how long it took.</li>
          <li>Your Daily answers and score, when you post them.</li>
          <li>Your player name (made-up or your own) and the leagues you join.</li>
          <li>Errors the app runs into: the message and the screen, no personal data.</li>
          <li>Your type of device (phone, tablet or computer, from the screen size) and the app version.</li>
          <li>Which version of this text you accepted, and when.</li>
        </ul>
        <h2 id="beta-not">What isn’t</h2>
        <ul aria-labelledby="beta-not">
          <li>Your email address.</li>
          <li>Your location, contacts, photos, or anything from other apps or sites.</li>
          <li>Your IP address (rate limits use a scrambled copy kept in memory only, never stored).</li>
          <li>Advertising ids or fingerprints. Nothing goes to third parties or advertisers.</li>
          <li>Your progress on this device: it is never uploaded.</li>
        </ul>
      </section>

      <section aria-labelledby="beta-why">
        <h2 id="beta-why">Why</h2>
        <p>
          To find bugs and see which games work, so they can be made better. The legal basis is that the records are part of the beta you chose to join,
          and the legitimate interest of improving the app with people who chose to test it.
        </p>
      </section>

      <section aria-labelledby="beta-where">
        <h2 id="beta-where">Where, and for how long</h2>
        <p>
          On EarthQuiz’s own Cloudflare account, in a database in Western Europe. No other company receives it. Everything, error reports included, is
          kept for 12 months from when it was recorded, then deleted automatically.
        </p>
      </section>

      <section aria-labelledby="beta-leave">
        <h2 id="beta-leave">Leaving, and deleting it all</h2>
        <p>
          Achievements → Leave the beta deletes everything at once: your scores, name, leagues and records of play on the server, and all your progress on this
          device, except a note that you left, so a shared link doesn’t sign you up again. Anything else can be asked the way you received your invite.
        </p>
      </section>

      <section aria-labelledby="beta-adults">
        <h2 id="beta-adults">Adults only</h2>
        <p>The beta is for people aged 18 or over.</p>
      </section>

      <p className="meta beta-version">
        Version {BETA_TERMS_VERSION} of this text, {TERMS_DATE}.
      </p>
      <p>
        <a
          href={status === 'unasked' ? '#/' : '#/results/world'}
          onClick={(event) => {
            event.preventDefault();
            onNavigate(status === 'unasked' ? { name: 'home', scope: 'world' } : { name: 'results', scope: 'world' });
          }}
        >
          {back}
        </a>
      </p>
    </main>
  );
};
