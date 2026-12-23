// How to play each game, for its intro window and its ? (ui/StartScreen). Only how to play: no scoring
// (WM, 13 Dec 2026). The Daily's own is DailyRules.
import { SPOT_SECONDS } from '../engine/choice';
import type { GeoScope } from '../types';
import type { HowTo } from '../ui/StartScreen';
import { Kinds } from './DailyRules';

const place = (scope: GeoScope): string => (scope === 'world' ? 'country' : 'province');

export const howClassic = (scope: GeoScope, questions: number): HowTo => ({
  // Free Play (Classic until 21 Dec 2026) is the Daily's format, as often as you like: say so first (WM, 21 Dec 2026).
  title: 'Practise the Daily',
  lead: `Unlimited rounds in the Daily’s format, for training: ${questions === 6 ? 'six' : 'five'} questions, each about a different ${place(scope)}.`,
  steps: [
    { title: 'Answer one question of each type', body: <Kinds scope={scope} /> },
    { title: 'Type, choose or pin your answer', body: 'Names are picked from a list, numbers are your best estimate, and the pin goes on the map.' },
    { title: 'Stuck? Take the hint', body: 'There is no clock: take as long as you like. Leave a question unanswered, you’ll get a new one when you resume.' },
  ],
});

export const howPinpoint = (scope: GeoScope): HowTo => ({
  lead: `Find each ${place(scope)} on the map.`,
  steps: [
    { title: scope === 'world' ? 'Turn the globe to the place named' : 'Find the place named on the map' },
    { title: 'Drop your pin on it', body: scope === 'world' ? 'Line it up under the crosshair and press Drop pin. Changed your mind? Move the globe before the pin lands. With a mouse, click the place, then press Submit.' : 'Tap the place, then press Submit.' },
  ],
});

export const howReview = (): HowTo => ({
  lead: 'Places you found hard come back, just before you’d forget them.',
  steps: [
    { title: 'Answer each question as in Free Play', body: 'Leave one unanswered, and you’ll get a new one when you resume.' },
    { title: 'What you get right comes back less often' },
    { title: 'A finished Review keeps your day streak' },
  ],
});

export const howNameIt = (scope: GeoScope): HowTo => ({
  lead: 'Name the place filled in on the map, against the clock.',
  steps: [
    { title: `One ${place(scope)} is filled in on the map` },
    { title: 'Pick from four choices' },
    { title: `Be quick: ${SPOT_SECONDS} seconds a question`, body: 'The clock starts when you press Play. A question you leave counts as time’s up.' },
  ],
});

export const howSizeOff = (): HowTo => ({
  lead: 'Two places, one question. How long a chain can you build?',
  steps: [
    { title: 'Which is bigger?', body: 'More people, or the larger area: the question says which.' },
    { title: 'Each correct answer builds your chain' },
    { title: 'Pairs get closer as your chain grows', body: 'Leave a pair unanswered, and a new one is waiting when you come back.' },
  ],
});

export const howSilhouette = (scope: GeoScope): HowTo => ({
  lead: `Name the ${place(scope)} from its outline.`,
  steps: [
    { title: 'Guess the place', body: 'Six guesses for each of five outlines. Leave one unsolved, and you’ll get a new outline when you return; guesses used – stay used.' },
    // The World's distance is rounded (WM, 21 Dec 2026). Nothing here about scoring: no game's window says any.
    {
      title: 'Each wrong guess gives a clue',
      body: scope === 'world' ? 'Roughly how far away it is, and an arrow from your guess towards the mystery outline.' : 'How far away it is, and an arrow from your guess towards the mystery outline.',
    },
    { title: 'A near miss also adds its outline', body: 'If you pick a neighbour, its position will be drawn next to the mystery place.' },
  ],
});

export const howCapitalFlight = (scope: GeoScope): HowTo => ({
  lead: 'You’re given a capital. Which of four capitals is furthest from it?',
  steps: [
    { title: 'Pick the one furthest away', body: scope === 'world' ? 'Distances are as the crow flies, over the globe.' : 'Distances are as the crow flies, between provincial capitals; Hong Kong, Macau and Taipei count as capitals too.' },
    { title: 'Five questions, getting harder', body: `${scope === 'world' ? 'Two easy, two medium, then one hard' : 'Three medium, then two hard'}. Harder questions are worth more.` },
    { title: 'A near miss still scores', body: 'Picked the wrong one? The further it is, the more you keep. Leave a question unanswered, and you’ll get a new one when you come back.' },
  ],
});

export const howCharacters = (): HowTo => ({
  lead: 'Read the Chinese name, then find the place on the map.',
  steps: [
    { title: 'Read the name', body: <p>Easy gives the full name (<span lang="zh-Hans">吉林省</span>); Advanced its one-character short name (<span lang="zh-Hans">吉</span>).</p> },
    { title: 'Tap that place on the map', body: 'You get two tries. Leave before you find it, and you’ll get a new one when you come back.' },
  ],
});
