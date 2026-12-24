// "A new version is ready", on Play only (WM, 16 Dec 2026): Later puts it away, Update switches to it and reloads.
import { useEffect } from 'react';
import { lookForUpdate, updateLater, updateNow, useUpdateState, useWhatsNew } from '../app/appUpdate';
import { UPDATE_TEXT } from '../app/updateText';
import { useOutdated } from '../beta/outdated';

export const UpdateNotice = () => {
  const waiting = useUpdateState();
  // This copy is too old for the server: the note over every screen says so and has the Update button (ui/OutdatedNote).
  const state = useOutdated() ? 'none' : waiting;
  const news = useWhatsNew();
  useEffect(lookForUpdate, []);
  // The live region is always there, so a screen reader hears the notice arrive.
  return (
    <div className="update-status" role="status">
      {state === 'none' ? null : (
        <div className="update-notice">
          <p>
            {UPDATE_TEXT[state]}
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
