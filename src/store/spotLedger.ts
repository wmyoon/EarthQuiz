// Quick Pick's guess-corrected XP balance, kept on this device per scope (see settleSpotLedger). Each pick
// is settled the moment it is made, so leaving a round that is going badly can't dodge the wrong picks
// (Gate 3, R3-1). What a pick earns waits in `pending` and is paid when a round is finished, so leaving a
// good round loses nothing either: the next finished round pays it. `pending` is stored in points, 2,500 to a
// unit of balance, as it was when the XP rules were different (a device may hold some unpaid).
import { ANSWER_XP } from '../engine/levels';
import { settleSpotLedger, SpotLedger } from '../engine/choice';
import { GeoScope } from '../types';

/** Stored points per XP. */
const POINTS_PER_XP = 2500 / ANSWER_XP.great;
const KEY = 'geofusion-spot-ledger-v1';

type Stored = SpotLedger & { pending: number };

const read = (): Partial<Record<GeoScope, Stored>> => {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

const get = (scope: GeoScope): Stored => {
  const current = read()[scope];
  return current && Number.isFinite(current.balance) && Number.isFinite(current.best)
    ? { balance: current.balance, best: current.best, pending: Number.isFinite(current.pending) ? Math.max(0, current.pending) : 0 }
    : { balance: 0, best: 0, pending: 0 };
};

const put = (scope: GeoScope, value: Stored | null): void => {
  const all = read();
  if (value) all[scope] = value;
  else delete all[scope];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Storage full or blocked: the balance just isn't kept.
  }
};

/** Settles one pick. */
export const settleSpotPick = (scope: GeoScope, right: boolean): void => {
  const stored = get(scope);
  const settled = settleSpotLedger(stored, right ? 1 : 0, right ? 0 : 1);
  put(scope, { ...settled.ledger, pending: stored.pending + settled.xp * POINTS_PER_XP });
};

/** Pays out what finished picks have earned (full-rate practice XP) and how far the balance is below its best. */
export const collectSpotXp = (scope: GeoScope): { roundXp: number; behind: number } => {
  const stored = get(scope);
  put(scope, { ...stored, pending: 0 });
  return { roundXp: Math.round(stored.pending / POINTS_PER_XP), behind: Math.max(0, stored.best - stored.balance) };
};
