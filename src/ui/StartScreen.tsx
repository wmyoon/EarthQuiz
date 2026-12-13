// What every game's start shares (WM, 13 Dec 2026): Play always opens a game's start screen, which can be
// skipped per game ("Skip this screen next time"), and every round bar has a ? that opens the same rules
// with the same box, so a skipped screen is one tap from coming back.
import { ReactNode, useState } from 'react';
import type { HelpPage } from '../api/contract';
import { loadSettings, saveSettings, StartGame } from '../store/progress';
import { SheetButton } from './Sheet';

/** True if Play should go straight into this game (its box is ticked). A saved round still shows the screen. */
export const skipsStart = (game: StartGame): boolean => Boolean(loadSettings().skipStart?.[game]);

/** The box under Play, and in the round's help sheet (where "this screen" would mean the sheet). */
export const SkipStart = ({ game, inRound = false }: { game: StartGame; inRound?: boolean }) => {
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
      {inRound ? 'Skip the start screen next time' : 'Skip this screen next time'}
    </label>
  );
};

const HELP_ICON = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <circle cx="12" cy="12" r="9" />
    <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6" />
    <circle className="help-dot" cx="12" cy="17" r="1.1" />
  </svg>
);

/** The round bar's ?: the game's rules in a sheet, and (but for the Daily) the box that skips its start screen. */
export const HelpButton = ({ title, help, game, children }: { title: string; help: HelpPage; game?: StartGame; children: ReactNode }) => (
  <SheetButton label={HELP_ICON} title={title} help={help} className="help-toggle" buttonProps={{ 'aria-label': 'How it works' }}>
    {children}
    {game ? <SkipStart game={game} inRound /> : null}
  </SheetButton>
);
