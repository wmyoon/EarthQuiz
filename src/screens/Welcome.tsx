// The beta's join prompt (WM, 8 Dec 2026): a small see-through
// window over Games or Home. First launch is a welcome: what the app offers, then one small line with the agreement
// and the data policy link (WM, 10 Dec 2026). No "For adults (18+)" there since 21 Dec 2026 (WM): it made the app look
// like an adults-only product; the About page still says the beta is for adults. Shown before anything is sent. When what
// the beta records has changed, it asks again with the privacy text instead: stay or leave, with no "Not now" (WM,
// 26 Dec 2026: it was confusing; until then it put the question off for the visit). Joining is the agreement.
// No name is asked for (WM, 20 Dec 2026): that waits until a league is started or joined. So only someone who came
// by a league's invitation gets the name step here, as they're joining one.
// Not now: on first launch the app doesn't start (Root sends the tab away).
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from "react";
import type { LeagueInvitation } from "../api/contract";
import { api, errorMessage, isApiError } from "../api/client";
import { acceptInvite } from "../beta/invite";
import {
  acceptTerms,
  importOnWelcome,
  joinBeta,
  lessProgressNote,
} from "../beta/membership";
import { policyLink } from "../beta/policy";
import { recordPress } from "../beta/records";
import { changesSince } from "../beta/state";
import { boardWords, LEAGUE_HELP, LEAGUE_SENDS, playerCount } from "../beta/text";
import { joinWindowDeclined, joinWindowShown } from "../beta/visits";
import { BetaState, loadStore } from "../store/progress";
import { Icon } from "../ui/Icon";
import { LeaveBeta } from "../ui/LeaveBeta";
import { NameFields, useNamePick } from "../ui/NameChoice";
import { NAME_STEP_TITLE } from "../ui/NameGate";
import { Trophy } from "../ui/Trophy";
import "../ui/beta.css";

type Props = {
  /** Joined on an older text: asked again, with Leave offered. */
  changed: boolean;
  beta: BetaState | undefined;
  /** Came by a league's invite link (its code): the welcome is that invitation (WM, 11 Dec 2026). */
  invite?: string;
  /** Not now, on the first question (nothing is stored). */
  onNotNow: () => void;
  /** Joined, or accepted the changed text. If that fails, the window stays: no playing without joining. */
  onDone: () => void;
  /**
   * A backup's progress has just been put on this device (the window's "Import your progress"). `accountTaken`: with
   * the file's own account, which is played here from now on (one copy plays, beta/moved.ts).
   */
  onImported: (accountTaken: boolean) => void;
};

/** The welcome's overview of the app (WM, 10 Dec 2026; Compete, 11 Dec 2026), word for word. Each line has one of the
 * app's own icons, not an emoji (WM, 21 Dec 2026): Play's, a calendar, Results' trophy and Learn's globe. */
const FEATURES = [
  ["play", "Play", "quick geography games, from pinning places on a map to naming them by shape"],
  ["calendar", "The Daily", "five new questions every day, the same for everyone"],
  ["results", "Compete", boardWords().compete],
  ["learn", "Explore", "read up on places and fill your passport with stamps"],
] as const;

const WelcomeText = () => (
  <>
    <ul className="welcome-features" role="list">
      {FEATURES.map(([icon, title, text]) => (
        <li key={title}>
          <span className="welcome-icon">
            <Icon name={icon} />
          </span>
          <span>
            <strong>{title}:</strong> {text}
          </span>
        </li>
      ))}
    </ul>
    <p>You’re one of the first to play, so tell me what you think!</p>
  </>
);

/**
 * The way in for someone who already plays (WM, 18 Dec 2026), word for word; the offer itself is in the window. On the
 * welcome since 20 Dec 2026, as joining has no name step; someone invited to a league still meets it there.
 */
const FILE_GONE_NAMING = "EarthQuiz can’t find the beta account in this file. Choose a name to join again; your progress will be imported.";
const FILE_GONE = "EarthQuiz can’t find the beta account in this file. Join the beta again; your progress will be imported.";
const FILE_OFFLINE = "Connect to the internet to import your progress.";

