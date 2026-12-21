// How every game starts (WM, 13 Dec 2026). Its intro is the see-through window the Daily's "How to play" uses,
// over the game itself: a line and a few short steps on how to play (no scoring), then Play. Under Play,
// "Skip this screen next time", per game. A game with a setup (Pinpoint, Characters) has it in the window and can be
// skipped too (WM, 19 Dec 2026): it then starts at the setup last played. A ? in the game brings the same window back.
import { ReactNode, useState } from 'react';
import type { HelpPage } from '../api/contract';
import '../app/daily-rules.css';
import { noteRoundStart, recordOpen } from '../beta/records';
import { loadSettings, saveSettings, StartGame } from '../store/progress';
import { closeGlass, GlassDialog } from './GlassDialog';

/** True if this game goes straight in from Play (its box is ticked). */
export const skipsStart = (game: StartGame): boolean => Boolean(loadSettings().skipStart?.[game]);

/** The box under Play. */
export const SkipStart = ({ game }: { game: StartGame }) => {
  const [on, setOn] = useState(() => skipsStart(game));
  return (
    <label className="skip-start">
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => {
          setOn(event.target.checked);
          saveSettings({ skipStart: { [game]: event.target.checked } });
        }}
      />
      Skip this screen next time
    </label>
  );
};

/** How to play a game: one line, then short steps (a heading each, with a line or a picture under it if needed).
 * `title`: the window's own, where it isn't "How to play" (Free Play's: WM, 21 Dec 2026). */
export type HowTo = { title?: string; lead: ReactNode; steps: Array<{ title: ReactNode; body?: ReactNode }> };

export const HowToPlay = ({ how }: { how: HowTo }) => (
  <>
    <p>{how.lead}</p>
    <ol className="how-steps">
      {how.steps.map((step, index) => (
        <li key={index}>
          <h2>{step.title}</h2>
          {typeof step.body === 'string' ? <p>{step.body}</p> : step.body}
        </li>
      ))}
    </ol>
  </>
);

type IntroProps = {
  how: HowTo;
  /** The game whose box goes under Play. */
  skip: StartGame;
  /** A game's setup (difficulty, region), under the steps. */
  setup?: ReactNode;
  /** The one button: "Play" before a round. */
  onPlay: () => void;
  /** Put away without Play: back where they came from. */
  onLeave: () => void;
};

/** The window before a round. */
export const GameIntro = ({ how, skip, setup, onPlay, onLeave }: IntroProps) => (
  <GlassDialog
      title={how.title ?? 'How to play'}
      className="daily-intro game-intro-dialog"
      onClose={onLeave}
      foot={
        <>
          <button
          type="button"
          className="button primary"
          onClick={() => {
            noteRoundStart(); // the round's clock (the beta's records) starts here, not while this was read
            onPlay();
          }}
        >
            Play
          </button>
          <SkipStart game={skip} />
        </>
      }
    >
      <HowToPlay how={how} />
      {setup}
    </GlassDialog>
);

/**
 * The ? in a game (as in Results' leagues card): the same window again, to read and put away. `children` in
 * place of `how` for rules with their own layout (the Daily's).
 */
export const HelpButton = ({ how, help, skip, children }: { how?: HowTo; help: HelpPage; skip?: StartGame; children?: ReactNode }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="help-toggle"
        aria-label="How to play"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          recordOpen(help);
        }}
      >
        ?
      </button>
      {open ? (
        <GlassDialog
          title={how?.title ?? 'How to play'}
          className="daily-intro game-intro-dialog"
          onClose={() => setOpen(false)}
          foot={
            <>
              <button type="button" className="button secondary" onClick={closeGlass}>
                Back to the game
              </button>
              {skip ? <SkipStart game={skip} /> : null}
            </>
          }
        >
          {how ? <HowToPlay how={how} /> : children}
        </GlassDialog>
      ) : null}
    </>
  );
};
