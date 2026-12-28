// Joining, accepting a newer text, and checking membership after an Import: the beta calls that change
// who the tester is. Each is made on the tester's own action, or right after they imported a file.
import { BETA_TERMS_VERSION, ClaimResponse, LeagueSummary, Me, MeResponse, NameKind } from '../api/contract';
import { api, ApiError, isApiError, makeDeviceKey, OFFLINE_MESSAGE } from '../api/client';
import { BetaState, importProgress, loadBeta, loadStore, parseProgressFile, saveBeta } from '../store/progress';
import { forgetAnswers } from './answers';
import { recordPolicyReadBefore } from './policy';
import { fromHomeScreen } from './visitRecord';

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

/**
 * Join the beta. No name is asked for (WM, 20 Dec 2026): it's chosen when a league is started or joined (chooseName), so
 * `choice` is only there for someone joining from a league's invitation, or bringing a name back with a backup. Throws an
 * ApiError when the server says no (e.g. the name).
 * `backup`: a file they chose on the welcome whose account the server no longer has (importOnWelcome); its progress
 * comes in once they've joined, under the new account.
 */
export const joinBeta = async (choice?: { name: string; kind: NameKind }, backup?: string): Promise<void> => {
  const key = (joinKey ??= makeDeviceKey());
  const ask = () => api.join(key, { ...(choice ? { name: choice.name, nameKind: choice.kind } : {}), termsVersion: BETA_TERMS_VERSION });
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
  if (backup) importProgress(backup, 'device');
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
      forgetAnswers();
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
export const findAccount = async (key: string): Promise<MeResponse | null> => {
  try {
    return await api.me(key);
  } catch (error) {
    if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised')) return null;
    throw error;
  }
};

/**
 * One copy plays (beta/moved.ts): this copy takes the account `key`, as the server has it now, and is given the count
 * of the account's moves that it holds from here on. Every other copy of the account is left behind, and says where to
 * play the next time the server answers it. Null when the server doesn't know the account (see findAccount). Throws an
 * ApiError when there's no answer: the caller then writes nothing.
 */
export const takeAccount = async (key: string): Promise<ClaimResponse | null> => {
  try {
    return await api.claim(key, fromHomeScreen());
  } catch (error) {
    if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised')) return null;
    throw error;
  }
};

/**
 * This copy takes its own account. "Play here" on a copy the account has moved away from (screens/Moved.tsx): it takes
 * it back, with the progress it has. And Settings' Import of a file for the account this copy already has
 * (ui/ProgressFile.tsx): the progress just brought in is played here from now on. Throws an ApiError when the server
 * says no or doesn't answer; a key it no longer knows is dropped, as anywhere.
 */
export const playHere = async (): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  const account = await takeAccount(beta.key);
  const current = loadBeta();
  if (current?.key !== beta.key) return;
  if (!account) {
    forgetAnswers();
    saveBeta(undefined);
    return;
  }
  saveBeta({ ...current, playerId: account.playerId, name: account.name, nameKind: account.nameKind, moves: account.moves, moved: undefined });
};

/**
 * After an Import that kept this device's account, and as EarthQuiz opens (accountCheck.ts): it can have been deleted
 * elsewhere. Then the key is dropped and the player is treated as not in the beta. It can also have moved to another
 * copy of EarthQuiz (beta/moved.ts): the answer says so, and Root shows where to play. Offline: checked another time.
 */
export const checkMembership = async (): Promise<void> => {
  const beta = loadBeta();
  if (!beta?.key) return;
  const me = await findAccount(beta.key).catch(() => undefined);
  const current = loadBeta();
  if (me === undefined || current?.key !== beta.key) return;
  if (!me) forgetAnswers(); // deleted elsewhere: what was held for the totals goes with the key
  saveBeta(me ? { ...current, playerId: me.playerId, name: me.name, nameKind: me.nameKind, moved: me.moved } : undefined);
};