/** Asked again, when what the beta records has changed: the privacy text in full. */
const PromptText = () => (
  <>
    <p>
      EarthQuiz records how you play (visits, games, scores, settings,
      feedback, your player name, errors and type of device) to help improve
      it. Never your email or exact location.
    </p>
    <p>
      It’s kept for up to 12 months. Leave any time in Settings and it’s all
      deleted, here and on the server.
    </p>
  </>
);

export const Welcome = ({
  changed,
  beta,
  invite,
  onNotNow,
  onDone,
  onImported,
}: Props) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Accepting a league's invitation asks for a name first, then joins with it. Nobody else is asked here.
  const [naming, setNaming] = useState(false);
  const pick = useNamePick();
  // The name in a backup whose account has gone: they join with it again, without being asked.
  const [keepName, setKeepName] = useState(false);
  // A backup chosen in the window (WM, 18 Dec 2026). `backup`: one whose account the server no longer has, brought
  // in once they've joined; until then nothing of it is kept on this device.
  const [backup, setBackup] = useState<string>();
  const [fileNote, setFileNote] = useState("");
  // A file with less progress than this device still holds: it says so, and waits for Import (WM, 18 Dec 2026).
  const [lesser, setLesser] = useState<string>();
  // Signed out here by the server with progress still on this device: an import would replace it, so it says so.
  const [hasProgress] = useState(() => (loadStore().xp ?? 0) > 0);
  // The league they're invited to: undefined until the answer comes, null if its link no longer works (then it's
  // the plain welcome). Nothing about them is sent: only the code in the link.
  const [invitation, setInvitation] = useState<LeagueInvitation | null>();
  useEffect(() => {
    if (!invite || changed) return undefined;
    let live = true;
    api
      .leagueInvitation(null, invite)
      .then((found) => live && setInvitation(found))
      .catch((e: unknown) => live && isApiError(e) && e.code === "not_found" && setInvitation(null));
    return () => {
      live = false;
    };
  }, [invite, changed]);
  const invited = Boolean(invite) && !changed && invitation !== null;
  const windowRef = useRef<HTMLElement | null>(null);
  // A modal window: focus moves into it (everything behind it is inert); its name is read out.
  useEffect(() => {
    windowRef.current?.focus({ preventScroll: true });
  }, [naming]);

  useEffect(() => {
    if (!changed) joinWindowShown();
  }, [changed]);

  const join = async (event?: FormEvent): Promise<void> => {
    event?.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (changed) await acceptTerms();
      else {
        if (invited) acceptInvite(invite ?? null); // the league's page joins it as soon as they're in (LeagueInvite)
        const named = invited || keepName ? pick.value() : undefined;
        await joinBeta(named, backup).catch((e: unknown) => {
          // A backup's name the server won't take any more: they join without one, like anyone new.
          if (invited || !named || !isApiError(e) || e.code !== "name_rejected") throw e;
          return joinBeta(undefined, backup);
        });
        if (backup) {
          recordPress("import");
          onImported(false); // a new account, with the file's progress: no other copy has been left behind
        }
      }
      onDone();
    } catch (e) {
      acceptInvite(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const importFile = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const text = await file.text();
    const less = hasProgress ? lessProgressNote(text) : null;
    if (!less) return bringIn(text);
    setError("");
    setFileNote(less);
    setLesser(text);
  };

  const bringIn = async (text: string): Promise<void> => {
    setLesser(undefined);
    setBusy(true);
    setError("");
    setFileNote("Checking the file…");
    try {
      if (invited) acceptInvite(invite ?? null); // as on joining: the league's page joins it once they're in
      const result = await importOnWelcome(text);
      if (result.state === "moved") {
        recordPress("import");
        onImported(true);
        onDone(); // the welcome closes by itself: this device is in the beta again
        return;
      }
      acceptInvite(null);
      if (result.state === "invalid") {
        setFileNote("");
        setError(result.error);
        return;
      }
      setBackup(text);
      if (result.name) pick.reset(result.name);
      setKeepName(Boolean(result.name));
      setFileNote(invited ? FILE_GONE_NAMING : FILE_GONE);
    } catch (e) {
      acceptInvite(null);
      setFileNote("");
      setError(isApiError(e) && e.code === "offline" ? FILE_OFFLINE : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const overlay = invited ? "join-overlay join-invite" : "join-overlay";
  const changes = changed ? changesSince(beta?.termsVersion ?? 0) : [];
  // A link in the line, not a button (WM, 18 Dec 2026): most people here are new, and it isn't for them.
  const importOffer = (
    <div className="welcome-import">
      <p className="meta welcome-import-offer">
        Played EarthQuiz before?{" "}
        <label className="welcome-import-link">
          Import your progress
          <input
            type="file"
            accept="application/json,.json"
            className="sr-only"
            onChange={(event) => void importFile(event)}
            disabled={busy}
          />
        </label>{" "}
        to keep your name, scores and leagues.
        {hasProgress ? " Importing replaces the progress on this device." : null}
      </p>
      {fileNote ? (
        <p className="meta" role="status">
          {fileNote}
        </p>
      ) : null}
      {lesser ? (
        <div className="mini-buttons">
          <button
            type="button"
            className="mini-button"
            onClick={() => {
              setLesser(undefined);
              setFileNote("");
            }}
          >
            Cancel
          </button>
          <button type="button" className="mini-button" onClick={() => void bringIn(lesser)}>
            Import
          </button>
        </div>
      ) : null}
    </div>
  );
  if (naming) {
    return (
      <div className={overlay}>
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
            <p>{boardWords().name}</p>
            <NameFields pick={pick} />
            <p className="meta">{LEAGUE_SENDS}</p>
            {importOffer}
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
                {busy ? "Joining…" : "Join the league"}
              </button>
            </div>
          </div>
        </form>
      </div>
    );
  }
  return (
    <div className={overlay}>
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
        {/* A changed text can be longer than a phone shows: focusable, as in GlassDialog, so the keyboard can scroll it (Safari). */}
        <div className="welcome-text" tabIndex={changed ? 0 : undefined}>
          {invited ? (
            <div className="league-welcome">
              <Trophy />
              <p>You’re invited to join</p>
              <h2 id="join-title" className="league-name">
                {invitation?.name ?? "A friend’s league"}
              </h2>
              {invitation ? (
                <p className="meta">{playerCount(invitation.members)}</p>
              ) : null}
              <p>{LEAGUE_HELP.invited}</p>
            </div>
          ) : (
            <>
          <h2 id="join-title">
            {changed ? (
              "EarthQuiz beta update"
            ) : (
              <>
                Welcome to EarthQuiz! <sup className="welcome-beta">beta</sup>
              </>
            )}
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
              {changed ? <PromptText /> : <WelcomeText />}
              {changed ? null : importOffer}
            </>
          )}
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
                  joinWindowDeclined();
                  onNotNow();
                }}
              >
                Not now
              </button>
            )}
            <button
              type="button"
              className="button primary"
              disabled={busy}
              onClick={() => (invited ? setNaming(true) : void join())}
            >
              {busy
                ? "Joining…"
                : changed
                  ? "Stay in the beta"
                  : invited
                    ? "Accept"
                    : "Join the beta"}
            </button>
          </div>
          {changed ? (
            <p className="welcome-links">
              <a href="#/beta" onClick={() => policyLink("changed")}>
                Data policy
              </a>
            </p>
          ) : (
            // The agreement's words are WM's choice (29 Dec 2026): "collecting data on how you play" sounded scary.
            <p className="welcome-terms">
              By joining, you agree to share how you play with EarthQuiz, to
              help make it better.{" "}
              <a href="#/beta" onClick={() => policyLink("welcome")}>
                Data policy
              </a>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
