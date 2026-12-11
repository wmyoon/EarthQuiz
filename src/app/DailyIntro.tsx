// Before someone's first Daily: how to play (DailyRules), and Play. Its clock starts only then.
import { useEffect, useRef } from 'react';
import { recordOpen } from '../beta/records';
import type { GeoScope } from '../types';
import { useFocused } from '../ui/AppShell';
import { DailyRules } from './DailyRules';

type Props = { scope: GeoScope; onPlay: () => void; onLeave: () => void };

export const DailyIntro = ({ scope, onPlay, onLeave }: Props) => {
  const heading = useRef<HTMLHeadingElement | null>(null);
  useFocused(true);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    recordOpen('daily');
  }, []);
  return (
    <main className="app-shell daily-intro">
      <h1 tabIndex={-1} ref={heading}>
        How to play
      </h1>
      <p>
        The same five questions for everyone, every day. <span className="how-once">You get one go.</span>
      </p>
      <DailyRules scope={scope} />
      <div className="daily-intro-go">
        <button type="button" className="button primary" onClick={onPlay}>
          Play
        </button>
        <button type="button" className="button secondary" onClick={onLeave}>
          Not now
        </button>
      </div>
    </main>
  );
};
