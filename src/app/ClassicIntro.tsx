import { HINT_PENALTY_POINTS } from '../engine/questions';
import { ROUND_MAX, STRONG_SCORE } from '../engine/scoring';
import type { SavedRound } from '../store/round';
import type { GeoScope } from '../types';
import { SheetButton } from '../ui/Sheet';
import { SkipStart } from '../ui/StartScreen';
import { formatScore, ROUND_LENGTH_LABEL, scopeDescription, scopeLabel } from './roundHelpers';

type Props = {
  scope: GeoScope;
  /** Questions in a round (five for the World, six for China). */
  questionCount: number;
  /** A round left unfinished on this screen, offered first. */
  saved: SavedRound | null;
  onResume: () => void;
  onStart: () => void;
};

/** How Classic is scored: behind "How it works" on its start screen and the ? in its round bar. */
export const ClassicHelp = ({ scope, questionCount }: { scope: GeoScope; questionCount: number }) => (
  <p>
    {questionCount} questions, each about a different {ROUND_LENGTH_LABEL[scope]}, up to{' '}
    {formatScore(ROUND_MAX)} points each. Exact names score full marks and close spellings get partial credit.
    Estimates score full marks within ×1.1 and fall smoothly to zero at ×4. Map pins score full marks anywhere
    inside the border, then less the further away they land. {formatScore(STRONG_SCORE)}+ counts as a strong
    answer. A hint costs {formatScore(HINT_PENALTY_POINTS)} points.
  </p>
);

/** Classic's intro: what a round is, how it's scored, and Start (or Resume). */
export const ClassicIntro = ({ scope, questionCount, saved, onResume, onStart }: Props) => (
  <>
    <h2>{scopeLabel(scope)}</h2>
    <p>{scopeDescription(scope)}</p>
    <SheetButton label="How it works" title="How Classic is scored" help="classic" className="text-button how-top">
      <ClassicHelp scope={scope} questionCount={questionCount} />
    </SheetButton>
    <div className="actions-row">
      {saved ? (
        <button type="button" className="button primary" onClick={() => onResume()}>
          Resume round (Q{saved.index + 1} of {saved.questions.length})
        </button>
      ) : null}
      <button type="button" className={saved ? 'button secondary' : 'button primary'} onClick={onStart}>
        {saved ? 'Play a new round' : 'Play'}
      </button>
    </div>
    <SkipStart game="classic" />
  </>
);
