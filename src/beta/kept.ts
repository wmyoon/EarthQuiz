// "The full list" on the data policy: every single thing that's kept, not the kinds of data (WM, 17 Dec 2026). The page
// promises "If something isn't on this list, EarthQuiz doesn't keep it", so it has to name each field the server stores.
// The unit test "the data policy's full list names everything the server stores" (scripts/tests/api.test.ts) fails when
// one is missing.

/** A name, then every item under it, as the page shows them. */
export const KEPT = [
  ['Your device', 'EarthQuiz keeps one word about it: phone, tablet or computer. It never records the browser type, model number or IMEI.'],
  // Straight after the device, as it's the one exception to "never records the browser type".
  [
    'Visits',
    'Cloudflare counts these, by country and browser type for example, but never links them to a player. It’s the only place the browser type is noted. Everything it counts is under Technical details, below.',
  ],
  [
    'Each game',
    'its name, World or China, how many questions it had, your score, the most you could get, how long it took and when it ended. If you stop partway: when you started, how many questions you answered and when you last answered one.',
  ],
  [
    'The Daily',
    'all of that too, and when you start it (kept for about 3\u00a0days). If you’re in a league: its date, your answers, the type, score and time of each question, any hint you used, your total score and time, and when it was sent. For older ones, also whether you kept to the time limit and how many days in a row you’d posted.',
  ],
  [
    'Your player',
    'player name, whether EarthQuiz made it up, when it last changed, when you joined, when you agreed to this page and which version of it, and the last day you used EarthQuiz.',
  ],
  ['Your leagues', 'which ones, and when you joined each. For one you start: its name, its code and when you started it.'],
  ['Help', 'which help page you open, when, and from which screen. The same for this page, even if you read it just before joining.'],
  ['Errors', 'if something breaks, the error message, the screen it was on and when.'],
  [
    'Bookkeeping',
    'ID numbers, the versions of EarthQuiz and its map data, when each record arrives, a code made from the secret key on your device, and a mark on EarthQuiz’s own test players.',
  ],
  [
    'To stop anyone flooding the site',
    'a code made from your IP address, and how many requests of each kind come from it and from your device, and when. Deleted within 3\u00a0days.',
  ],
] as const;
