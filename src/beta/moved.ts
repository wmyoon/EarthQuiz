// One copy plays (WM, 27 Dec 2026). An iPhone keeps Safari's storage apart from a Home Screen app's, so a player who
// imported their progress into the app had the same account in two places that couldn't be told apart, each with its
// own progress, and a Daily could be played in both. Now an import is a move: the copy that imports takes the account
// (beta/membership.ts, takeAccount), and the copy left behind says where to play (screens/Moved.tsx) once the server
// has told it so. With no connection a copy can't know, and plays on.
//
// What this copy knows is kept with the account (BetaState): `moves`, the count of the account's moves it holds, and
// `moved`, set once the server has said the account went elsewhere. Neither is ever in an exported file.
import type { Moved } from '../api/contract';
import { type BetaState, loadBeta, saveBeta } from '../store/progress';

/**
 * The count this copy holds, for a call made with `key`. Null for another account's key (a file's, or the one a device
 * left behind): no count goes with those, and the server takes none to be 0.
 */
export const moveHeld = (key: string | null | undefined): number | null => {
  const beta = loadBeta();
  return key && beta?.key === key ? (beta.moves ?? 0) : null;
};

/** `moved` as the server sends it, or null if it isn't that. */
export const movedFrom = (value: unknown): Moved | null => {
  const raw = value as Partial<Moved> | null;
  return raw && typeof raw === 'object' && typeof raw.at === 'string' && typeof raw.home === 'boolean' ? { at: raw.at, home: raw.home } : null;
};

const same = (a: Moved | undefined, b: Moved | undefined): boolean => a?.at === b?.at && a?.home === b?.home;

/**
 * The server's word on the account `key`, from any answer that carries it: it has moved (`moved`), or this copy holds
 * it (null). Saved only when it differs, and only for this copy's own account.
 */
export const noteMoved = (key: string | null | undefined, moved: Moved | null): void => {
  const beta = loadBeta();
  if (!key || beta?.key !== key || same(beta.moved, moved ?? undefined)) return;
  saveBeta({ ...beta, moved: moved ?? undefined });
};

/** Whether this copy has been told its account is played elsewhere. */
export const isMoved = (beta: BetaState | undefined = loadBeta()): beta is BetaState & { key: string; moved: Moved } => Boolean(beta?.key && beta.moved);
