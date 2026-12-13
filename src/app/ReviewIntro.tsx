import { duePlaceCount, nextDue, REVIEW_SIZE } from '../engine/srs';
import { ROUND_MAX } from '../engine/scoring';
import { loadCards } from '../store/progress';
import type { SavedRound } from '../store/round';
import type { GeoScope } from '../types';
import { SheetButton } from '../ui/Sheet';
import { SkipStart } from '../ui/StartScreen';
import type { Route } from './router';
import { formatScore } from './roundHelpers';

type Props = {
  scope: GeoScope;
  /** A Review session left unfinished, offered first. */
  saved: SavedRound | null;
  onResume: () => void;
  onStart: () => void;
  onNavigate: (route: Route) => void;
};

/** How Review works: behind "How it works" on its start screen and the ? in its round bar. */
export const ReviewHelp = () => (
  <p>
    Places you found hard come back just before you’re likely to forget them; ones you know well come back less
    often (spaced repetition, FSRS). Same scoring as Classic: up to {formatScore(ROUND_MAX)} each. A finished
    Review session also keeps your day streak going.
  </p>
);

/** Review's intro: how many places are due (read from the store on each render), and Start or Resume. */
export const ReviewIntro = ({ scope, saved, onResume, onStart, onNavigate }: Props) => {
  const cards = loadCards();
  const due = duePlaceCount(cards, scope);
  const upcoming = nextDue(cards, scope);
  return (
    <>
      <h2>{due ? `${Math.min(due, REVIEW_SIZE)} ${Math.min(due, REVIEW_SIZE) === 1 ? 'place' : 'places'} to review` : 'Nothing to review right now'}</h2>
      <p>Places you found hard come back just before you’d forget them.</p>
      <SheetButton label="How it works" title="How Review works" help="review">
        <ReviewHelp />
      </SheetButton>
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
            Play a Classic round
          </button>
        )}
      </div>
      {due || saved ? <SkipStart game="review" /> : null}
    </>
  );
};
