// Opens of the data policy (WM, 10 Dec 2026). A joined tester's is part of their records of play. Anyone
// else's is one more in a daily total on the server, at most once per page load, with nothing about them
// sent or kept: no id, no address, nothing on the device. Only if they then join in the same visit does
// their own history say they read it first.
import { api } from '../api/client';
import { loadBeta } from '../store/progress';
import { recordOpen } from './records';
import { betaStatus } from './state';

/**
 * Where it was opened: the join window, the "what's changed" window, Settings ('awards', as it was on Results when it
 * was called that: the only name the server knows for it), or a link or typed address.
 */
export type PolicyOrigin = 'welcome' | 'changed' | 'awards' | 'link';

let origin: PolicyOrigin = 'link';
let counted = false;
/** Read before joining, or before accepting a changed text: kept in memory only. */
let readBefore: { from: PolicyOrigin; at: number; beforeJoining: boolean } | null = null;

/** A link to the data policy was followed (it opens next). */
export const policyLink = (from: PolicyOrigin): void => {
  origin = from;
};

/** The data policy has opened. */
export const policyOpened = (): void => {
  const from = origin;
  origin = 'link';
  const status = betaStatus(loadBeta());
  if (status === 'joined') {
    recordOpen('policy', from);
    return;
  }
  readBefore ??= { from, at: Date.now(), beforeJoining: status !== 'outdated' };
  // Asked again about a changed text: they're in the beta, and nothing is sent until they accept it.
  if (status === 'outdated' || counted) return;
  counted = true;
  api.count('policy').catch(() => undefined);
};

/** Just joined, or accepted a changed text: what they read first goes into their history. */
export const recordPolicyReadBefore = (): void => {
  if (!readBefore) return;
  recordOpen('policy', readBefore.from, readBefore.beforeJoining, readBefore.at);
  readBefore = null;
};
