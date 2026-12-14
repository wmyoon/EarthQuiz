// Calls `handler` whenever another tab may have changed this round: a write to the progress store or to a
// shared run (a storage event), or this tab coming back into view. The listeners are added once; the handler
// used is always the latest one passed, so it sees the current round (MNT-1: was App's hand-kept adoptRef).
import { useEffect, useRef } from 'react';
import { STORE_KEY } from '../store/progress';

export const useOnSharedChange = (handler: () => void): void => {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === STORE_KEY || event.key?.startsWith('geofusion-run:')) latest.current();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') latest.current();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
};
