// The one-line header during a round and on its summary (Phase 3d/3e, WM #1 and #3): the way back to
// Play, what this is, and where you are. Every game uses it, so a round looks the same in every mode.
import { ReactNode } from 'react';
import { GeoScope } from '../types';
import { SoundToggle } from './SoundToggle';

/** `showScope={false}` is for a game that only has one scope (Characters: China), whose bar names its setup instead. */
export const RoundBar = ({
  scope,
  title,
  showScope = true,
  help,
  children,
}: {
  scope: GeoScope;
  title: ReactNode;
  showScope?: boolean;
  /** The ? that opens how the game works. */
  help?: ReactNode;
  children?: ReactNode;
}) => (
  <header className="round-bar">
    <a className="home-link" href={scope === 'world' ? '#/' : '#/china'} aria-label="EarthQuiz: back to Play">
      ←<span className="round-bar-home"> EarthQuiz</span>
    </a>
    <h1 className="round-title">
      {title}
      {showScope ? <span className="round-scope"> · {scope === 'world' ? 'World' : 'China'}</span> : null}
    </h1>
    {children ? <p className="round-stats">{children}</p> : null}
    {help}
    <SoundToggle />
  </header>
);
