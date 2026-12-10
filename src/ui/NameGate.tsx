// The name step for a tester who joined by opening a link (WM, 8 Dec 2026: choosing a name is required).
// The link join couldn't ask, so the first time they open Results, Boards or a league this comes first:
// keep the made-up name, pick another, or use their own. Nothing else on the screen until it's done.
import { FormEvent, useState } from "react";
import { errorMessage } from "../api/client";
import { chooseName } from "../beta/membership";
import { activeBeta, useBeta } from "../beta/state";
import { BetaSheet } from "./BetaSheet";
import { NameFields, useNamePick } from "./NameChoice";
import "./beta.css";

export const NAME_STEP_TITLE = "Choose your player name";
export const NAME_STEP_TEXT =
  "It’s shown on the boards and in leagues. You can change it later in Awards.";

export const NameGate = () => {
  const beta = useBeta();
  const needed = Boolean(activeBeta(beta) && beta?.nameUnchosen);
  const pick = useNamePick(beta?.name, beta?.nameKind);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const save = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await chooseName(pick.value());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BetaSheet
      open={needed}
      title={NAME_STEP_TITLE}
      onClose={() => undefined}
      noClose
      required
    >
      <form className="beta-form" onSubmit={(event) => void save(event)}>
        <p>{NAME_STEP_TEXT}</p>
        <NameFields pick={pick} />
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="actions-row">
          <button
            type="submit"
            className="button primary"
            disabled={busy}
            data-autofocus={pick.typing ? undefined : true}
          >
            {busy ? "Saving…" : "Use this name"}
          </button>
        </div>
      </form>
    </BetaSheet>
  );
};
