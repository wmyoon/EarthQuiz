// The Daily's clock: a re-render at 00:00 UTC (and on focus) so its screen stays current. (The rollover of
// the old intro screen went with it, WM 10 Dec 2026: the Daily's banner moves to the new Daily by itself.)
import { useEffect, useState } from 'react';
import { msUntilNextDaily } from '../engine/daily';

/** Re-renders the screen at 00:00 UTC and on focus (Daily only). */
export const useDailyClock = (isDaily: boolean): void => {
  const [tick, setClockTick] = useState(0);
  useEffect(() => {
    if (!isDaily) return undefined;
    const bump = (): void => setClockTick((value) => value + 1);
    const id = window.setTimeout(bump, msUntilNextDaily() + 1000);
    window.addEventListener('focus', bump);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('focus', bump);
    };
    // Set again after each tick (the next midnight), not on every render (audit C-07, 13 Dec 2026).
  }, [isDaily, tick]);
};
