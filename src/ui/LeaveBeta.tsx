// Leave the beta (docs/LEADERBOARD-PLAN.md, "Leaving the beta"): a confirmation, then the server
// deletes everything for this device key, and only once it has confirmed does the app wipe this device
// and end on a final screen (no more play). If the server can't be reached, nothing is deleted anywhere.
import { useState } from 'react';
import { api, isApiError } from '../api/client';
import { loadBeta } from '../store/progress';
import { finishLeaving, useBeta } from '../beta/state';
import { BetaSheet } from './BetaSheet';

export const LEAVE_FAILED = 'Couldn’t reach EarthQuiz. Nothing has been deleted; try again when you’re online.';

type Props = {
  /** 'button' (the join prompt) or a small one (Settings, beside what it does: there it is "Delete everything", WM, 26 Dec 2026). */
  variant?: 'button' | 'small';
  className?: string;
};

export const LeaveBeta = ({ variant = 'button', className = 'button secondary' }: Props) => {
  const small = variant === 'small';
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const named = Boolean(useBeta()?.name); // none until a league is started or joined (WM, 20 Dec 2026)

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
    finishLeaving();
  };

  return (
    <>
      <button
        type="button"
        className={small ? 'mini-button danger' : className}
        aria-label={small ? 'Delete everything' : undefined}
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        {small ? 'Delete' : 'Leave the beta'}
      </button>
      <BetaSheet open={open} title={small ? 'Leave the beta test?' : 'Leave the beta?'} onClose={() => !busy && setOpen(false)} noClose role="alertdialog">
        <p>
          This deletes everything: your scores, name, leagues and records of play on the server, and all your progress on this device. You’ll start
          again from the beginning. This can’t be undone.
        </p>
        {/* Two copies share one account after an import; leaving deletes it for both (WM, 19 Dec 2026). */}
        <p>
          {named
            ? 'If you also use EarthQuiz in another browser or as a Home Screen app with this player name, you’ll lose your name, scores, leagues and records of play there too.'
            : 'If you also use EarthQuiz in another browser or as a Home Screen app with this beta account, you’ll lose your scores and records of play there too.'}{' '}
          Only your progress saved on that copy stays.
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
