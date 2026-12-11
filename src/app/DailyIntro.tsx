// Before someone's first Daily: how to play (DailyRules), in a see-through window over the screen they came
// from, with one button (WM, 11 Dec 2026). Its clock starts when they press Play. A click anywhere else, in
// the window or out of it, puts it away; so does Escape.
import { useEffect } from 'react';
import { recordOpen } from '../beta/records';
import type { GeoScope } from '../types';
import { GlassDialog } from '../ui/GlassDialog';
import { DailyRules } from './DailyRules';

type Props = { scope: GeoScope; onPlay: () => void; onLeave: () => void };

export const DailyIntro = ({ scope, onPlay, onLeave }: Props) => {
  useEffect(() => recordOpen('daily'), []);
  return (
    <GlassDialog
      title="How to play"
      className="daily-intro"
      onClose={onLeave}
      foot={
        <button type="button" className="button primary" onClick={onPlay}>
          Play
        </button>
      }
    >
      <p>
        The same five questions for everyone, every day. <span className="how-once">You get one go.</span>
      </p>
      <DailyRules scope={scope} />
    </GlassDialog>
  );
};
