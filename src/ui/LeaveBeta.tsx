// Leave the beta (docs/LEADERBOARD-PLAN.md, "Leaving the beta"): a confirmation, then the server
// deletes everything for this device key, and only once it has confirmed does the app wipe this device
// and start again from a fresh first launch. If the server can't be reached, nothing is deleted anywhere.
import { useState } from 'react';
import { api, isApiError } from '../api/client';
import { loadBeta } from '../store/progress';
import { resetDeviceAfterLeaving } from '../beta/state';
import { BetaSheet } from './BetaSheet';

export const LEAVE_FAILED = 'Couldn’t reach Geofusion. Nothing has been deleted; try again when you’re online.';

export const LeaveBeta = ({ className = 'button secondary' }: { className?: string }) => {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const leave = async (): Promise<void> => {
    const key = loadBeta()?.key;
    setBusy(true);
    setError('');
    try {
      if (key) await api.leave(key);
    } catch (e) {
      // A key the server doesn't know has nothing left on the server: the device can be reset.
      const gone = isApiError(e) && (e.code === 'not_joined' || e.code === 'unauthorised');
      if (!gone) {
        setError(isApiError(e) && e.code !== 'offline' && e.status < 500 ? `${e.message} Nothing has been deleted.` : LEAVE_FAILED);
        setBusy(false);
        return;
      }
    }
    resetDeviceAfterLeaving();
  };

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        Leave the beta
      </button>
      <BetaSheet open={open} title="Leave the beta?" onClose={() => !busy && setOpen(false)} noClose role="alertdialog">
        <p>
          This deletes everything: your scores, name, leagues and records of play on the server, and all your progress on this device. You’ll start
          again from the beginning. This can’t be undone.
        </p>
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="actions-row">
          <button type="button" className="button danger" disabled={busy} onClick={() => void leave()}>
            {busy ? 'Deleting…' : 'Leave and delete everything'}
          </button>
          <button type="button" className="button secondary" data-autofocus disabled={busy} onClick={() => setOpen(false)}>
            Stay
          </button>
        </div>
      </BetaSheet>
    </>
  );
};
