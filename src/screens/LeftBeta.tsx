// The end of Leave the beta (WM, 8 Dec 2026: leaving doesn't let play continue). Shown alone, with no bars
// and no game, once the server has deleted everything. It wipes this device's storage as it opens (after
// every other screen has closed, so none can save again), and Close sends the tab away. Nothing is kept,
// so a later visit starts like any first visit.
import { useEffect, useRef } from 'react';
import { wipeAppStorage } from '../beta/state';

export const LEFT_TEXT = 'Everything has been deleted, on the server and on this device. Thanks for testing Geofusion.';

export const LeftBeta = ({ onClose }: { onClose: () => void }) => {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    wipeAppStorage();
    headingRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className="left-beta">
      <h1 ref={headingRef} tabIndex={-1}>
        You’ve left the beta
      </h1>
      <p>{LEFT_TEXT}</p>
      <button
        type="button"
        className="button primary"
        onClick={() => {
          wipeAppStorage();
          onClose();
        }}
      >
        Close
      </button>
    </main>
  );
};
