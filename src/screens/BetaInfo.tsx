// The data policy (WM, 10 Dec 2026; first written as "What the beta collects", docs/LEADERBOARD-PLAN.md): what
// is recorded and what isn't, what others see, device storage, how long it's kept, and leaving.
// Must match the server: migrations/0001_init.sql, server/rateLimit.ts and scripts/retention.sql.
// Reached from the welcome, the beta update window and Results, or by its own address. Back (WM, 10 Dec 2026)
// returns to wherever it was opened from, or Home.
import { useEffect, useRef, useState } from 'react';
import { hashBeforePolicy } from '../app/router';
import { TERMS_DATE } from '../beta/state';
import { boardWords } from '../beta/text';
import '../ui/beta.css';

export const BetaInfo = () => {
  const [back] = useState(hashBeforePolicy);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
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
            <strong>Your games:</strong> what you played, your score, how long it took and when, including games you start but don’t finish and how far you got
          </li>
          <li>
            <strong>Your Daily:</strong> when you start, plus your answers and score if you post them
          </li>
          <li>
            <strong>Your player details:</strong> your name, your leagues, when you joined and last played, and any names you report
          </li>
          <li>
            <strong>Help pages:</strong> when you open a help page or this data policy
          </li>
          <li>
            <strong>Technical details:</strong> phone, tablet or computer, the app version, and any errors
          </li>
        </ul>
      </section>

      <section aria-labelledby="beta-ai">
        <h2 id="beta-ai">Who reads it</h2>
        <p>Me, and an AI that runs on my own computer to help me spot problems. The AI isn’t given names.</p>
      </section>

      <section aria-labelledby="beta-seen">
        <h2 id="beta-seen">What others can see</h2>
        <p>
          {boardWords().seen} Pick a made-up name if you’d rather not use your own.
        </p>
      </section>

      <section aria-labelledby="beta-not">
        <h2 id="beta-not">What’s not collected</h2>
        <p>
          Your email, exact location, contacts or photos. Your passport, level and results stay on your device. To prevent abuse, a scrambled version of your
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

      <section aria-labelledby="beta-visits">
        <h2 id="beta-visits">Visitor statistics</h2>
        <p>
          Cloudflare counts visits and measures how fast EarthQuiz loads, without cookies. For every visitor, it sees the site they came from, their
          browser and type of device, and their country. Each day, EarthQuiz also counts how many people who haven’t joined see the welcome window, choose Not now or open this page, with nothing about who they are.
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
          Go to Results → This beta test → Leave the beta test. This deletes your data from the server and your progress on this device. A league you
          started carries on for its other members.
        </p>
      </section>

      <p className="meta beta-version">Last updated {TERMS_DATE}.</p>
      <p>
        <a className="mini-button" href={back}>
          Back
        </a>
      </p>
    </main>
  );
};
