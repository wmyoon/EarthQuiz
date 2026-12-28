// Asking, as EarthQuiz opens, whether the server still has this device's account (WM, 19 Dec 2026). An unused account, or
// a duplicate, can be deleted from the reports site, and any after 12 months. Its player used to find out about two
// seconds into a game, when the first record of play was refused; now the welcome is there before they start.
import { utcDayOf } from '../lib/days';
import { loadStore } from '../store/progress';

/**
 * Only when nothing has been saved here today. Playing saves, and an account that has played today isn't one that gets
 * deleted. An answer is saved too, so it's asked once a day at most; with no answer, the next time EarthQuiz opens.
 * But always from a copy that has exported its progress (one copy plays, beta/moved.ts): that file can be imported
 * into another copy at any time, the same day most of all, and this copy should then say so before a game is begun.
 */
export const accountCheckDue = (now = Date.now()): boolean => {
  const { beta, savedAt } = loadStore();
  return Boolean(beta?.key) && (savedAt.slice(0, 10) !== utcDayOf(now) || beta?.exported === true);
};

/** A copy that has exported asks again when it is brought back to the front, but not more often than this. */
const AGAIN_AFTER_MS = 60_000;
let asked = 0;

const ask = (): void => {
  if (!accountCheckDue()) return;
  asked = Date.now();
  void import('./membership').then((membership) => membership.checkMembership()).catch(() => undefined);
};

/**
 * If the account has gone, its key is dropped and the welcome shows; progress on this device stays. If it has moved to
 * another copy, this one says where to play. A tab left open is asked about when it is looked at again: on an iPhone,
 * Safari keeps the page as it was while its player imports the file into the app on the Home Screen.
 */
export const checkAccountOnOpen = (): void => {
  ask();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - asked >= AGAIN_AFTER_MS) ask();
  });
};