/**
 * A first name, chosen as a league is started or joined (WM, 20 Dec 2026). Also the name step for a tester who joined from
 * a link (until 10 Dec 2026, when links began to ask): keep the made-up name (nothing sent) or choose another / their own
 * (PATCH /api/player). Throws an ApiError when the server says no.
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
  const account = file.key ? await takeAccount(file.key) : null;
  if (account) {
    importProgress(text, 'file');
    saveBeta({ ...file, ...account, nameUnchosen: undefined });
  } else {
    await chooseName({ name: file.name ?? '', kind: file.nameKind ?? 'madeup' });
    importProgress(text, 'device');
  }
};

/** How long the welcome waits to hear about a file's account before saying there's no connection. */
const FILE_ANSWER_MS = 8000;

/** `moved`: the file's account and progress are on this device. `join`: they sign up, and the file comes in then (joinBeta). */
export type WelcomeImport = { state: 'moved' } | { state: 'join'; name?: string } | { state: 'invalid'; error: string };

/**
 * A backup chosen on the welcome, before joining (WM, 18 Dec 2026). Someone moving to another browser, or to the app on
 * the Home Screen, used to sign up there first: a second account, and then a question about which of the two to keep.
 * Here the file's account simply moves to this device, as the server has it now, and nobody signs up: no second account
 * is made, and the leagues come with it (the server keeps them by account). If the server doesn't know the account (they
 * left, or the file is from another site), nothing is written: they choose a name and join. Throws an ApiError, with
 * nothing written, when there's no answer.
 * Since 27 Dec 2026 it is a move in full (beta/moved.ts): the copy the file came from stops playing, and says to play here.
 */
export const importOnWelcome = async (text: string): Promise<WelcomeImport> => {
  const parsed = parseProgressFile(text);
  if (!parsed.ok) return { state: 'invalid', error: parsed.error };
  const file = parsed.store.beta;
  if (!file?.key) return { state: 'join' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ApiError('offline', 0, OFFLINE_MESSAGE)), FILE_ANSWER_MS);
  });
  // The account moves here in the one step (takeAccount): the copy it was exported from is left behind from now on.
  const account = await Promise.race([takeAccount(file.key), late]).finally(() => clearTimeout(timer));
  if (!account) return { state: 'join', name: file.name };
  importProgress(text, 'file');
  saveBeta({ ...file, ...account, nameUnchosen: undefined });
  return { state: 'moved' };
};

/**
 * A file with less progress than this device has (WM, 18 Dec 2026): importing replaces, never merges, so the player is
 * told before it does. XP only ever goes up, so it's the measure; the store's own date changes with every setting.
 * Null when the file has as much or more, or can't be read (the import says why).
 */
export const lessProgressNote = (text: string): string | null => {
  const parsed = parseProgressFile(text);
  if (!parsed.ok) return null;
  const [here, inFile] = [loadStore().xp ?? 0, parsed.store.xp ?? 0];
  const xp = (n: number): string => n.toLocaleString('en-US');
  return here > inFile ? `This device has more progress than this file (${xp(here)} XP here, ${xp(inFile)} XP in the file).` : null;
};

/** Said by Settings' Import when the file's account went in the moment between asking about it and importing. */
export const FILE_ACCOUNT_GONE = 'EarthQuiz can’t find the beta account in this file any more. Choose the file again.';
const fail = (error: ApiError): never => {
  throw error;
};

/** The server said no to these, and to nothing else: the reason a league couldn't be joined, not a failure. */
const refused = (error: unknown, ...codes: string[]): boolean => isApiError(error) && codes.includes(error.code);

/**
 * Settings' Import, for a file whose account the server has and this device's isn't (WM, 18 Dec 2026). The device moves
 * to the file's account without a question, as on the welcome, and what the device's own account had is not lost:
 *   1. the device takes the file's progress and account, and notes the key of the account it had (`leftBehind`);
 *   2. the file's account joins every league that account is in (membership only: scores stay with whoever posted them);
 *   3. that account, which nobody can reach any more, is deleted, so it doesn't stay on league tables as a second copy
 *      of the same player. A league it filled the last place of is joined after that.
 * Before step 1 the file's account moves to this copy (takeAccount; one copy plays), and where it was played before says
 * to play here. Throws an ApiError, with nothing written, if that can't be done.
 * Steps 2 and 3 are finishSwitch. Returns the names of leagues that couldn't be joined (the file's account is in as many
 * as it may be, or the league is full); `pending` when steps 2 and 3 couldn't be done now and will be tried again each
 * time EarthQuiz opens (no connection, or the file's account has a newer data policy to accept first).
 */
