// Before someone's first Daily: how to play (DailyRules), in a see-through window over the screen they came
// from, with one button (WM, 11 Dec 2026). Its clock starts when they press Play. A click anywhere else, in
// the window or out of it, puts it away; so does Escape.
import { useEffect, useId, useLayoutEffect, useRef } from 'react';
import { recordOpen } from '../beta/records';
import type { GeoScope } from '../types';
import { DailyRules } from './DailyRules';
import '../ui/beta.css';

type Props = { scope: GeoScope; onPlay: () => void; onLeave: () => void };

export const DailyIntro = ({ scope, onPlay, onLeave }: Props) => {
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);
  useEffect(() => recordOpen('daily'), []);
  return (
    <dialog
      ref={dialog}
      className="join-overlay daily-intro"
      aria-labelledby={titleId}
      onClose={onLeave}
      onClick={(event) => {
        if (!(event.target as Element).closest('button')) dialog.current?.close();
      }}
    >
      <div className="join-card">
        <div className="daily-intro-text">
          <h2 id={titleId}>How to play</h2>
          <p>
            The same five questions for everyone, every day. <span className="how-once">You get one go.</span>
          </p>
          <DailyRules scope={scope} />
        </div>
        <div className="daily-intro-go">
          <button type="button" className="button primary" onClick={onPlay}>
            Play
          </button>
        </div>
      </div>
    </dialog>
  );
};
