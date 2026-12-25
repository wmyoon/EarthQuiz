// One public leaderboard: rank, name and score per row, the player's own row marked (and added below the
// list when it isn't in it).
import type { Board, BoardRow } from '../api/contract';
import { formatNumber } from '../lib/strings';

type Props = {
  board: Board;
  /** Show at most this many rows (the player's own row is added below when it is further down). */
  limit?: number;
  label: string;
  empty?: string;
};

const Row = ({ row, mine }: { row: BoardRow; mine: boolean }) => (
  <li className={mine ? 'board-row board-me' : 'board-row'} aria-current={mine ? 'true' : undefined}>
    <span className="board-rank">{row.rank}</span>
    <span className="board-name">
      {row.name}
      {mine ? <span className="board-you"> (you)</span> : null}
    </span>
    <span className="board-score">{formatNumber(row.score)}</span>
  </li>
);

export const BoardList = ({ board, limit = 100, label, empty = 'No scores yet.' }: Props) => {
  const rows = board.rows.slice(0, limit);
  const me = board.me;
  const meShown = me ? rows.some((row) => row.playerId === me.playerId) : false;
  if (!rows.length && !me) return <p className="meta board-empty">{empty}</p>;
  return (
    <div className="board">
      {me && !meShown ? (
        <p className="board-place">
          Your place: #{me.rank}
          {board.count ? ` of ${formatNumber(board.count)}` : ''}
        </p>
      ) : null}
      <ol className="board-list" aria-label={label}>
        {rows.map((row) => (
          <Row key={`${row.playerId}:${row.rank}`} row={row} mine={row.playerId === me?.playerId} />
        ))}
      </ol>
      {me && !meShown ? (
        <ol className="board-list board-own" aria-label="Your place">
          <Row row={me} mine />
        </ol>
      ) : null}
      {board.count > rows.length ? <p className="meta board-count">{formatNumber(board.count)} players in all</p> : null}
    </div>
  );
};
