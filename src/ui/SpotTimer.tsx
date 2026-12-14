// Name It's countdown (WM, 7 Dec 2026; 10 seconds since 8 Dec): a bar that empties and runs from cool to hot, with the
// seconds beside it. Its own component, ticking on animation frames, so the map never re-renders for it.
// It always takes the same room, running or stopped, so nothing on the page moves.
import { useEffect, useRef, useState } from 'react';

type Props = {
  /** performance.now() when the question appeared. */
  startedAt: number;
  /** Total time, in seconds. */
  seconds: number;
  /** Elapsed ms when the player answered (the bar stops there); null while running. */
  stoppedAfter: number | null;
  /** Called once when time runs out. */
  onExpire: () => void;
};

/** Blue with time to spare, through amber, to red at the end (left: 1 → 0). */
const heat = (left: number): string => `hsl(${Math.round(210 * left ** 1.2)} 75% 45%)`;

export const SpotTimer = ({ startedAt, seconds, stoppedAfter, onExpire }: Props) => {
  const total = seconds * 1000;
  const fill = useRef<HTMLSpanElement | null>(null);
  const [shown, setShown] = useState(seconds);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  useEffect(() => {
    const paint = (elapsed: number): void => {
      const left = Math.min(1, Math.max(0, 1 - elapsed / total)); // a start still to come (the "Ready" beat) shows a full bar
      if (fill.current) {
        fill.current.style.transform = `scaleX(${left})`;
        fill.current.style.background = heat(left);
      }
      setShown(Math.ceil((total - Math.min(total, Math.max(0, elapsed))) / 1000));
    };
    if (stoppedAfter !== null) {
      paint(stoppedAfter);
      return undefined;
    }
    let frame = 0;
    let fired = false;
    const tick = (): void => {
      const elapsed = performance.now() - startedAt;
      paint(elapsed);
      if (elapsed >= total) {
        if (!fired) {
          fired = true;
          expire.current();
        }
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [startedAt, stoppedAfter, total]);

  return (
    <div className="spot-timer">
      <span className="spot-timer-track" aria-hidden="true">
        <span ref={fill} className="spot-timer-fill" />
      </span>
      {/* Read on demand, not announced every second. */}
      <span className="spot-timer-seconds" role="timer" aria-label={`${shown} seconds left`}>
        {shown} s
      </span>
    </div>
  );
};
