// The end of Leave the beta (WM, 8 Dec 2026: leaving doesn't let play continue). Shown alone, with no bars
// and no game, once the server has deleted everything. It wipes this device's storage as it opens (after
// every other screen has closed, so none can save again), keeping only the note that this device left
// (so a shared link asks before joining), and Close sends the tab away.
import { useEffect, useRef } from 'react';
import { wipeAfterLeaving } from '../beta/state';

export const LEFT_TEXT = 'Everything has been deleted, on the server and on this device. Thanks for testing EarthQuiz.';

export const LeftBeta = ({ onClose }: { onClose: () => void }) => {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useEffect(() => {
    wipeAfterLeaving();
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
          wipeAfterLeaving();
          onClose();
        }}
      >
        Close
      </button>
    </main>
  );
};
