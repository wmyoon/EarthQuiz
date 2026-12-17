// Joining, accepting a newer text, and checking membership after an Import: the beta calls that change
// who the tester is. Each is made on the tester's own action, or right after they imported a file.
import { BETA_TERMS_VERSION, Me, NameKind } from '../api/contract';
import { api, isApiError, makeDeviceKey } from '../api/client';
import { BetaState, importProgress, loadBeta, saveBeta } from '../store/progress';
import { recordPolicyReadBefore } from './policy';

/**
 * A failure that may well be over in a moment: no connection (a phone just woken), or a 503 page from Cloudflare.
 * A 503 with our own error in it is the server saying the beta isn't open.
 */
const passing = (error: unknown): boolean =>
  isApiError(error) &&
  (error.code === 'offline' || (error.status === 503 && typeof (error.body as { error?: unknown } | null)?.error !== 'string'));
const RETRY_AFTER_MS = 1000;

/** Kept while joining is retried: if an answer was lost, the same key finds the account just made, not a second one. */
let joinKey: string | null = null;

/** Join the beta with the name the tester chose. Throws an ApiError when the server says no (e.g. the name). */
export const joinBeta = async (choice: { name: string; kind: NameKind }): Promise<void> => {
  const key = (joinKey ??= makeDeviceKey());
  const ask = () => api.join(key, { name: choice.name, nameKind: choice.kind, termsVersion: BETA_TERMS_VERSION });
  const me = await ask().catch(async (error: unknown) => {
    if (!passing(error)) throw error;
    await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
    return ask();
  });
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
 * The account a key belongs to, as the server has it now. Null when the server doesn't know it: the tester left, or the
 * backup is from another site (staging's accounts aren't the live site's). Throws an ApiError when there's no answer.
 */
export const findAccount = async (key: string): Promise<Me | null> => {
  try {
    return await api.me(key);
  } catch (error) {
    if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised')) return null;
    throw error;
  }
};

/**
 * After an Import that kept this device's account: it can have been deleted elsewhere. Then the key is dropped and the
 * player is treated as not in the beta. Offline: checked another time.
 */
export const checkMembership = async (): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  const me = await findAccount(beta.key).catch(() => undefined);
  const current = loadBeta();
  if (me === undefined || current?.key !== beta.key) return;
  saveBeta(me ? { ...current, playerId: me.playerId, name: me.name, nameKind: me.nameKind } : undefined);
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

/**
 * A backup from another account, and the tester chose the name in it. They get that name, and never sign up again (WM,
 * 17 Dec 2026: when the server didn't know the file's account, this device's own was dropped as well). The account comes
 * with the name if the server has it; if not, this device keeps its own, which takes the name. Throws an ApiError, with
 * nothing imported, when there's no connection or the name is refused (one change a day).
 */
export const importWithItsName = async (text: string, file: BetaState): Promise<void> => {
  const account = file.key ? await findAccount(file.key) : null;
  if (account) {
    importProgress(text, 'file');
    saveBeta({ ...file, ...account, nameUnchosen: undefined });
  } else {
    await chooseName({ name: file.name ?? '', kind: file.nameKind ?? 'madeup' });
    importProgress(text, 'device');
  }
};
