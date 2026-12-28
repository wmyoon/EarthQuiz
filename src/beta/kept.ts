// "The full list" on the data policy: every single thing that's kept, not the kinds of data (WM, 17 Dec 2026). The page
// promises "If something isn't on this list, EarthQuiz doesn't keep it", so it has to name each field the server stores.
// The unit test "the data policy's full list names everything the server stores" (scripts/tests/api.test.ts) fails when
// one is missing.

/** A name, then every item under it, as the page shows them. */
export const KEPT = [
  [
    'Your device',
    'EarthQuiz keeps one word about it: small phone, phone, tablet or computer. It also keeps the language it asks for, such as English or Chinese, and, with an error only, the kind of system: iPhone or iPad, Android, Mac, Windows or other. It never records the browser type, model number or IMEI.',
  ],
  // Straight after the device, as it's the one exception to "never records the browser type".
  [
    'Visits',
    'Cloudflare counts these, by country and browser type for example, but never links them to a player. It’s the only place the browser type is noted. Everything it counts is under Technical details, below.',
  ],
  [
    'Each visit',
    'when you opened EarthQuiz and for how long, whether from the Home Screen or a browser, whether by a league’s invitation, a shared result or another link, which screens you opened and for how long, and whether you were online.',
  ],
  [
    'Each game',
    'its name, World or China, its difficulty and any other choice you made, the globe or the flat map, how many questions it had, your score and the most you could get, how many answers won each medal, hints and skips, how long it took, the hour on your clock, and when it ended. If you stop partway: when you started, the question you stopped at and its kind, whether you saved the game or quit, and when you last played it. Whether you came back to it, and what you did next: played again, practised, shared or opened Learn.',
  ],
  [
    'The Daily',
    'all of that too, and when you start it (kept for about 3\u00a0days). If you’re in a league: its date, your answers, the type, score and time of each question, any hint you used, your total score and time, and when it was sent. For older ones, also whether you kept to the time limit and how many days in a row you’d posted.',
  ],
  // About no player: counted, not kept (server/api/totals.ts). Never deleted, as nothing in them belongs to anyone.
  [
    'Totals, not under your ID',
    'for each place, in each game (World or China) and difficulty: how many answers there were to each kind of question, how close they were, whether an estimate was too high or too low, how long they took, hints and skips, and which wrong place was picked. How often it was remembered in Review, and after how many days.',
  ],
  [
    'Your player',
    // The last sentence: one copy plays (beta/moved.ts). WM approved it on 28 Dec 2026; no tester is asked to agree again.
    'player name, whether EarthQuiz made it up, when it last changed, when you joined, when you agreed to this page and which version of it, and the last day you used EarthQuiz. How many times your account has moved from one copy of EarthQuiz to another, when it last did, and whether that copy is an app on a Home Screen.',
  ],
  ['Your leagues', 'which ones, and when you joined each. For one you start: its name, its code and when you started it.'],
  [
    'Settings',
    'sound, kilometres or miles, the map you chose for each game, and the start windows you’ve turned off. When you export or import your progress, never the file.',
  ],
  ['Leagues and sharing', 'when you look at a league, and when you press Share or Invite. Never who it went to.'],
  ['Help', 'which help page you open, when, and from which screen. The same for this page, even if you read it just before joining.'],
  // What a tester types (server/api/feedback.ts): the only free text there is, apart from names.
  [
    'From you',
    'feedback you send. A mistake you report in a question: the game, World or China, the place, the kind of question and your note. When you sent each.',
  ],
  [
    'Errors',
    'if something breaks: the error message, where in EarthQuiz’s code it was, the screen, game and kind of question, whether you were online, and when.',
  ],
  [
    'How well it runs',
    'how long EarthQuiz, its maps and the globe took to load, and problems it dealt with by itself, such as a map that wouldn’t load or an update that failed.',
  ],
  ['Before you join', 'how many people open an invitation or a shared link, and the message of any error. These are daily totals, with no ID.'],
  [
    'Bookkeeping',
    'ID numbers, the versions of EarthQuiz and its map data, when each record arrives, a code made from the secret key on your device, and a mark on EarthQuiz’s own test players.',
  ],
  [
    'To stop anyone flooding the site',
    'a code made from your IP address, and how many requests of each kind come from it and from your device, and when. Deleted within 3\u00a0days.',
  ],
] as const;
