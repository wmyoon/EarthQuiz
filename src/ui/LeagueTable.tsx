// A league's scores: one row for everyone in it (WM, 11 Dec 2026). Today's (board S4 of the Daily audit; WM, 23 Dec
// 2026): a medal for each answer, the points, and what settled a tie: "closer", or the time. The week's: each day's
// points, the day that doesn't count struck through, and the total. On a narrow phone, and in a window, what settled a
// tie goes under the name.
import { ordinal, type DayRow, type LeagueRow, type TableBy, type WeekRow } from '../beta/league';
import { stopwatch } from '../engine/dailyResult';
import { MARK_POINTS, MEDAL_WORD, scoreBand } from '../engine/scoring';
import { Icon } from './Icon';
import { MedalDisc } from './ScoreChip';
import './beta.css';

type Props = {
  rows: LeagueRow[];
  by: TableBy;
  me?: string;
  label: string;
};

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const None = () => (
  <>
    <span aria-hidden="true">–</span>
    <span className="sr-only">none yet</span>
  </>
);

/** The place: "1", or "1=" where it's shared. */
const Place = ({ row }: { row: LeagueRow }) =>
  row.rank === null ? (
    <span className="sr-only">no place yet</span>
  ) : row.joint ? (
    <>
      <span aria-hidden="true">{`${row.rank}=`}</span>
      <span className="sr-only">joint {ordinal(row.rank)}</span>
    </>
  ) : (
    row.rank
  );

/** What settled the row's place, or a perfect day's time; null when there's nothing to say. The week's time is a total. */
const note = (row: LeagueRow) =>
  row.seconds !== null ? (
    <span className="league-time">
      <Icon name="stopwatch" />
      <span className="sr-only">{row.by === 'week' ? 'total time ' : 'time '}</span>
      {stopwatch(row.seconds)}
    </span>
  ) : row.closer ? (
    'closer'
  ) : null;

const Medals = ({ row }: { row: DayRow }) => (
  <td className="league-medals">
    {row.answers ? (
      <>
        {row.answers.map((mark, at) => (
          <MedalDisc key={at} medal={scoreBand(mark * MARK_POINTS)} />
        ))}
        <span className="sr-only">{row.answers.map((mark) => MEDAL_WORD[scoreBand(mark * MARK_POINTS)]).join(', ')}</span>
      </>
    ) : (
      <None />
    )}
  </td>
);

const Week = ({ row }: { row: WeekRow }) => (
  <>
    {DAYS.map((day, at) => {
      const marks = row.days[at] ?? null;
      return (
        <td key={day} className="league-day">
          {marks === null ? (
            <span className="sr-only">none</span>
          ) : row.dropped === at ? (
            <>
              <s>{marks}</s>
              <span className="sr-only">, not counted</span>
            </>
          ) : (
            marks
          )}
        </td>
      );
    })}
  </>
);

export const LeagueTable = ({ rows, by, me, label }: Props) => (
  <table className={`league-table ${by === 'today' ? 'league-today' : 'league-week'}`}>
    <caption className="sr-only">{label}</caption>
    <thead>
      <tr>
        <th scope="col">
          <span aria-hidden="true">#</span>
          <span className="sr-only">Place</span>
        </th>
        <th scope="col">Player</th>
        {by === 'today' ? (
          <th scope="col">Medals</th>
        ) : (
          DAYS.map((day) => (
            <th key={day} scope="col" className="league-day">
              <span aria-hidden="true">{day[0]}</span>
              <span className="sr-only">{day}</span>
            </th>
          ))
        )}
        <th scope="col" className="league-points">
          Points
        </th>
        {by === 'today' ? (
          <th scope="col" className="league-note">
            <span className="sr-only">What settled it</span>
          </th>
        ) : null}
      </tr>
    </thead>
    <tbody>
      {rows.map((row) => {
        const mine = row.playerId === me;
        const said = note(row);
        return (
          <tr key={row.playerId} className={mine ? 'league-me' : undefined}>
            <td>
              <Place row={row} />
            </td>
            <th scope="row">
              {mine ? 'You' : row.name}
              {said ? <span className="league-sub">{said}</span> : null}
            </th>
            {row.by === 'today' ? <Medals row={row} /> : <Week row={row} />}
            <td className="league-points">{row.marks ?? <None />}</td>
            {row.by === 'today' ? <td className="league-note">{said}</td> : null}
          </tr>
        );
      })}
    </tbody>
  </table>
);
