// A league and its scores, in one card (WM, 11 Dec 2026): the name on a band of colour, in the maps' ocean blue, so
// claret is left for what's yours and what to press. In the window a result opens, and on joining; the league's own page
// has the tables without the card (screens/Boards.tsx).
import type { LeagueRow, TableBy } from '../beta/league';
import { LeagueTable } from './LeagueTable';
import './beta.css';

type Props = {
  name: string;
  /** Under the name: whose scores these are, "World today". */
  note: string;
  rows: LeagueRow[];
  by: TableBy;
  me?: string;
  heading?: 'h2' | 'h3';
};

export const LeagueCard = ({ name, note, rows, by, me, heading: Heading = 'h2' }: Props) => (
  <section className="league-card" aria-label={name}>
    <div className="league-band">
      <Heading className="league-card-name">{name}</Heading>
      <p className="league-card-note">{note}</p>
    </div>
    <LeagueTable rows={rows} by={by} me={me} label={`${name}: scores`} />
  </section>
);
