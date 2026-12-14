// "Your best" on every game's summary (WM, 13 Dec 2026): the score to beat, or a gold badge when this round
// beat it. A first round sets the best quietly, and a best of nothing isn't shown. `setup`: the best is for this difficulty or region only.
import { formatNumber } from '../lib/strings';

export type Best = { best: number | null; isNew: boolean };

export const BestLine = ({ best, setup = false }: { best: Best; setup?: boolean }) =>
  best.isNew ? (
    <p className="badge badge-record">{setup ? 'New best for this setup!' : 'New best!'}</p>
  ) : best.best ? (
    <p className="meta best-line">
      Your best{setup ? ' with this setup' : ''}: {formatNumber(best.best)}
    </p>
  ) : null;