export const switchToFileAccount = async (text: string, file: BetaState & { key: string }, account: Me): Promise<{ missed: string[]; pending: boolean }> => {
  const device = loadBeta();
  const old = device?.key && device.key !== file.key ? device.key : undefined;
  // The file's account moves to this copy (takeAccount), before anything is written. Gone since it was asked about a
  // moment ago: nothing is written, and choosing the file again finds it so.
  const taken = (await takeAccount(file.key)) ?? fail(new ApiError('not_joined', 401, FILE_ACCOUNT_GONE));
  importProgress(text, 'file');
  saveBeta({ ...file, ...account, ...taken, nameUnchosen: undefined, leftBehind: old });
  if (!old) return { missed: [], pending: false };
  const missed = await finishSwitch().catch(() => null);
  return { missed: missed ?? [], pending: Boolean(loadBeta()?.leftBehind) };
};

/** One at a time: the app also tries when it opens, and whenever the beta state changes (Root). */
let finishing: Promise<string[] | null> | null = null;

/**
 * The rest of a switch (switchToFileAccount, steps 2 and 3), for the account this device left behind. Safe to run again
 * after stopping anywhere: a league already joined is joined, and an account already deleted is gone. Returns the names
 * of leagues that couldn't be joined; null when there's nothing to finish, or it must wait (an older data policy to
 * accept on this device). Throws an ApiError when there's no answer: `leftBehind` stays, for the next time.
 */
export const finishSwitch = (): Promise<string[] | null> => {
  finishing ??= finish().finally(() => {
    finishing = null;
  });
  return finishing;
};

const finish = async (): Promise<string[] | null> => {
  const beta = loadBeta();
  const old = beta?.leftBehind;
  if (!beta?.key || !old) return null;
  if ((beta.termsVersion ?? 0) < BETA_TERMS_VERSION) return null; // asked to accept first (Welcome); then this runs again
  const key = beta.key;
  const settled = (): void => {
    const now = loadBeta();
    if (now?.leftBehind === old) saveBeta({ ...now, leftBehind: undefined });
  };
  const missed: LeagueSummary[] = [];
  const full: LeagueSummary[] = [];
  // Its leagues. If the server won't list them, it has gone already, or it has an older data policy that nobody can
  // accept for it now: then there's nothing to carry over, and what's left of it is still deleted.
  const theirs = await api.myLeagues(old).then(
    (answer) => answer.leagues,
    (error: unknown) => {
      if (refused(error, 'terms_outdated', 'not_joined', 'unauthorised')) return [];
      throw error;
    },
  );
  if (theirs.length) {
    // A league shows a name. If this account has none yet, it takes the one those leagues know the player by.
    if (!loadBeta()?.name) {
      const was = await findAccount(old);
      if (was?.name) {
        await chooseName({ name: was.name, kind: was.nameKind }).catch((error: unknown) => {
          if (!refused(error, 'name_rejected')) throw error;
        });
      }
    }
    const already = new Set((await api.myLeagues(key)).leagues.map((league) => league.code));
    for (const league of theirs.filter((each) => !already.has(each.code))) {
      try {
        await api.joinLeague(key, league.code);
      } catch (error) {
        if (refused(error, 'league_full')) full.push(league);
        else if (refused(error, 'too_many_leagues', 'not_found', 'name_needed')) missed.push(league);
        else throw error;
      }
    }
  }
  try {
    await api.leave(old);
  } catch (error) {
    if (!refused(error, 'not_joined', 'unauthorised')) throw error;
  }
  settled();
  for (const league of full) {
    const joined = await api.joinLeague(key, league.code).then(
      () => true,
      () => false,
    );
    if (!joined) missed.push(league);
  }
  return missed.map((league) => league.name);
};
