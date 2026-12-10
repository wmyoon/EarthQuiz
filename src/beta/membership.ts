// Joining, accepting a newer text, and checking membership after an Import: the beta calls that change
// who the tester is. Each is made on the tester's own action, or right after they imported a file.
import { BETA_TERMS_VERSION, NameKind } from '../api/contract';
import { api, isApiError, makeDeviceKey } from '../api/client';
import { loadBeta, saveBeta } from '../store/progress';
import { recordPolicyReadBefore } from './policy';

/** Shown when joining finds the beta closed (the server answers 503). */
export const BETA_CLOSED_NOTE = 'The beta isn’t open yet — you can play as normal and join later from Awards.';

/** The server says the beta isn't open. Not being able to reach it is something else: that can be tried again. */
export const betaClosed = (error: unknown): boolean => isApiError(error) && error.status === 503;

/** Kept while joining is retried: if an answer was lost, the same key finds the account just made, not a second one. */
let joinKey: string | null = null;

/** Join the beta with the name the tester chose. Throws an ApiError when the server says no (e.g. the name). */
export const joinBeta = async (choice: { name: string; kind: NameKind }): Promise<void> => {
  const key = (joinKey ??= makeDeviceKey());
  const me = await api.join(key, { name: choice.name, nameKind: choice.kind, termsVersion: BETA_TERMS_VERSION });
  saveBeta({
    key,
    playerId: me.playerId,
    name: me.name,
    nameKind: me.nameKind,
    termsVersion: BETA_TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
  });
  joinKey = null;
  recordPolicyReadBefore();
};

/** Accept the current text (the tester was asked again). A key the server no longer knows is dropped. */
export const acceptTerms = async (): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  try {
    await api.accept(beta.key, BETA_TERMS_VERSION);
  } catch (error) {
    if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised')) {
      saveBeta(undefined);
      return;
    }
    throw error;
  }
  saveBeta({ ...beta, termsVersion: BETA_TERMS_VERSION, acceptedAt: new Date().toISOString() });
  recordPolicyReadBefore();
};

/**
 * After an Import: an old backup can hold a device key the server no longer knows (the tester left).
 * Then the key is dropped and the player is treated as not in the beta. Offline: checked another time.
 */
export const checkMembership = async (): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  try {
    const me = await api.me(beta.key);
    const current = loadBeta();
    if (current?.key === beta.key) saveBeta({ ...current, playerId: me.playerId, name: me.name, nameKind: me.nameKind });
  } catch (error) {
    if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised') && loadBeta()?.key === beta.key) saveBeta(undefined);
  }
};

/**
 * The name step for a tester who joined from a link (until 10 Dec 2026, when links began to ask): keep the made-up name (nothing sent) or choose
 * another / their own (PATCH /api/player). Throws an ApiError when the server says no.
 */
export const chooseName = async (choice: { name: string; kind: NameKind }): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  if (choice.kind === beta.nameKind && choice.name === beta.name) {
    saveBeta({ ...beta, nameUnchosen: undefined });
    return;
  }
  const me = await api.rename(beta.key, choice.name, choice.kind);
  saveBeta({ ...(loadBeta() ?? beta), name: me.name, nameKind: me.nameKind, nameUnchosen: undefined });
};
