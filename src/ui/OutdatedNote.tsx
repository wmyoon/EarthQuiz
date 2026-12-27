// "EarthQuiz needs updating": the server has refused this copy of the app as too old (beta/outdated.ts), so a score
// can't be posted from it. Over every screen but a round, with the button that updates it (WM's Daily plan,
// package 4, 22 Dec 2026: such a copy used to say nothing until a post failed).
import { updateNeeded, useUpdateProgress } from '../app/appUpdate';
import { UPDATE_TEXT } from '../app/updateText';
import { APP_OUTDATED_MESSAGE } from '../api/contract';
import { useOutdated } from '../beta/outdated';

export const OutdatedNote = () => {
  const outdated = useOutdated();
  const state = useUpdateProgress();
  if (!outdated) return null;
  // What became of Update, in the words of the notice on Games and Home; until it is pressed, why it is there.
  const text = state === 'updating' || state === 'busy' || state === 'stuck' ? UPDATE_TEXT[state] : APP_OUTDATED_MESSAGE;
  return (
    <div className="notice outdated-note" role="status">
      <span>{text}</span>{' '}
      {state === 'stuck' ? null : (
        <button type="button" className="mini-button" onClick={() => void updateNeeded()} disabled={state === 'updating'}>
          Update
        </button>
      )}
    </div>
  );
};
