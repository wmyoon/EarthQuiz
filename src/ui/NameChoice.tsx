// Choosing a player name (docs/LEADERBOARD-PLAN.md, WM 8 Dec 2026: required on joining): a suggested
// made-up name with Pick another, or the tester's own name (the server's rules apply; its errors are
// shown by the form that uses this). Shared by the join prompt, the name step after a link join, Change
// name and Post my score.
import { useState } from "react";
import type { NameKind } from "../api/contract";
import { madeUpName } from "../api/names";
import "./beta.css";

export type NamePick = { name: string; kind: NameKind };

/** The choice so far: the suggested name (or `initial`), or the own name being typed. */
/**
 * `initialKind` says whether `initial` is the tester's own name: then it is sent back as an own name,
 * not as made-up (sent as made-up, the server refused it and the Daily couldn't be posted; WM, 10 Dec 2026).
 */
export const useNamePick = (initial?: string, initialKind?: NameKind) => {
  const [suggested, setSuggested] = useState(() => initial || madeUpName());
  const [suggestedKind, setSuggestedKind] = useState<NameKind>(initial && initialKind === "own" ? "own" : "madeup");
  const [own, setOwn] = useState("");
  const [typing, setTyping] = useState(false);
  return {
    suggested,
    own,
    typing,
    setOwn,
    setTyping,
    another: () => {
      setSuggested(madeUpName());
      setSuggestedKind("madeup");
    },
    reset: (name?: string, kind?: NameKind) => {
      setSuggested(name || madeUpName());
      setSuggestedKind(name && kind === "own" ? "own" : "madeup");
      setOwn("");
      setTyping(false);
    },
    value: (): NamePick =>
      typing
        ? { name: own.trim(), kind: "own" }
        : { name: suggested, kind: suggestedKind },
  };
};

export type NamePickState = ReturnType<typeof useNamePick>;

/** The name, and the ways to change it. Goes inside a form whose submit takes `pick.value()`. */
export const NameFields = ({ pick }: { pick: NamePickState }) => (
  <>
    {pick.typing ? (
      <label className="field">
        <span>Your own name</span>
        <input
          type="text"
          value={pick.own}
          onChange={(event) => pick.setOwn(event.target.value)}
          minLength={2}
          maxLength={20}
          autoComplete="nickname"
          data-autofocus
          required
        />
        <span className="meta">
          2 to 20 letters, digits, spaces and - ’ . only.
        </span>
      </label>
    ) : (
      <p className="beta-name">
        <strong>{pick.suggested}</strong>
      </p>
    )}
    <div className="beta-name-actions">
      {pick.typing ? (
        <button
          type="button"
          className="text-button"
          onClick={() => pick.setTyping(false)}
        >
          Use a made-up name
        </button>
      ) : (
        <>
          <button type="button" className="text-button" onClick={pick.another}>
            Pick another
          </button>
          <button
            type="button"
            className="text-button"
            onClick={() => pick.setTyping(true)}
          >
            Use my own name
          </button>
        </>
      )}
    </div>
  </>
);
