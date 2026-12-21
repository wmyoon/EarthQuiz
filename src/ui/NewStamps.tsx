// "New Passport stamp: …" at the end of a round, with a link to the Passport (Gate 2, R3-8). The first new stamp is drawn
// as a postmark beside the words (WM, 21 Dec 2026); the words name them all.
import { useState } from 'react';
import { utcDay } from '../engine/daily';
import { GeoScope } from '../types';
import { Postmark } from './Postmark';

export const NewStamps = ({ scope, names }: { scope: GeoScope; names: string[] }) => {
  // The UTC day the round was scored, as the Passport stored it: kept, so a summary left open past midnight doesn't change.
  const [day] = useState(() => utcDay());
  return names.length ? (
    <div className="passport-new">
      <Postmark name={names[0]} day={day} decorative />
      <p>
        New Passport {names.length === 1 ? 'stamp' : 'stamps'}: {names.join(', ')}. <a className="mini-button" href={`#/passport/${scope}`}>See your Passport</a>
      </p>
    </div>
  ) : null;
};
