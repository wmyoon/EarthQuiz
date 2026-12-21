// Calls `handler` when the player comes back after the page was hidden for AWAY_MS or more (another app, another
// tab, the screen locked): a question still waiting for its answer is replaced (engine/redeal.ts). Timed by the
// clock, which runs on while a phone sleeps. The listener is added once; the handler used is the latest passed.
import { useEffect, useRef } from 'react';
import { AWAY_MS } from '../engine/redeal';

export const useBackAfterAway = (handler: () => void): void => {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onChange = (): void => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        return;
      }
      const since = hiddenAt;
      hiddenAt = null;
      if (since !== null && Date.now() - since >= AWAY_MS) latest.current();
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
};
