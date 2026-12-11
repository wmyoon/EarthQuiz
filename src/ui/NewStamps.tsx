// "New Passport stamp: …" at the end of a round, with a link to the Passport (Gate 2, R3-8).
import { GeoScope } from '../types';

export const NewStamps = ({ scope, names }: { scope: GeoScope; names: string[] }) =>
  names.length ? (
    <p className="passport-new">
      New Passport {names.length === 1 ? 'stamp' : 'stamps'}: {names.join(', ')}. <a className="mini-button" href={`#/passport/${scope}`}>See your Passport</a>
    </p>
  ) : null;
