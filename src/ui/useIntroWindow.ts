// The window that says how to play (ui/StartScreen.tsx) in the games that keep their own round (store/savedRuns.ts). It
// stands over a round already drawn behind it: until Play, nothing has begun.
import { useEffect, useRef, useState } from 'react';
import { type SharedRunGame, writeSavedRun } from '../store/savedRuns';

/**
 * `intro`: the window is up. `opened`: the first start has been tried, so no round after that is one ended elsewhere,
 * and Play starts another.
 */
export const useIntroWindow = (game: SharedRunGame) => {
  const [intro, setIntro] = useState(false);
  const [opened, setOpened] = useState(false);
  const introUp = useRef(false);
  introUp.current = intro;
  // Left by some other way with the window still up (the browser's Back): nothing is kept.
  useEffect(
    () => () => {
      if (introUp.current) writeSavedRun(game, null);
    },
    [game],
  );
  return { intro, setIntro, opened, setOpened };
};
