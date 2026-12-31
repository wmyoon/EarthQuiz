// A game's difficulties, in a window over the Games page (WM, 28 Dec 2026): opened by the difficulty on the game's
// row, so that it can be changed before playing, also by someone who has ticked "Skip this screen next time" in the
// game's own window and never sees it. The game's name, "Difficulty", then each one with what it asks, as that window
// lists them (ui/LevelChoice); and one button, "Done". A press on one is kept at once, and the row behind says it. No
// game and no map is loaded for it.
//
// Pinpoint's has its region under the list (WM, 30 Dec 2026): the window is then "Difficulty and region", and the
// difficulties are the region's own. The Passport opens the same list for one of its regions, beside that region's Play.
import type { ReactNode } from 'react';
import { DIFFICULTY, type DifficultyGame, type DifficultyOption, difficultiesOf } from '../engine/difficulty';
import type { GeoScope } from '../types';
import { closeGlass, GlassDialog } from '../ui/GlassDialog';
import { LevelChoice } from '../ui/LevelChoice';

type Props = {
  game: DifficultyGame;
  /** The game's name, over the window's title. */
  name: string;
  scope: GeoScope;
  /** The code of the one it is at. */
  value: string;
  onChange: (code: string) => void;
  onClose: () => void;
  /** The difficulties listed, where they are not the game's on the whole map: Pinpoint's in one region. */
  options?: DifficultyOption[];
  /** The window's title, after the game's name, where it is not "Difficulty" alone. */
  title?: string;
  /** What stands under the list: Pinpoint's region. The list then has its label, "Difficulty", over it. */
  under?: ReactNode;
};

export const DifficultyDialog = ({ game, name, scope, value, onChange, onClose, options, title, under }: Props) => (
  <GlassDialog
    title={
      <>
        <span className="how-game">{name}</span> {title ?? DIFFICULTY}
      </>
    }
    className="daily-intro game-intro-dialog difficulty-dialog"
    onClose={onClose}
    foot={
      <button type="button" className="button primary" onClick={closeGlass}>
        Done
      </button>
    }
  >
    <LevelChoice untitled={!under} value={value} options={(options ?? difficultiesOf(game, scope)).map(({ code, name: called, line }) => [code, called, line])} onChange={onChange} />
    {under}
  </GlassDialog>
);
