// Asking, as EarthQuiz opens, whether the server still has this device's account (WM, 19 Dec 2026). An unused account, or
// a duplicate, can be deleted from the reports site, and any after 12 months. Its player used to find out about two
// seconds into a game, when the first record of play was refused; now the welcome is there before they start.
import { utcDayOf } from '../lib/days';
import { loadStore } from '../store/progress';

/**
 * Only when nothing has been saved here today. Playing saves, and an account that has played today isn't one that gets
 * deleted. An answer is saved too, so it's asked once a day at most; with no answer, the next time EarthQuiz opens.
 */
export const accountCheckDue = (now = Date.now()): boolean => {
  const { beta, savedAt } = loadStore();
  return Boolean(beta?.key) && savedAt.slice(0, 10) !== utcDayOf(now);
};

/** If the account has gone, its key is dropped and the welcome shows; progress on this device stays. */
export const checkAccountOnOpen = (): void => {
  if (!accountCheckDue()) return;
  void import('./membership').then((membership) => membership.checkMembership()).catch(() => undefined);
};
