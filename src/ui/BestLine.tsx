// "Your best" on every game's summary (WM, 13 Dec 2026): the score to beat, or a gold badge when this round
// beat it. A first round sets the best quietly, and a best of nothing isn't shown. `difficulty`: the best is for the
// difficulty the round was played at, and says so (WM, 28 Dec 2026; "with this setup" until then).
import { formatNumber } from '../lib/strings';

export type Best = { best: number | null; isNew: boolean };

export const BestLine = ({ best, difficulty = false }: { best: Best; difficulty?: boolean }) =>
  best.isNew ? (
    <p className="badge badge-record">{difficulty ? 'New best at this difficulty!' : 'New best!'}</p>
  ) : best.best ? (
    <p className="meta best-line">
      Your best{difficulty ? ' at this difficulty' : ''}: {formatNumber(best.best)}
    </p>
  ) : null;
