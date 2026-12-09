// The beta's join prompt (docs/LEADERBOARD-PLAN.md, changed by WM on 8 Dec 2026): a small see-through
// window over Home with the short text (version 3), "For adults (18+)" and the detail page link. Shown
// before anything is sent, and again when what the beta records has changed. Joining is the agreement.
// Not now: on first launch the app doesn't start (Root sends the tab away); from Results it just closes.
import { FormEvent, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api/client";
import {
  acceptTerms,
  BETA_CLOSED_NOTE,
  betaUnavailable,
  joinBeta,
} from "../beta/membership";
import { changesSince } from "../beta/state";
import { BetaState, saveBeta } from "../store/progress";
import { LeaveBeta } from "../ui/LeaveBeta";
import { NameFields, useNamePick } from "../ui/NameChoice";
import { NAME_STEP_TEXT, NAME_STEP_TITLE } from "../ui/NameGate";
import "../ui/beta.css";

type Props = {
  /** `outdated`: joined on an older text; asked again, with Leave offered. */
  changed: boolean;
  beta: BetaState | undefined;
  /** Not now, on the first question (nothing is stored). */
  onNotNow: () => void;
  /** Joined, or joining found the beta closed (`note`: the game goes on, with nothing sent). */
  onDone: (note?: string) => void;
  /** Asked again: not now, for this visit (nothing is sent meanwhile). */
  onLater: () => void;
};

/** Version 3 of the text (short), word for word, with the adults line. */
const PromptText = () => (
  <>
    <p>
      As a tester, the app records how you play (rounds, scores, your player
      name, errors and type of device) to help me improve it. Never your email,
      location or IP address.
    </p>
    <p>
      It’s kept for 12 months. Leave any time in Achievements and it’s all deleted,
      here and on the server.
    </p>
    <p className="welcome-adults">For adults (18+).</p>
  </>
);

export const Welcome = ({
  changed,
  beta,
  onNotNow,
  onDone,
  onLater,
}: Props) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Joining asks for a name first (WM, 8 Dec 2026), then joins with it.
  const [naming, setNaming] = useState(false);
  const pick = useNamePick();
  const windowRef = useRef<HTMLElement | null>(null);
  // A modal window: focus moves into it (everything behind it is inert); its name is read out.
  useEffect(() => {
    windowRef.current?.focus({ preventScroll: true });
  }, [naming]);

  const join = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (changed) await acceptTerms();
      else await joinBeta(pick.value());
      onDone();
    } catch (e) {
      if (!changed && betaUnavailable(e)) {
        // No server (yet): play on this device, nothing sent; Join the beta stays in Results.
        saveBeta({ declined: true });
        onDone(BETA_CLOSED_NOTE);
        return;
      }
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const changes = changed ? changesSince(beta?.termsVersion ?? 0) : [];
  if (naming) {
    return (
      <div className="join-overlay">
        <form
          className="join-card beta-form"
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-title"
          ref={(el) => {
            windowRef.current = el;
          }}
          tabIndex={-1}
          onSubmit={(event) => void join(event)}
        >
          <div className="welcome-text">
            <h2 id="join-title">{NAME_STEP_TITLE}</h2>
            <p>{NAME_STEP_TEXT}</p>
            <NameFields pick={pick} />
            {error ? (
              <p className="form-error" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <div className="welcome-actions">
            <div className="welcome-buttons">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setError("");
                  setNaming(false);
                }}
              >
                Back
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Joining…" : "Join the beta"}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div className="join-overlay">
      <div
        className="join-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="join-title"
        ref={(el) => {
          windowRef.current = el;
        }}
        tabIndex={-1}
      >
        <div className="welcome-text">
          <h2 id="join-title">
            {changed
              ? "What the beta records has changed"
              : "Welcome to the EarthQuiz beta"}
          </h2>
          {changes.length ? (
            <>
              <h3 className="welcome-sub">What’s new</h3>
              <ul className="welcome-list">
                {changes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}
          <PromptText />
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
                onClick={onNotNow}
              >
                Not now
              </button>
            )}
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => (changed ? void join() : setNaming(true))}
            >
              {busy
                ? "Joining…"
                : changed
                  ? "Stay in the beta"
                  : "Join the beta"}
            </button>
          </div>
          <p className="welcome-links">
            <a href="#/beta">What the beta collects</a>
            {changed ? (
              <>
                {" · "}
                <button type="button" className="text-button" onClick={onLater}>
                  Not now
                </button>
              </>
            ) : null}
          </p>
        </div>
      </div>
    </div>
  );
};
