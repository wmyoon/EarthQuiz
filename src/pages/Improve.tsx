// How to improve (WM, 26 Dec 2026): how to use Learn, and how to get the most from Review, as six questions a player
// might ask. On /about and in the app's About (pages/About.tsx), and at the foot of /how-to-play: one text, so the
// three can't say different things.
//
// No figures and no marks (WM, the same day: "simply say the more you struggle with an answer, the more often it
// appears in review"). What stands behind each sentence is engine/srs.ts: every scored answer in the games named
// here reschedules the place for that kind of question, a low mark sooner than a high one, and an answer with a hint
// is never rated above "good".
import type { ReactNode } from 'react';

export const IMPROVE_HEADING = 'How to improve';
/** Where the section is on /how-to-play. */
export const IMPROVE_ID = 'how-to-improve';

export const improveText: ReactNode = (
  <>
    <h3>How do I get better?</h3>
    <p>
      Look up what you get wrong in Learn, and play Review whenever it appears on the Games page. A little every day works
      better than a lot once a week.
    </p>
    <h3>How do I use Learn?</h3>
    <p>
      Tap a place on the map, or search for it by name or capital, to see its outline, capital, population, area and
      neighbours. Tables lists every capital, and ranks every place by area and by population: tap a heading to sort by
      it.
    </p>
    <h3>How do I look up a place I got wrong?</h3>
    <p>After a round, tap the answer, then “See … in Learn”.</p>
    <h3>What is Review?</h3>
    <p>
      Spaced repetition, built in. Every answer you give in the Daily, Free Practice, Pinpoint, Silhouette and Quick Pick
      sets when that place is asked again. Review asks about the places that are due: it is the first game on the Games
      page whenever there are any.
    </p>
    <h3>How often does a place come back?</h3>
    <p>The more you struggle with a place, the more often it appears in Review.</p>
    <h3>How do I get the most out of Review?</h3>
    <p>
      Play it on the day it appears. Take a hint only when you’re stuck: an answer with a hint never earns the longest
      wait. Each kind of question has its own schedule, so finding a country on the map doesn’t put off the question
      about its capital.
    </p>
  </>
);
