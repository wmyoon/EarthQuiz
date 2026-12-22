// How leagues work, in one place (WM, 11 Dec 2026: leagues were confusing). In the manner of NYT Games'
// How To Play (WM, 11 Dec 2026): a sentence, three short steps, then an example: a league's own table. On
// the Leagues page itself until the player has a league; behind a ? on every league page and in Results' leagues
// card, where it doesn't compete with the scores.
import { useState } from 'react';
import { LEAGUE_HELP } from '../beta/text';
import type { LeagueRow } from '../beta/league';
import { closeGlass, GlassDialog } from './GlassDialog';
import { Icon } from './Icon';
import { LeagueTable } from './LeagueTable';
import './beta.css';

/** The example's players: one of them is you. */
const EXAMPLE: LeagueRow[] = [
  { playerId: 'friend', name: 'Bold Otter', rank: 1, today: 21_400, untimed: false, week: 64_300, streak: 4 },
  { playerId: 'you', name: 'Amber Heron', rank: 2, today: 19_850, untimed: false, week: 41_200, streak: 0 },
  { playerId: 'other', name: 'Quiet Lynx', rank: null, today: 23_000, untimed: true, week: 0, streak: 0 },
];

/**
 * The window's version (WM, 11 Dec 2026: no bigger than the welcome): the steps, two rows of an example, and one
 * line for what the week adds up and who sees it.
 */
const ShortRules = () => (
  <>
    <ol className="league-steps">
      {LEAGUE_HELP.steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
    <LeagueTable rows={EXAMPLE.slice(0, 2)} me="you" today="Today" label="Example: a league’s scores" />
    <p className="league-short">{LEAGUE_HELP.short}</p>
  </>
);

/** The steps and the example in full (the Leaderboards page's card, once the public boards open). */
export const LeagueRules = () => (
  <>
    <ol className="league-steps">
      {LEAGUE_HELP.steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ol>
    <h3 className="league-examples">Example</h3>
    <LeagueTable rows={EXAMPLE} me="you" today="Today" label="Example: a league’s scores" />
    <dl className="league-key">
      {LEAGUE_HELP.key.map(([what, meaning]) => (
        <div key={what}>
          {/* The flame is drawn with the app's icon, as in the table above; the words are unchanged. */}
          <dt>
            {what.startsWith('🔥') ? (
              <>
                <Icon name="flame" />
                {what.slice('🔥'.length)}
              </>
            ) : (
              what
            )}
          </dt>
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
