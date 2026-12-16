// "A new version is ready", on Play only (WM, 16 Dec 2026): Later puts it away, Update switches to it and reloads.
import { useEffect } from 'react';
import { lookForUpdate, updateLater, updateNow, useUpdateState, useWhatsNew } from '../app/appUpdate';

const TEXT = {
  ready: 'A new version is ready',
  updating: 'Updating…',
  busy: 'Finish or close the game in your other tab first',
  stuck: 'That didn’t work. Close EarthQuiz fully, then open it again',
};

export const UpdateNotice = () => {
  const state = useUpdateState();
  const news = useWhatsNew();
  useEffect(lookForUpdate, []);
  // The live region is always there, so a screen reader hears the notice arrive.
  return (
    <div className="update-status" role="status">
      {state === 'none' ? null : (
        <div className="update-notice">
          <p>
            {TEXT[state]}
            {state === 'ready' && news ? <small>{news}</small> : null}
          </p>
          <button type="button" className="button secondary" onClick={updateLater} disabled={state === 'updating'}>
            Later
          </button>
          {state === 'stuck' ? null : (
            <button type="button" className="button primary" onClick={() => void updateNow()} disabled={state === 'updating'}>
              Update
            </button>
          )}
        </div>
      )}
    </div>
  );
};
