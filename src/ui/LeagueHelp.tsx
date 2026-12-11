// How leagues work, in one place (WM, 11 Dec 2026: leagues were confusing). The same three steps, on the
// Leagues page itself until the player has a league, and behind a "How leagues work" link everywhere else.
import { useState } from 'react';
import { LEAGUE_HELP } from '../beta/text';
import { BetaSheet } from './BetaSheet';
import './beta.css';

/** What a league is, and the three steps. */
export const LeagueSteps = () => (
  <>
    <p>{LEAGUE_HELP.about}</p>
    <ol className="league-steps">
      {LEAGUE_HELP.steps.map(([what, how]) => (
        <li key={what}>
          <strong>{what}.</strong> {how}
        </li>
      ))}
    </ol>
  </>
);

/** The link, and the sheet it opens: the steps, then how the scores work. */
export const LeagueHelp = ({ label = LEAGUE_HELP.title }: { label?: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-button league-help-link" onClick={() => setOpen(true)}>
        {label}
      </button>
      <BetaSheet open={open} title={LEAGUE_HELP.title} onClose={() => setOpen(false)}>
        <LeagueSteps />
        <dl className="league-facts">
          {LEAGUE_HELP.facts.map(([what, how]) => (
            <div key={what}>
              <dt>{what}</dt>
              <dd>{how}</dd>
            </div>
          ))}
        </dl>
      </BetaSheet>
    </>
  );
};
