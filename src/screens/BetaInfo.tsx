// The data policy (WM, 10 Dec 2026; first written as "What the beta collects", docs/LEADERBOARD-PLAN.md): what
// is recorded and what isn't, what others see, device storage, how long it's kept, leaving, and who runs it.
// Must match the server: migrations/0001_init.sql, server/rateLimit.ts and scripts/retention.sql.
// Reached from the welcome and from Awards.
import { useEffect, useRef } from 'react';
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
  const back = status === 'unasked' ? 'Back to the welcome' : 'Back to Awards';
  return (
    <main className="app-shell beta-info">
      <h1 className="beta-title" tabIndex={-1} ref={headingRef}>
        Data policy
      </h1>
      <p>EarthQuiz records how you play so I can fix problems and make the games better. There are no ads, and your data is never sold.</p>

      <section aria-labelledby="beta-what">
        <h2 id="beta-what">What’s collected</h2>
        <ul>
          <li>
            <strong>Your games:</strong> what you played, your score, how long it took and when
          </li>
          <li>
            <strong>Your Daily:</strong> when you start, plus your answers and score if you post them
          </li>
          <li>
            <strong>Your player details:</strong> your name, your leagues, when you joined and last played, and any names you report
          </li>
          <li>
            <strong>Technical details:</strong> phone, tablet or computer, the app version, and any errors
          </li>
        </ul>
      </section>

      <section aria-labelledby="beta-seen">
        <h2 id="beta-seen">What others can see</h2>
        <p>
          Your player name and posted Daily scores appear on leaderboards and in your leagues. Pick a made-up name if you’d rather not use your own.
        </p>
      </section>

      <section aria-labelledby="beta-not">
        <h2 id="beta-not">What’s not collected</h2>
        <p>
          Your email, location, contacts or photos. Your passport, level and awards stay on your device. To prevent abuse, a scrambled version of your
          IP address is kept for up to 3 days.
        </p>
      </section>

      <section aria-labelledby="beta-cookies">
        <h2 id="beta-cookies">Cookies and storage</h2>
        <p>
          EarthQuiz doesn’t use cookies. All your progress is stored on your device, along with a key that connects you to your scores. Clearing your
          browser’s data for this site erases both, so your progress is lost and you can’t get back to your scores.
        </p>
      </section>

      <section aria-labelledby="beta-where">
        <h2 id="beta-where">Where it’s kept, and for how long</h2>
        <p>
          With Cloudflare, which hosts EarthQuiz, in Western Europe. Game records are deleted after 12 months. Your name and leagues are deleted after
          12 months without playing.
        </p>
      </section>

      <section aria-labelledby="beta-leave">
        <h2 id="beta-leave">Leaving</h2>
        <p>
          Go to Awards → This beta test → leave the beta test. This deletes your data from the server and your progress on this device. A league you
          started carries on for its other members.
        </p>
      </section>

      <section aria-labelledby="beta-about">
        <h2 id="beta-about">About the beta</h2>
        <p>
          Run by {BETA_RUN_BY}, for adults (18+). The legal basis is that recording is part of the beta you joined, and the legitimate interest of
          improving the app. To see, correct or delete your data, contact me the way you received your invite. You can also complain to your data
          protection authority.
        </p>
      </section>

      <p className="meta beta-version">Last updated {TERMS_DATE}.</p>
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
