// Joining, accepting a newer text, and checking membership after an Import: the beta calls that change
// who the tester is. Each is made on the tester's own action, right after they imported a file, or (WM's
// decision, 8 Dec 2026) when EarthQuiz is first opened from a link to a screen other than Home.
import { BETA_TERMS_VERSION, NameKind } from '../api/contract';
import { api, isApiError, makeDeviceKey } from '../api/client';
import { madeUpName } from '../api/names';
import { loadBeta, saveBeta } from '../store/progress';
import { clearLeftMarker } from './state';

/** Shown when joining finds the beta closed (no server yet, or it answers 503). */
export const BETA_CLOSED_NOTE = 'The beta isn’t open yet — you can play as normal and join later from Achievements.';

/** The server isn't there (offline, or the beta isn't open). */
export const betaUnavailable = (error: unknown): boolean => isApiError(error) && (error.code === 'offline' || error.status === 503);

/** Join the beta with the name the tester chose. Throws an ApiError when the server says no (e.g. the name). */
export const joinBeta = async (choice: { name: string; kind: NameKind }): Promise<void> => {
  const key = makeDeviceKey();
  const me = await api.join(key, { name: choice.name, nameKind: choice.kind, termsVersion: BETA_TERMS_VERSION });
  saveBeta({
    key,
    playerId: me.playerId,
    name: me.name,
    nameKind: me.nameKind,
    termsVersion: BETA_TERMS_VERSION,
    acceptedAt: new Date().toISOString(),
  });
  clearLeftMarker();
};

/**
 * Opening EarthQuiz from a link to any screen but Home joins the beta, silently, with a made-up name
 * (WM's decision, 8 Dec 2026). The key and name are stored first (`joinedVia: 'deeplink'`, no player
 * id) so that when the server can't be reached the same join is tried again on the next start; nothing
 * else is sent until the server has answered.
 */
let deepJoin: Promise<void> | null = null;
export const joinFromLink = (): Promise<void> => (deepJoin ??= runJoinFromLink().finally(() => (deepJoin = null)));

const runJoinFromLink = async (): Promise<void> => {
  const stored = loadBeta();
  if (stored && stored.joinedVia !== 'deeplink') return; // joined, declined or asked meanwhile
  if (stored?.playerId) return;
  const key = stored?.key ?? makeDeviceKey();
  const name = stored?.name ?? madeUpName();
  saveBeta({ key, name, nameKind: 'madeup', joinedVia: 'deeplink', nameUnchosen: true });
  try {
    const me = await api.join(key, { name, nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION });
    saveBeta({
      key,
      playerId: me.playerId,
      name: me.name,
      nameKind: me.nameKind,
      termsVersion: BETA_TERMS_VERSION,
      acceptedAt: new Date().toISOString(),
      joinedVia: 'deeplink',
      nameUnchosen: true,
    });
  } catch (error) {
    if (betaUnavailable(error)) return; // tried again on the next start
    // Refused: perhaps this key already joined (the answer was lost), so ask who it is.
    try {
      const me = await api.me(key);
      saveBeta({
        key,
        playerId: me.playerId,
        name: me.name,
        nameKind: me.nameKind,
        termsVersion: me.termsVersion,
        acceptedAt: new Date().toISOString(),
        joinedVia: 'deeplink',
        nameUnchosen: true,
      });
    } catch (again) {
      if (betaUnavailable(again)) return;
      // Not known: a new key and name next time (e.g. the made-up name was refused).
      saveBeta({ joinedVia: 'deeplink', nameUnchosen: true });
    }
  }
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

/**
 * The name step for a tester who joined from a link: keep the made-up name (nothing sent) or choose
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
