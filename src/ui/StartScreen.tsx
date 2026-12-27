// How every game starts (WM, 13 Dec 2026). Its intro is the see-through window the Daily's "How to play" uses,
// over the game itself: the game's name, what it is for as the window's title, a line on the round and a few short
// steps on how to play (no scoring), then Play. Under Play, "Skip this screen next time", per game. A game with levels
// (Pinpoint, Characters) lists them in the window and can be skipped too (WM, 19 Dec 2026): it then starts at the
// level last played. A ? in the game brings the same window back. Learn opens behind the same window (WM, 26 Dec 2026).
import { ReactNode, useState } from 'react';
import type { HelpPage } from '../api/contract';
import '../app/daily-rules.css';
import { noteRoundStart, recordOpen } from '../beta/records';
import { IntroScreen, loadSettings, saveSettings, StartGame } from '../store/progress';
import { closeGlass, GlassDialog } from './GlassDialog';

/** True if this game goes straight in from Play (its box is ticked). */
export const skipsStart = (game: IntroScreen): boolean => Boolean(loadSettings().skipStart?.[game]);

/** The box under Play. */
export const SkipStart = ({ game }: { game: IntroScreen }) => {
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

/**
 * How to play a game, for someone who has never seen it (WM, 26 Dec 2026). Every window says the same things in the
 * same order:
 * - `game`: the game's name, small, over the title: the game itself is blurred behind the window.
 * - `title`: what the game is for, in a few words. Free Practice's was the first, "Practise the Daily" (WM, 21 Dec 2026).
 * - `lead`: one line on a round: how many questions, and what ends it.
 * - `steps`: what to do, a heading each, with a line or a picture under it only where the heading isn't enough.
 * - `note`: what leaving a question means, apart from the steps: it is a rule to know, not a thing to do.
 */
export type HowTo = { game: string; title: string; lead: ReactNode; steps: Array<{ title: ReactNode; body?: ReactNode }>; note?: string };

/** The window's title: the game's name over what it is for. Both are read out as the window's name. */
const GameTitle = ({ how }: { how: HowTo }) => (
  <>
    <span className="how-game">{how.game}</span> {how.title}
  </>
);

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
    {how.note ? <p className="how-note">{how.note}</p> : null}
  </>
);

type IntroProps = {
  how: HowTo;
  /** The game whose box goes under Play. */
  skip: StartGame;
  /** A game's levels, under the steps (ui/LevelChoice). */
  setup?: ReactNode;
  /** The one button: "Play" before a round. */
  onPlay: () => void;
  /** Put away without Play: back where they came from. */
  onLeave: () => void;
};

/** The window before a round. */
export const GameIntro = ({ how, skip, setup, onPlay, onLeave }: IntroProps) => (
  <GlassDialog
      title={<GameTitle how={how} />}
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
 * The same window over a page that is not a game (Learn; WM, 26 Dec 2026). Its one button puts it away, as a click
 * elsewhere does: nothing begins, so no round's clock starts, and there is nowhere to go back to.
 */
export const PageIntro = ({ how, skip, button, onClose }: { how: HowTo; skip: IntroScreen; button: string; onClose: () => void }) => (
  <GlassDialog
    title={<GameTitle how={how} />}
    className="daily-intro game-intro-dialog"
    onClose={onClose}
    foot={
      <>
        <button type="button" className="button primary" onClick={closeGlass}>
          {button}
        </button>
        <SkipStart game={skip} />
      </>
    }
  >
    <HowToPlay how={how} />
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
          title={how ? <GameTitle how={how} /> : 'How to play'}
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
