// The beta's welcome screen (docs/LEADERBOARD-PLAN.md, welcome text version 2, chosen by WM): shown on
// first launch before anything is sent, and again when what the beta records has changed. Joining is
// the agreement; Not now plays on this device only, with nothing sent. Buttons stay pinned at the foot.
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/client';
import { acceptTerms, BETA_CLOSED_NOTE, betaUnavailable, joinBeta } from '../beta/membership';
import { changesSince } from '../beta/state';
import { BetaState, saveBeta } from '../store/progress';
import { Logo } from '../ui/AppShell';
import { LeaveBeta } from '../ui/LeaveBeta';
import '../ui/beta.css';

type Props = {
  /** `outdated`: joined on an older text; asked again, with Leave offered. */
  changed: boolean;
  beta: BetaState | undefined;
  /** The load right after leaving the beta: say that it worked. */
  left: boolean;
  /** Not now (nothing is sent), or joining found the beta closed (`note`). */
  onPlayLocally: (note?: string) => void;
  /** Asked again: not now, for this visit (nothing is sent meanwhile). */
  onLater: () => void;
  /** Move focus to the heading (not on the page's first load). */
  focusOnMount: boolean;
};

export const LEFT_NOTE = 'You’ve left the beta. Everything has been deleted, on the server and on this device.';

/** Version 2 of the text, word for word. */
const WelcomeText = () => (
  <>
    <p>Taking part means the app records how you play, so I can make it better.</p>
    <ul className="welcome-list">
      <li>
        <strong>Recorded:</strong> rounds you finish (game, score, time), Daily posts, your player name, errors, device type.
      </li>
      <li>
        <strong>Never recorded:</strong> your email, location, IP address or contacts. No ads, no third parties.
      </li>
      <li>
        <strong>Kept</strong> for 12 months on Geofusion’s Cloudflare storage.
      </li>
      <li>
        <strong>Leave any time</strong> in Results: everything is deleted at once, on the server and on this device.
      </li>
    </ul>
    <p className="welcome-adults">For adults (18+).</p>
  </>
);

export const Welcome = ({ changed, beta, left, onPlayLocally, onLater, focusOnMount }: Props) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // Not on the page's first load, but when it opens from Results (Join the beta).
  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus();
  }, [focusOnMount]);

  const join = async (): Promise<void> => {
    setBusy(true);
    setError('');
    try {
      if (changed) await acceptTerms();
      else await joinBeta();
    } catch (e) {
      if (!changed && betaUnavailable(e)) {
        // No server (yet): play on this device; Join the beta stays in Results.
        saveBeta({ declined: true });
        onPlayLocally(BETA_CLOSED_NOTE);
        return;
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const changes = changed ? changesSince(beta?.termsVersion ?? 0) : [];
  return (
    <div className="welcome">
      <header className="welcome-bar">
        <Logo />
        <span className="welcome-wordmark">Geofusion</span>
        <span className="welcome-tag">Beta</span>
      </header>
      <main className="welcome-main">
        <div className="welcome-text">
          {left ? (
            <p className="notice welcome-left" role="status">
              {LEFT_NOTE}
            </p>
          ) : null}
          <h1 ref={headingRef} tabIndex={-1}>
            {changed ? 'What the beta records has changed' : 'Welcome to the Geofusion beta'}
          </h1>
          {changes.length ? (
            <>
              <h2 className="welcome-sub">What’s new</h2>
              <ul className="welcome-list">
                {changes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
          <WelcomeText />
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>
        <div className="welcome-actions">
          <div className="welcome-buttons">
            {changed ? (
              <LeaveBeta className="button secondary" />
            ) : (
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  saveBeta({ declined: true });
                  onPlayLocally();
                }}
              >
                Not now
              </button>
            )}
            <button type="button" className="button primary" disabled={busy} onClick={() => void join()}>
              {busy ? 'Joining…' : changed ? 'Stay in the beta' : 'Join the beta'}
            </button>
          </div>
          <p className="welcome-links">
            <a href="#/beta">What the beta collects</a>
            {changed ? (
              <>
                {' · '}
                <button type="button" className="text-button" onClick={onLater}>
                  Not now
                </button>
              </>
            ) : null}
          </p>
        </div>
      </main>
    </div>
  );
};
