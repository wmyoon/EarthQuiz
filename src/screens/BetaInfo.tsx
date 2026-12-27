// The data policy (WM, 10 Dec 2026; rewritten 17 Dec 2026, its words approved by WM): what isn't collected, what never
// leaves the device, what EarthQuiz keeps, what others see, and deleting it all. The full list and the technical
// details are folded.
//
// Every line is a promise, so it has to match what the app and the server do:
// - "never leaves your device": nothing in api/contract.ts carries a level (the player's), XP, skills, stamps or
//   the places someone finds hard. Answers do leave it: to be counted for their places' totals, and the Daily's for a
//   league member. A new field there may make this page untrue.
// - "never which places you read about": a visit names its screens, and nothing else of their addresses (beta/visitRecord.ts).
// - "the full list": beta/kept.ts, which a unit test compares with everything the server stores.
// - "keeps" and "deleted": migrations/, server/rateLimit.ts (the code made from an IP address), scripts/retention.sql
//   and leaving (server/api/membership.ts). The 7 days are Cloudflare's own backup on the free plan; on the paid one, 30.
// A change of words moves TERMS_DATE. A change in what's recorded also raises BETA_TERMS_VERSION.
//
// Impersonal on purpose (WM): "EarthQuiz", never "I", "me" or "we". It says "player name", not "your name", and "the
// passport stamps you earn", not "your passport": each could be taken for the real thing.
//
// Reached from the welcome, the beta update window and Settings, or by its own address. Back (WM, 10 Dec 2026)
// returns to wherever it was opened from, or Games; so does the arrow in the top bar, which has the page's title
// (ui/AppShell.tsx; WM, 17 Dec 2026).
import { useEffect, useRef, useState } from 'react';
import { hashBeforePolicy } from '../app/router';
import { KEPT } from '../beta/kept';
import { TERMS_DATE } from '../beta/state';
import { boardWords } from '../beta/text';
import '../ui/beta.css';

const NOT_COLLECTED = [
  ['No real name, email or password.', 'You choose a player name, like “Amber Heron 27”, only for a league.'],
  ['No cookies,', 'unlike most popular websites.'],
  ['No exact location, contacts or photos.', ''],
  ['Nothing for advertisers.', 'There are no ads, and your data is never sold.'],
] as const;

export const BetaInfo = () => {
  const [back] = useState(hashBeforePolicy);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  const words = boardWords();
  return (
    <main className="app-shell beta-info">
      <h1 className="page-title" tabIndex={-1} ref={headingRef}>
        Data policy
      </h1>
      <div>
        <p className="policy-lead">EarthQuiz never asks who you are.</p>
        <p>
          It’s built to work without knowing. Your level, your skills and the passport stamps you earn never leave your device, and EarthQuiz keeps
          no list of the places you find hard, because it doesn’t need them. Whatever it does keep, you can delete at once.
        </p>
      </div>

      <section aria-labelledby="beta-not">
        <h2 id="beta-not">What’s not collected</h2>
        <ul className="policy-ticks" role="list">
          {NOT_COLLECTED.map(([what, more]) => (
            <li key={what}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span>
                <strong>{what}</strong> {more}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="beta-device">
        <h2 id="beta-device">What never leaves your device</h2>
        <p>
          Only your browser keeps your level and XP, your skills, the passport stamps you earn and your list of places to review. EarthQuiz has no
          copy, so there’s nothing to sell, share or leak.
        </p>
        <p>
          It also means that clearing your browser’s data erases them for good, along with your link to your leagues. Some browsers, such as Safari,
          can do that after 7&nbsp;days without a visit, so export a copy in Settings to be safe.
        </p>
      </section>

      <section aria-labelledby="beta-kept">
        <h2 id="beta-kept">What EarthQuiz keeps</h2>
        <p>
          A score sheet for each game: the name of the game, how it was set up, your score, any hints or skips, and how long it took. Your answers
          aren’t on it, except the Daily’s if you’re in a league.
        </p>
        <p>
          EarthQuiz also records each visit: when you open it, for how long, and which screens you use. Never which places you read about.
        </p>
        <p>It’s all kept under a random ID number, and under your player name once you choose one, to run {words.run}, fix problems and make the games better.</p>
        {/* After the ID number and the player name, which it names (the totals: server/api/totals.ts). */}
        <p>
          Each answer also adds to a total for that place, such as how many players found France on the map. The total isn’t kept under your ID
          number or your player name.
        </p>
        <details>
          <summary>The full list: everything that’s kept</summary>
          <p>Every single item is here, not just the kinds of data. If something isn’t on this list, EarthQuiz doesn’t keep it.</p>
          <ul>
            {KEPT.map(([what, items]) => (
              <li key={what}>
                <strong>{what}:</strong> {items}
              </li>
            ))}
          </ul>
          <p>The records of visits, games, Dailies, help pages and errors, and the feedback and mistakes you send, are deleted after 12&nbsp;months, even if you keep playing.</p>
        </details>
      </section>

      <section aria-labelledby="beta-seen">
        <h2 id="beta-seen">What other players see</h2>
        <p>{words.seen} There’s no need to use your real name.</p>
      </section>

      <section aria-labelledby="beta-leave">
        <h2 id="beta-leave">Delete it all, at once</h2>
        <p>
          Go to Settings → Delete everything. Everything EarthQuiz keeps about you is deleted straight away, and so is your progress on this device.
          There’s no form to fill in. The web host’s automatic backup clears within 7&nbsp;days.
        </p>
        {/* Sooner: the reports site's Delete account (WM's wording, 19 Dec 2026). */}
        <p>
          If you just stop playing, it’s all deleted after 12&nbsp;months. An account that hasn’t been used for 30&nbsp;days, or a duplicate, may
          be deleted sooner. A league you started carries on for its other members.
        </p>
        {/* The totals have no player in them, so there is nothing of one to take out (migrations/0006). */}
        <p>The totals for each place stay: nothing in them says which answers were yours.</p>
      </section>

      <details>
        <summary>Technical details, including IP addresses</summary>
        <p>
          <strong>Where it’s kept:</strong> with Cloudflare, which hosts EarthQuiz, in Western Europe.
        </p>
        <p>
          <strong>How it’s protected:</strong> everything is encrypted on its way there. A secret key on your device connects you to your scores, and
          EarthQuiz never stores the key itself.
        </p>
        <p>
          <strong>Your internet (IP) address:</strong> every website needs this to know where to send the page. EarthQuiz never saves it. It keeps only
          a code made from it, which doesn’t show the address, so that nobody can flood the site. The code is deleted within 3&nbsp;days.
        </p>
        <p>
          <strong>Totals:</strong> each answer is sent with your device’s secret key, so that nobody can flood the totals. The key isn’t kept with
          them.
        </p>
        <p>
          <strong>Counting visits:</strong> Cloudflare counts visits and times how fast pages load, without cookies. Visits are grouped by page,
          country, the site they came from, type of device (phone, tablet or computer), and the browser and operating system, with their versions.
          EarthQuiz counts how many new visitors see the welcome, choose Not now, open this page, or arrive by a league’s invitation or a shared
          result, how many people join or leave, and any errors new visitors meet. None of this is linked to a player.
        </p>
      </details>

      <p className="meta beta-version">Last updated {TERMS_DATE}.</p>
      <p>
        <a className="mini-button" href={back}>
          Back
        </a>
      </p>
    </main>
  );
};
