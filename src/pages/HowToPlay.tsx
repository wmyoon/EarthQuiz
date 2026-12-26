// How to play (/how-to-play): every game's "How to play" window, on one page. The words are the app's own
// (app/howToPlay.tsx, app/DailyRules.tsx), so the two can't say different things.
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DailyRules } from '../app/DailyRules';
import { howCapitalFlight, howCharacters, howClassic, howNameIt, howPinpoint, howReview, howSilhouette, howSizeOff } from '../app/howToPlay';
import { screenTitle } from '../app/pageTitle';
import { parseHash } from '../app/router';
import type { HowTo } from '../ui/StartScreen';
import type { PublicPage } from './render';

/**
 * The app's windows give each step an h2. Here the game's name is the h2, so its steps go one down: in the markup,
 * and in the stylesheet that comes with it (render.tsx).
 */
export const oneDown = (text: string): string => text.replace(/(<\/?|\.how-steps )h2\b/g, '$1h3');

const Steps = ({ how }: { how: HowTo }) => (
  <>
    {/* What the game is for (the app's window has it as its title), then the line on a round. */}
    <p>
      <strong>{how.title}.</strong> {how.lead}
    </p>
    <ol className="how-steps">
      {how.steps.map((step, index) => (
        <li key={index}>
          <h3>{step.title}</h3>
          {typeof step.body === 'string' ? <p>{step.body}</p> : step.body}
        </li>
      ))}
    </ol>
    {how.note ? <p>{how.note}</p> : null}
  </>
);

const TheDaily = () => (
  <>
    <p>The same five questions for everyone, every day. You get one go. A new Daily starts at 00:00 UTC.</p>
    <div dangerouslySetInnerHTML={{ __html: oneDown(renderToStaticMarkup(<DailyRules scope="world" />)) }} />
    <p>China’s Daily has a sixth kind of question, the Chinese name, and asks five of the six each day.</p>
  </>
);

const CapitalFlight = () => (
  <>
    <Steps how={howCapitalFlight('world')} />
    <p>A round is played at one level: Easy, Normal or Hard. China has no Easy level.</p>
  </>
);

/** Each game, in the order Home has them: its address in the app, and how to play it. */
export const GAMES: Array<{ id: string; hash: string; how: ReactNode }> = [
  { id: 'daily', hash: '#/daily/world', how: <TheDaily /> },
  { id: 'classic', hash: '#/classic/world', how: <Steps how={howClassic('world', 5)} /> },
  { id: 'pinpoint', hash: '#/pinpoint/world', how: <Steps how={howPinpoint('world')} /> },
  { id: 'size-off', hash: '#/bigger/world', how: <Steps how={howSizeOff('world')} /> },
  { id: 'name-it', hash: '#/choice/world', how: <Steps how={howNameIt('world')} /> },
  { id: 'silhouette', hash: '#/silhouette/world', how: <Steps how={howSilhouette('world')} /> },
  { id: 'capital-flight', hash: '#/flight/world', how: <CapitalFlight /> },
  { id: 'characters', hash: '#/characters', how: <Steps how={howCharacters()} /> },
  { id: 'review', hash: '#/review/world', how: <Steps how={howReview()} /> },
];

/** A game's name, as the app's top bar has it; the Daily's in full, as the rest of the app writes it. */
const nameOf = (hash: string): string => {
  const route = parseHash(hash);
  return route.name === 'daily' ? `The ${screenTitle(route)}` : screenTitle(route);
};

export const howToPlay: PublicPage = {
  path: 'how-to-play',
  type: 'WebPage',
  title: 'How to play EarthQuiz: the Daily and every game',
  description:
    'How to play each EarthQuiz geography game: the Daily, Free Practice, Pinpoint, Size Off, Quick Pick, Silhouette, Capital Flight, Characters and Review.',
  name: 'How to play',
  group: 'EarthQuiz',
  heading: 'How to play EarthQuiz',
  body: (
    <>
      <p className="page-lead">EarthQuiz is a daily geography quiz and a set of short games. Here’s how each one works.</p>
      <nav aria-label="Games" className="page-jumps">
        {GAMES.map(({ id, hash }) => (
          <a key={id} href={`#${id}`}>
            {nameOf(hash)}
          </a>
        ))}
      </nav>
      {GAMES.map(({ id, hash, how }) => (
        <section key={id} id={id} className="page-game" aria-labelledby={`${id}-name`}>
          <h2 id={`${id}-name`}>{nameOf(hash)}</h2>
          {how}
          <p>
            <a className="button primary" href={`/${hash}`}>
              Play {nameOf(hash).replace(/^The /, 'the ')}
            </a>
          </p>
        </section>
      ))}
    </>
  ),
};
