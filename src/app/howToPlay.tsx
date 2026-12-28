// How to play each game, for its intro window and its ? (ui/StartScreen). Written for someone who has never seen the
// game (WM, 26 Dec 2026): what it is for is the title, then one line on a round, then what to do. Only how to play: no
// scoring (WM, 13 Dec 2026). What leaving a question means is a game's note, under its steps.
// The Daily's own is DailyRules.
import { CHOICE_SIZE, SPOT_SECONDS } from '../engine/choice';
import { ALL_REGIONS, countOf, nameItAim, PINPOINT_ROUND, pinpointAim, placeWord } from '../engine/pinpoint';
import { MAX_GUESSES } from '../engine/silhouette';
import type { GeoScope } from '../types';
import type { HowTo } from '../ui/StartScreen';
import { Kinds } from './DailyRules';

const place = (scope: GeoScope): string => (scope === 'world' ? 'country' : 'province');
/** What leaving costs, in the same words in every note: `what` is on screen when the player goes, `then` its fate. */
const leaving = (what: string, then = 'is replaced by a new one'): string => `If you leave during a round, the ${what} you were on ${then}.`;

export const howClassic = (scope: GeoScope, questions: number): HowTo => ({
  game: 'Free Practice',
  // Free Practice (Free Play until 26 Dec 2026, Classic until 21 Dec) is the Daily's format, as often as you like: say so first (WM, 21 Dec 2026).
  title: 'Practise the Daily',
  lead: `Unlimited rounds in the Daily’s format, for training: ${questions === 6 ? 'six' : 'five'} questions, each about a different ${place(scope)}.`,
  steps: [
    { title: 'Answer one question of each type', body: <Kinds scope={scope} /> },
    { title: 'Choose, estimate or pin your answer', body: 'Pick names from a list, estimate numbers, and pin places on the map.' },
    { title: 'Stuck? Take the hint', body: 'Or take your time: there is no clock.' },
  ],
  note: leaving('question'),
});

/**
 * Where a round's pins go, and how one is dropped there: the World's globe gives way to the flat map on a device that
 * can't draw it, with reduced motion, or by the player's choice; a touch screen has the globe's crosshair, a mouse clicks.
 */
export type PinWith = { map: 'globe' | 'flat'; pin: 'crosshair' | 'tap' | 'click' };

/**
 * `places`: how many the round asks (a small region has fewer than five). `on`: the map in use and how a pin is dropped
 * on it, where that is known (the app); the public page speaks of the globe, and of a finger and a mouse.
 */
export const howPinpoint = (scope: GeoScope, region: string = ALL_REGIONS, places: number = PINPOINT_ROUND, on?: PinWith): HowTo => {
  const word = placeWord(scope, region);
  // China has one map, a flat one.
  const flat = scope === 'china' || on?.map === 'flat';
  const crosshair = `Turn the globe until the ${word} is under the crosshair, then press Drop pin.`;
  const press = (verb: 'Tap' | 'Click'): string => `${verb} the ${word} on the ${flat ? 'map' : 'globe'}, then press Submit.`;
  return {
    game: 'Pinpoint',
    title: pinpointAim(scope, region, flat),
    lead: `${countOf(places, scope, region)}, one at a time.`,
    steps: [
      { title: `You’re given the name of a ${word}` },
      {
        title: 'Drop your pin on it',
        body: on
          ? on.pin === 'crosshair' && !flat
            ? crosshair
            : press(on.pin === 'click' ? 'Click' : 'Tap')
          : flat
            ? press('Tap')
            : // (The public page has the room to say how a pin is taken back; the window, with its levels, hasn't.)
              `${crosshair} Changed your mind? Move the globe before the pin lands. With a mouse, click the ${word}, then press Submit.`,
      },
    ],
    note: leaving('place'),
  };
};

export const howReview = (): HowTo => ({
  game: 'Review',
  title: 'Revisit places you found hard',
  lead: 'They come back just before you’d forget them.',
  steps: [
    { title: 'Answer each question as in Free Practice' },
    { title: 'What you get right comes back less often' },
    { title: 'A finished Review keeps your day streak' },
  ],
  note: leaving('question'),
});

/**
 * `questions`: how many the round asks (a region has fewer than the whole map's). The whole World has three
 * difficulties, and its Easy has no clock (WM, 28 Dec 2026): its window says which have one, and a question left
 * counts as a miss, which is true of all three. China, and a round of one region, are always against the clock.
 */
