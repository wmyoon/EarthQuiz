// The words of "one copy plays" (beta/moved.ts), in one place so that the page, the windows and their tests read the
// same sentences. `toHome`: the account went into an app on a Home Screen, and this copy is a browser on a phone or
// tablet, so "your Home Screen" is this device's. Anything else (a computer, another device's app) is "there".
//
// Drafts by Claude, 27 Dec 2026: WM chose the layout that day; each sentence still needs WM's own yes.
import type { ProgressStore } from '../store/progress';

/** "27 December", with the year when it isn't this one. Null for a time that can't be read. */
export const dayWords = (iso: string | undefined, now = new Date()): string | null => {
  const at = new Date(iso ?? '');
  if (!iso || Number.isNaN(at.getTime())) return null;
  const year = at.getFullYear() === now.getFullYear() ? undefined : ('numeric' as const);
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year });
};

/** When this copy last finished a game or a Daily: how far its progress goes. Undefined if it never has. */
export const lastPlayed = (store: Pick<ProgressStore, 'history' | 'dailies'>): string | undefined => {
  const times = [...(store.history ?? []).map((round) => round.at), ...Object.values(store.dailies ?? {}).map((daily) => daily.completedAt)]
    .filter((at) => typeof at === 'string' && !Number.isNaN(Date.parse(at)))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  return times[times.length - 1];
};

/**
 * The page a copy shows once its account is played elsewhere. `on`: the day it moved; `upTo`: the last day played here,
 * null for a copy no game was ever finished in (there is then no "since then" to speak of).
 */
export const movedWords = (toHome: boolean, on: string | null, upTo: string | null) => {
  const when = on ? ` on ${on}` : '';
  const has = upTo ? ` This copy has your progress up to ${upTo}.` : '';
  return toHome
    ? {
        title: 'You now play from your Home Screen',
        line: `Your progress moved to the EarthQuiz app there${when}. Open it from your Home Screen to play.`,
        insteadAbout: `Only if the app is no longer on your Home Screen.${has}`,
        ask: [upTo ? `This copy has your progress up to ${upTo}. Anything you’ve done since then in the Home Screen app isn’t here.` : 'Anything you’ve done in the Home Screen app isn’t here.', 'After this, the Home Screen app will send you here to play.'],
        whereLeague: 'You’ll play it in the EarthQuiz app on your Home Screen.',
        joined: 'Open EarthQuiz from your Home Screen to see its table and play today’s Daily.',
      }
    : {
        title: 'Your progress has moved',
        line: `It moved to another browser or device${when}. Open EarthQuiz there to play.`,
        insteadAbout: `Only if you can no longer play there.${has}`,
        ask: [upTo ? `This copy has your progress up to ${upTo}. Anything you’ve done since then where you play now isn’t here.` : 'Anything you’ve done where you play now isn’t here.', 'After this, that copy of EarthQuiz will send you here to play.'],
        whereLeague: 'You’ll play it where you now play EarthQuiz.',
        joined: 'Open EarthQuiz where you now play it to see its table and play today’s Daily.',
      };
};

export const INSTEAD = { name: 'Play here instead', button: 'Play here', title: 'Play here instead?', cancel: 'Cancel' } as const;

/** The window in the copy that has just imported an account: from now on it is played here. */
export const importedWords = (home: boolean) => ({
  title: 'Progress imported',
  lines: home
    ? ['From now on, play EarthQuiz here, from your Home Screen.', 'Where you played before, EarthQuiz will now say to open this app.']
    : ['From now on, play EarthQuiz here.', 'Where you played before, EarthQuiz will now say to play here.'],
  button: 'OK',
});
