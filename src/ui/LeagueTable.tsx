// A league's scores: one row for everyone in it (WM, 11 Dec 2026). One bold column, the one the places go by;
// everything else steps back. Today's and the week's marks side by side, or today's alone; a row placed above
// another with the same marks, by its exact score, says "closer" (22 Dec 2026).
import type { LeagueRow } from '../beta/league';
import { formatNumber } from '../lib/strings';
import { Icon } from './Icon';
import './beta.css';

type Props = {
  rows: LeagueRow[];
  me?: string;
  label: string;
  /** The day's column: "World today". */
  today: string;
  by?: 'week' | 'today';
};

const Score = ({ value, main }: { value: number | null; main: boolean }) => (
  <td className={main && value !== null ? 'league-main' : undefined}>
    {value === null ? (
      <>
        <span aria-hidden="true">–</span>
        <span className="sr-only">none yet</span>
      </>
    ) : (
      formatNumber(value)
    )}
  </td>
);

export const LeagueTable = ({ rows, me, label, today, by = 'week' }: Props) => {
  const week = by === 'week';
  return (
    <table className="league-table">
      <caption className="sr-only">{label}</caption>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Place</span>
          </th>
          <th scope="col">
            <span className="sr-only">Player</span>
          </th>
          <th scope="col" className={week ? undefined : 'league-main'}>
            {today}
          </th>
          {week ? (
            <th scope="col" className="league-main">
              This week
            </th>
          ) : null}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const mine = row.playerId === me;
          const streak = !row.untimed && row.streak > 1;
          return (
            <tr key={row.playerId} className={mine ? 'league-me' : undefined}>
              <td>
                {row.rank === null ? (
                  <span className="sr-only">no place yet</span>
                ) : (
                  <span className={row.rank <= 3 ? `league-rank medal-${row.rank}` : 'league-rank'}>{row.rank}</span>
                )}
              </td>
              <th scope="row">
                {row.name}
                {mine || row.untimed || streak || row.closer ? (
                  <span className="league-sub">
                    {mine ? <span> You</span> : null}
                    {mine && (row.untimed || streak || row.closer) ? <span aria-hidden="true"> · </span> : null}
                    {row.closer ? <span> closer</span> : null}
                    {row.closer && (row.untimed || streak) ? <span aria-hidden="true"> · </span> : null}
                    {row.untimed ? <span> Untimed, not counted</span> : null}
                    {streak ? (
                      <span>
                        <span aria-hidden="true">
                          <Icon name="flame" />
                          {'\u2009'}
                          {row.streak} days
                        </span>
                        <span className="sr-only">, {row.streak} days in a row</span>
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </th>
              <Score value={row.today} main={!week && !row.untimed} />
              {week ? <Score value={row.week || null} main /> : null}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
};
