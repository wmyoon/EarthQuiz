import { duePlaceCount, nextDue, REVIEW_SIZE } from '../engine/srs';
import { loadCards } from '../store/progress';
import type { SavedRound } from '../store/round';
import type { GeoScope } from '../types';
import type { Route } from './router';

type Props = {
  scope: GeoScope;
  /** A Review session left unfinished, offered first. */
  saved: SavedRound | null;
  onResume: () => void;
  onStart: () => void;
  onNavigate: (route: Route) => void;
};

/**
 * Review with nothing due: when the next place comes back, and a Free Practice round meanwhile. (With places due, a
 * session starts at once behind the window that says how to play; these buttons are the way in if that fails.)
 */
export const ReviewIntro = ({ scope, saved, onResume, onStart, onNavigate }: Props) => {
  const cards = loadCards();
  const due = duePlaceCount(cards, scope);
  const upcoming = nextDue(cards, scope);
  return (
    <>
      <h2>{due ? `${Math.min(due, REVIEW_SIZE)} ${Math.min(due, REVIEW_SIZE) === 1 ? 'place' : 'places'} to review` : 'Nothing to review right now'}</h2>
      <p>Places you found hard come back just before you’d forget them.</p>
      {due === 0 ? (
        <p className="meta">
          {upcoming
            ? `The next one is due ${upcoming.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
            : 'Play a few rounds first: anything you answer is scheduled for review.'}
        </p>
      ) : null}
      <div className="actions-row">
        {saved ? (
          <button type="button" className="button primary" onClick={() => onResume()}>
            Resume (Q{saved.index + 1} of {saved.questions.length})
          </button>
        ) : due ? (
          <button type="button" className="button primary" onClick={onStart}>
            Play
          </button>
        ) : (
          <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
            Play Free Practice
          </button>
        )}
      </div>
    </>
  );
};
