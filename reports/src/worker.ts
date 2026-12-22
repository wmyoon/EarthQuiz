// The reports site on Cloudflare: a Worker of its own, not part of the game. See reports/README.md.
import type { D1Database } from '../../server/types';
import { fetchKeys, isAllowed, keyStore } from './access';
import { handleReports } from './app';
import type { OverviewMemory } from './data';

type Env = { DB?: D1Database; STAGE?: string; ACCESS_TEAM?: string; ACCESS_AUD?: string; REPORTS_EMAIL?: string };

const store = keyStore(fetchKeys);
// Lasts as long as Cloudflare keeps this copy of the site running, and is never shared with another.
const memory: OverviewMemory = {};

export default {
  fetch: (request: Request, env: Env): Promise<Response> => {
    const now = Date.now();
    return handleReports(request, {
      db: env.DB,
      staging: env.STAGE === 'staging',
      now,
      memory,
      allowed: (r) => isAllowed(r, { team: env.ACCESS_TEAM, aud: env.ACCESS_AUD, email: env.REPORTS_EMAIL }, store, now),
    });
  },
};
