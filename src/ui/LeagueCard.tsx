// A league and its scores, in one card (WM, 11 Dec 2026): the name on a band of colour, as on the Premier
// League's table, in the maps' ocean blue, so claret is left for what's yours and what to press.
import type { ReactNode } from 'react';
import type { LeagueRow } from '../beta/league';
import { LeagueTable } from './LeagueTable';
import './beta.css';

type Props = {
  name: string;
  /** Under the name: "You’re 2nd · 3 days left this week". Without one the band is shorter. */
  note?: string;
  rows: LeagueRow[];
  me?: string;
  /** The day's column: "World today". */
  today: string;
  /** 'today': that day's scores only, and the places by them. */
  by?: 'week' | 'today';
  heading?: 'h2' | 'h3';
  /** A button under the table, always in reach however long the league is. */
  children?: ReactNode;
};

export const LeagueCard = ({ name, note, rows, me, today, by = 'week', heading: Heading = 'h2', children }: Props) => (
  <section className="league-card" aria-label={name}>
    <div className={note ? 'league-band' : 'league-band short'}>
      <Heading className="league-card-name">{name}</Heading>
      {note ? <p className="league-card-note">{note}</p> : null}
    </div>
    <LeagueTable rows={rows} me={me} today={today} by={by} label={`${name}: scores`} />
    {children ? <div className="league-foot">{children}</div> : null}
  </section>
);
