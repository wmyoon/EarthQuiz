// Joining, accepting a newer text, and checking membership after an Import: the beta calls that change
// who the tester is. Each is made only on the tester's own action (or right after they imported a file).
import { BETA_TERMS_VERSION } from '../api/contract';
import { api, isApiError, makeDeviceKey } from '../api/client';
import { madeUpName } from '../api/names';
import { loadBeta, saveBeta } from '../store/progress';

/** Shown when joining finds the beta closed (no server yet, or it answers 503). */
export const BETA_CLOSED_NOTE = 'The beta isn’t open yet — you can play as normal and join later from Results.';

/** The server isn't there (offline, or the beta isn't open). */
export const betaUnavailable = (error: unknown): boolean => isApiError(error) && (error.code === 'offline' || error.status === 503);

/** Join the beta: a new device key and a made-up name. Throws an ApiError when the server says no. */
export const joinBeta = async (): Promise<void> => {
  const key = makeDeviceKey();
  const me = await api.join(key, { name: madeUpName(), nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION });
  saveBeta({
    key,
    playerId: me.playerId,
    name: me.name,
    nameKind: me.nameKind,
    termsVersion: BETA_TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
  });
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
