// Choosing a player name (WM, 20 Dec 2026: when a first league is started or joined, no
// longer on joining the beta): one box, already
// filled in with a made-up name to keep, swap with a button or type over (WM, 11 Dec 2026: no text links).
// The server's rules apply; its errors are shown by the form that uses this. Shared by the welcome
// (someone invited to a league), the windows that start or join one, NameGate, Change name and posting to the public
// boards.
import { useState } from "react";
import type { NameKind } from "../api/contract";
import {
  isMadeUpName,
  madeUpName,
  normaliseName,
  OWN_NAME_MAX,
} from "../api/names";
import "./beta.css";

export type NamePick = { name: string; kind: NameKind };

/** The choice so far, starting from `initial` or a made-up name. */
export const useNamePick = (initial?: string) => {
  const [name, setName] = useState(() => initial || madeUpName());
  return {
    name,
    setName,
    another: () => setName(madeUpName()),
    reset: (to?: string) => setName(to || madeUpName()),
    /** Anything not from the made-up list is sent as the tester's own (WM, 10 Dec 2026: sent as made-up, the server refused it). */
    value: (): NamePick => {
      const chosen = normaliseName(name);
      return { name: chosen, kind: isMadeUpName(chosen) ? "madeup" : "own" };
    },
  };
};

export type NamePickState = ReturnType<typeof useNamePick>;

/** The name's box, and Suggest (another) beside it. Goes inside a form whose submit takes `pick.value()`. */
export const NameFields = ({ pick }: { pick: NamePickState }) => {
  const chosen = normaliseName(pick.name);
  // Made-up names can be up to 22 characters, so the box allows 24; an own name is told its limit before sending
  // (audit C-12, 13 Dec 2026).
  const tooLong = !isMadeUpName(chosen) && [...chosen].length > OWN_NAME_MAX;
  return (
    <div className="name-fields">
      <label className="field">
        <span>Player name</span>
        <input
          type="text"
          value={pick.name}
          onChange={(event) => pick.setName(event.target.value)}
          onFocus={(event) => event.target.select()} // typing replaces the suggestion
          minLength={2}
          maxLength={24}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          required
        />
      </label>
      {tooLong ? (
        <p className="meta" role="status">
          Your own name can be up to {OWN_NAME_MAX} characters.
        </p>
      ) : null}
      {/* Beside the box (WM, 18 Dec 2026), so short: the longest made-up name still fits on the narrowest phone. */}
      <button type="button" className="button secondary" aria-label="Suggest another" onClick={pick.another}>
        Suggest
      </button>
    </div>
  );
};
