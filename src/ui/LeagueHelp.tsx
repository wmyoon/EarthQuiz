// How leagues work, in one place (WM, 11 Dec 2026: leagues were confusing). In the manner of NYT Games'
// How To Play (WM, 11 Dec 2026): three short steps, then an example: a league's own table. On
// the Leaderboards page, once it opens, until the player has a league; behind a ? on every league page and in
// Results' leagues card, where it doesn't compete with the scores.
import { useState } from 'react';
import { LEAGUE_HELP } from '../beta/text';
import type { LeagueRow } from '../beta/league';
import { closeGlass, GlassDialog } from './GlassDialog';
import { LeagueTable } from './LeagueTable';
import './beta.css';

/** The example's players: one of them is you. */
const EXAMPLE: LeagueRow[] = [
  { by: 'today', playerId: 'friend', name: 'Bold Otter', rank: 1, joint: false, marks: 42, closer: false, quicker: false, answers: [10, 10, 6, 8, 8], seconds: null },
  { by: 'today', playerId: 'you', name: 'Amber Heron', rank: 2, joint: false, marks: 39, closer: false, quicker: false, answers: [10, 9, 10, 4, 6], seconds: null },
];

const Steps = () => (
  <ol className="league-steps">
    {LEAGUE_HELP.steps.map((step) => (
      <li key={step}>{step}</li>
    ))}
  </ol>
);

/**
 * The window's version (WM, 11 Dec 2026: no bigger than the welcome): the steps, the example, what the week counts and
 * who sees it.
 */
const ShortRules = () => (
  <>
    <Steps />
    <LeagueTable rows={EXAMPLE} by="today" me="you" label="Example: a league’s scores" />
    <p className="league-short">{LEAGUE_HELP.week}</p>
    <p className="league-short">{LEAGUE_HELP.seen}</p>
  </>
);

/** The steps and the example in full (the Leaderboards page's card, once the public boards open). */
export const LeagueRules = () => (
  <>
    <Steps />
    <h3 className="league-examples">Example</h3>
    <LeagueTable rows={EXAMPLE} by="today" me="you" label="Example: a league’s scores" />
    <dl className="league-key">
      {LEAGUE_HELP.key.map(([what, meaning]) => (
        <div key={what}>
          <dt>{what}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
    <p className="league-private">{LEAGUE_HELP.seen}</p>
  </>
);

/** A ?, and the see-through window it opens: in the top bar of league pages, and in Results' leagues card. */
export const LeagueHelp = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="help-toggle" aria-label={LEAGUE_HELP.title} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        ?
      </button>
      {open ? (
        <GlassDialog
          title={LEAGUE_HELP.title}
          onClose={() => setOpen(false)}
          foot={
            <button type="button" className="button secondary" onClick={closeGlass}>
              Close
            </button>
          }
        >
          <ShortRules />
        </GlassDialog>
      ) : null}
    </>
  );
};
