// Shared test fixture for the specs written before the beta (docs/LEADERBOARD-PLAN.md): every page in
// the test's browser context starts as a player who isn't in the beta and has been asked (the state left
// when the beta wasn't open: `beta: { declined: true }`). So the join prompt doesn't stand over Home, a
// deep link doesn't join the beta, and nothing is sent. Nothing about the app changes: the store is read
// exactly as the app stores it, with `beta: { declined: true }` added when it is missing (and an empty
// store with only that when there is none yet). e2e/beta.spec.ts uses @playwright/test directly and sees
// the real first launch.
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export type { Page } from '@playwright/test';

/** Runs in the page before its scripts: the v3 store, as read by the app, always has a beta answer. */
const declineBeta = (): void => {
  const KEY = 'geofusion-v3';
  const getItem = Storage.prototype.getItem;
  Storage.prototype.getItem = function (this: Storage, key: string): string | null {
    const value = getItem.call(this, key);
    if (key !== KEY || this !== window.localStorage) return value;
    if (value === null) {
      return JSON.stringify({ version: 3, savedAt: '2026-01-01T00:00:00.000Z', scopes: { world: {}, china: {} }, beta: { declined: true } });
    }
    try {
      const store = JSON.parse(value) as { beta?: unknown } | null;
      if (store && typeof store === 'object' && !store.beta) return JSON.stringify({ ...store, beta: { declined: true } });
    } catch {
      // not JSON: the app handles it as it always has
    }
    return value;
  };
};

export const test = base.extend({
  context: async ({ context }, run) => {
    await context.addInitScript(declineBeta);
    await run(context);
  },
});
