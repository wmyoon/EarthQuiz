// How leagues work, in one place (WM, 11 Dec 2026: leagues were confusing). In the manner of NYT Games'
// How To Play (WM, 11 Dec 2026): a sentence, three short steps, then examples drawn with the real score
// rows. On the Leagues page itself until the player has a league; behind a link everywhere else.
import { useState } from 'react';
import type { BoardRow } from '../api/contract';
import { LEAGUE_HELP } from '../beta/text';
import { BetaSheet } from './BetaSheet';
import { BoardList } from './BoardList';
import './beta.css';

/** The example players: one of them is you. */
const YOU = { playerId: 'you', name: 'Amber Heron' };
const FRIEND = { playerId: 'friend', name: 'Bold Otter' };
const EXAMPLES: Array<{ rows: BoardRow[]; unit?: 'days' }> = [
  { rows: [{ ...FRIEND, rank: 1, score: 21_400 }, { ...YOU, rank: 2, score: 19_850 }] },
  { rows: [{ ...FRIEND, rank: 1, score: 23_000, untimed: true }] },
  { rows: [{ ...YOU, rank: 1, score: 4 }], unit: 'days' },
];

/** The steps and the examples (the sheet's, and the Leagues page's card). */
export const LeagueRules = () => (
  <>
    <ol className="league-steps">
      {LEAGUE_HELP.steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
    <h3 className="league-examples">Examples</h3>
    {EXAMPLES.map(({ rows, unit }, i) => {
      const [label, what, how] = LEAGUE_HELP.examples[i];
      return (
        <figure key={what} className="league-example">
          <BoardList board={{ rows, me: rows.find((row) => row.playerId === YOU.playerId) ?? null, count: rows.length }} unit={unit} label={label} />
          <figcaption>
            <strong>{what}</strong> {how}
          </figcaption>
        </figure>
      );
    })}
    <p className="league-private">{LEAGUE_HELP.seen}</p>
  </>
);

/** The link, and the sheet it opens. */
export const LeagueHelp = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-button league-help-link" onClick={() => setOpen(true)}>
        {LEAGUE_HELP.title}
      </button>
      <BetaSheet open={open} title={LEAGUE_HELP.title} onClose={() => setOpen(false)}>
        <p className="league-line">{LEAGUE_HELP.about}</p>
        <LeagueRules />
      </BetaSheet>
    </>
  );
};