export const howNameIt = (scope: GeoScope, region: string = ALL_REGIONS, questions: number = CHOICE_SIZE[scope]): HowTo => {
  const difficulties = scope === 'world' && region === ALL_REGIONS;
  return {
    game: 'Quick Pick',
    title: nameItAim(scope, region),
    lead: `${countOf(questions, scope, region)} a round${difficulties ? '' : ', against the clock'}.`,
    steps: [
      { title: `One ${placeWord(scope, region)} is filled in on the map` },
      // 中国's four names are in Chinese alone (WM, 26 Dec 2026): the window says so before the clock starts.
      { title: scope === 'china' ? 'Pick its name, in Chinese, from four choices' : 'Pick its name from four choices' },
      difficulties
        ? { title: 'Normal and Hard are against the clock', body: `${SPOT_SECONDS} seconds a question. The clock starts when you press Play.` }
        : { title: `Be quick: ${SPOT_SECONDS} seconds a question`, body: 'The clock starts when you press Play.' },
    ],
    note: leaving('question', difficulties ? 'counts as a miss' : 'counts as time’s up'),
  };
};

export const howSizeOff = (scope: GeoScope): HowTo => ({
  game: 'Size Off',
  title: `Pick the bigger ${place(scope)}`,
  lead: 'A round lasts until your first wrong answer.',
  steps: [
    { title: 'Which is bigger?', body: 'More people, or the larger area: the question says which.' },
    { title: 'Each correct answer builds your chain' },
    { title: 'Pairs get closer in size as your chain grows' },
  ],
  note: leaving('pair'),
});

export const howSilhouette = (scope: GeoScope): HowTo => ({
  game: 'Silhouette',
  title: `Name ${scope === 'world' ? 'countries' : 'provinces'} by outline`,
  lead: `Five outlines, ${MAX_GUESSES === 6 ? 'six' : MAX_GUESSES} guesses for each.`,
  steps: [
    { title: `Guess the ${place(scope)}` },
    // The World's distance is rounded (WM, 21 Dec 2026). Nothing here about scoring: no game's window says any.
    { title: 'Each wrong guess gives a clue', body: `${scope === 'world' ? 'Roughly how' : 'How'} far your guess is from the answer, and an arrow pointing towards it.` },
    { title: 'If you guess a neighbour, it is drawn beside the outline' },
  ],
  note: leaving('outline', 'is replaced by a new one; guesses used stay used'),
});

/**
 * Short, so that the levels under it are in view on the smallest phones (WM, 26 Dec 2026: a level is chosen for all
 * five questions, where a game went from easy to hard). The levels are not in the steps: they are listed under them,
 * as in every game that has any. Nothing here about scoring, as in every other game: "A near miss still scores" was
 * the third step until WM took it out (26 Dec 2026). At Easy, where a new player starts, the second furthest scores
 * nothing in a third of the questions and never more than 2 of 20. What a wrong pick scores is told with a result,
 * in "How scoring works".
 */
export const howCapitalFlight = (scope: GeoScope): HowTo => ({
  game: 'Capital Flight',
  title: 'Pick the furthest capital',
  lead: 'Five questions a round.',
  steps: [
    { title: 'You’re given a capital, and four others' },
    {
      title: 'Pick the one furthest away',
      body:
        scope === 'world'
          ? 'Distances are as the crow flies, over the globe.'
          : 'Distances are as the crow flies, between provincial capitals; Hong Kong, Macau and Taipei count as capitals too.',
    },
    // What asking costs is told with a result, in "How scoring works", as every game's scoring is (WM, 28 Dec 2026).
    { title: 'The globe is hidden until you ask for it' },
  ],
  note: leaving('question'),
});

/**
 * Learn's window (WM, 26 Dec 2026: "a much shorter, punchier version ... similar to the 'how to play' for the mini
 * games"). Learn has no round, so the line under the title says what a place's page holds. The longer account is How
 * to improve, on About (pages/Improve.tsx).
 */
export const howLearn = (scope: GeoScope): HowTo => ({
  game: 'Learn',
  title: `Look up any ${place(scope)}`,
  lead: 'Its outline, capital, population, area and neighbours.',
  steps: [{ title: 'Tap a place on the map' }, { title: 'Or search by name or capital' }, { title: 'Tables lists every capital, area and population' }],
});

export const howCharacters = (): HowTo => ({
  game: 'Characters',
  title: 'Read place names in Chinese',
  lead: 'Ten places a round, each named in Chinese characters.',
  steps: [{ title: 'Read the name' }, { title: 'Tap that place on the map', body: 'You get two tries.' }],
  note: leaving('place'),
});
