// One leaderboard: rank, name and score per row, the player's own row marked (and added below the
// list when it isn't in it), and a small clock on untimed scores (leagues only show those).
import type { Board, BoardRow } from '../api/contract';
import { formatNumber } from '../lib/strings';

type Props = {
  board: Board;
  /** Show at most this many rows (the player's own row is added below when it is further down). */
  limit?: number;
  /** What the score counts: "points" (default), "days" for the streak board. */
  unit?: 'points' | 'days';
  label: string;
  empty?: string;
};

export const Clock = () => (
  <span className="board-clock" title="Untimed">
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 4.5V8l2.5 1.5" />
    </svg>
    <span className="sr-only"> (untimed)</span>
  </span>
);

const Row = ({ row, mine, unit }: { row: BoardRow; mine: boolean; unit: 'points' | 'days' }) => (
  <li className={mine ? 'board-row board-me' : 'board-row'} aria-current={mine ? 'true' : undefined}>
    <span className="board-rank">{row.untimed ? '–' : row.rank}</span>
    <span className="board-name">
      {row.name}
      {mine ? <span className="board-you"> (you)</span> : null}
      {row.untimed ? <Clock /> : null}
    </span>
    <span className="board-score">
      {formatNumber(row.score)}
      {unit === 'days' ? <span className="meta"> {row.score === 1 ? 'day' : 'days'}</span> : null}
    </span>
  </li>
);

export const BoardList = ({ board, limit = 100, unit = 'points', label, empty = 'No scores yet.' }: Props) => {
  const rows = board.rows.slice(0, limit);
  const me = board.me;
  const meShown = me ? rows.some((row) => row.playerId === me.playerId) : false;
  if (!rows.length && !me) return <p className="meta board-empty">{empty}</p>;
  return (
    <div className="board">
      {me && !meShown ? (
        <p className="board-place">
          Your place: {me.untimed ? 'untimed' : `#${me.rank}`}
          {board.count ? ` of ${formatNumber(board.count)}` : ''}
        </p>
      ) : null}
      <ol className="board-list" aria-label={label}>
        {rows.map((row) => (
          <Row key={`${row.playerId}:${row.rank}`} row={row} mine={row.playerId === me?.playerId} unit={unit} />
        ))}
      </ol>
      {me && !meShown ? (
        <ol className="board-list board-own" aria-label="Your place">
          <Row row={me} mine unit={unit} />
        </ol>
      ) : null}
      {board.count > rows.length ? <p className="meta board-count">{formatNumber(board.count)} players in all</p> : null}
    </div>
  );
};
