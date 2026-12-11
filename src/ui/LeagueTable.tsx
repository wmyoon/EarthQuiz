// A league's scores: one row for everyone in it, today's score and this week's side by side (WM, 11 Dec 2026).
import type { LeagueRow } from '../beta/league';
import { formatNumber } from '../lib/strings';
import { Clock } from './BoardList';
import './beta.css';

type Props = { rows: LeagueRow[]; me?: string; label: string };

const Score = ({ value }: { value: number | null }) =>
  value === null ? (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">none yet</span>
    </>
  ) : (
    <>{formatNumber(value)}</>
  );

export const LeagueTable = ({ rows, me, label }: Props) => (
  <table className="league-table">
    <caption className="sr-only">{label}</caption>
    <thead>
      <tr>
        <th scope="col">
          <span className="sr-only">Place</span>
        </th>
        <th scope="col">Player</th>
        <th scope="col">Today</th>
        <th scope="col">This week</th>
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => (
        <tr key={row.playerId} className={row.playerId === me ? 'league-me' : undefined}>
          <td>{row.rank ?? '–'}</td>
          <th scope="row">
            {row.name}
            {row.playerId === me ? <span className="board-you"> (you)</span> : null}
            {row.streak > 1 ? (
              <span className="league-streak">
                {' '}
                <span aria-hidden="true">🔥{row.streak}</span>
                <span className="sr-only">, {row.streak} days in a row</span>
              </span>
            ) : null}
          </th>
          <td>
            <Score value={row.today} />
            {row.untimed ? <Clock /> : null}
          </td>
          <td>
            <Score value={row.week || null} />
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);
