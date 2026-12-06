// Spot it's guess-corrected XP balance, kept on this device per scope (see settleSpotLedger).
import { settleSpotLedger, SpotLedger } from '../engine/choice';
import { GeoScope } from '../types';

const KEY = 'geofusion-spot-ledger-v1';

const read = (): Partial<Record<GeoScope, SpotLedger>> => {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return value && typeof value === 'object' ? value : {};
  } catch {
    return {};
  }
};

/** Settles a finished round and returns the XP points it earns. */
export const settleSpotRound = (scope: GeoScope, right: number, wrong: number): number => {
  const all = read();
  const current = all[scope];
  const ledger: SpotLedger =
    current && Number.isFinite(current.balance) && Number.isFinite(current.best) ? current : { balance: 0, best: 0 };
  const settled = settleSpotLedger(ledger, right, wrong);
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...all, [scope]: settled.ledger }));
  } catch {
    // Storage full or blocked: the round still counts, the balance just isn't kept.
  }
  return settled.xpPoints;
};

/** Forgets a scope's balance (with its progress, so a fresh start earns from a fresh balance). */
export const clearSpotLedger = (scope: GeoScope): void => {
  const all = read();
  delete all[scope];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
};
