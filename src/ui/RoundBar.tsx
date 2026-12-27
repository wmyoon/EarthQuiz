// The one-line header during a round and on its summary (Phase 3d/3e, WM #1 and #3): the way back to
// Games, what this is, and where you are. For the games with a screen of their own: App's rounds have the same bar from
// app/RoundHeader.tsx, so a round looks the same in every mode.
import { ReactNode } from 'react';
import { GeoScope } from '../types';
import { Leave, LeaveLink } from './LeaveRound';
import { SoundToggle } from './SoundToggle';

/** `showScope={false}` is for a game that only has one scope (Characters: China), whose bar names its setup instead. */
export const RoundBar = ({
  scope,
  title,
  showScope = true,
  help,
  leave,
  children,
}: {
  scope: GeoScope;
  title: ReactNode;
  showScope?: boolean;
  /** The ? that opens how the game works. */
  help?: ReactNode;
  /** In a round: the ← asks before leaving. Absent on a summary, where it is a plain link. */
  leave?: Leave;
  children?: ReactNode;
}) => (
  <header className="round-bar">
    <LeaveLink scope={scope} leave={leave} />
    <h1 className="round-title">
      {title}
      {showScope ? <span className="round-scope"> · {scope === 'world' ? 'World' : 'China'}</span> : null}
    </h1>
    {children ? <p className="round-stats">{children}</p> : null}
    {help}
    <SoundToggle />
  </header>
);
