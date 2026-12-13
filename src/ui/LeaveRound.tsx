// The way out of a round (WM, 13 Dec 2026): the ← in the round's bar. In a round it asks first, the same in
// every game: keep playing, save and leave (the round waits, and its tile on Play says Resume), or quit the
// round. The Daily's one go can't be thrown away, so it has no Quit. On a summary the ← is a plain link.
import { useState } from 'react';
import type { GeoScope } from '../types';
import { closeGlass, GlassDialog } from './GlassDialog';

export type Leave = {
  /** Throws the round away (the caller then is at Play). Null where it can't be (the Daily). */
  onQuit: (() => void) | null;
  /** What leaving means here, under the title. */
  note: string;
};

export const LeaveLink = ({ scope, leave }: { scope: GeoScope; leave?: Leave }) => {
  const [open, setOpen] = useState(false);
  const home = scope === 'world' ? '#/' : '#/china';
  const face = (
    <>
      ←<span className="round-bar-home"> EarthQuiz</span>
    </>
  );
  if (!leave) {
    return (
      <a className="home-link" href={home} aria-label="EarthQuiz: back to Play">
        {face}
      </a>
    );
  }
  return (
    <>
      <button type="button" className="home-link" aria-label="Leave this round" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {face}
      </button>
      {open ? (
        <GlassDialog
          title="Leave this round?"
          className="daily-intro game-intro-dialog leave-dialog"
          onClose={() => setOpen(false)}
          foot={
            <>
              <button type="button" className="button primary" onClick={closeGlass}>
                Keep playing
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  window.location.hash = home;
                }}
              >
                Save and leave
              </button>
              {leave.onQuit ? (
                <button type="button" className="button secondary" onClick={leave.onQuit}>
                  Quit round
                </button>
              ) : null}
            </>
          }
        >
          <p>{leave.note}</p>
        </GlassDialog>
      ) : null}
    </>
  );
};

/** What "Save and leave" means in most games. */
export const LEAVE_NOTE = 'Save and leave keeps your place: the game’s tile on Play will say Resume. Quit round throws this round away.';
