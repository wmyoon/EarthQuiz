// Writes reports/wrangler.toml for one copy of the reports site: node scripts/write-reports-config.mjs staging|production
//
// Values come from the workflow's environment. The database id must be right. The three Access settings may be
// empty until Access is set up, and the site then refuses everyone; but one that's set and looks wrong stops
// the deploy.
import fs from 'node:fs';

const env = (name) => (process.env[name] ?? '').trim();
const stop = (message) => {
  console.error(message);
  process.exit(1);
};

const stage = process.argv[2];
if (stage !== 'staging' && stage !== 'production') stop('Say which copy: staging or production.');

const values = {
  STAGE: stage,
  NAME: stage === 'staging' ? 'earthquiz-reports-staging' : 'earthquiz-reports',
  // The real one is only at reports.earthquiz.org.
  WORKERS_DEV: String(stage === 'staging'),
  DATABASE: stage === 'staging' ? 'geofusion-staging' : 'geofusion',
  DATABASE_ID: env('DATABASE_ID'),
  ACCESS_TEAM: env('ACCESS_TEAM'),
  ACCESS_AUD: env('ACCESS_AUD'),
  REPORTS_EMAIL: env('REPORTS_EMAIL'),
  OWN_ACCOUNTS: env('OWN_ACCOUNTS').replace(/\s/g, ''),
};
const rules = {
  DATABASE_ID: /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i,
  ACCESS_TEAM: /^([a-z0-9-]+\.cloudflareaccess\.com)?$/,
  ACCESS_AUD: /^([0-9a-f]{64})?$/,
  REPORTS_EMAIL: /^([^\s"\\@]+@[^\s"\\@]+)?$/,
  OWN_ACCOUNTS: /^([0-9a-f]{16}(,[0-9a-f]{16})*)?$/,
};
// Names the setting, never its value: these logs are public.
for (const [name, rule] of Object.entries(rules)) if (!rule.test(values[name])) stop(`${name} isn't in the right form.`);

const root = new URL('../reports/', import.meta.url);
const text = fs.readFileSync(new URL('wrangler.template.toml', root), 'utf8').replace(/\$\{(\w+)\}/g, (_, name) => values[name]);
fs.writeFileSync(process.env.WRANGLER_CONFIG_OUT || new URL('wrangler.toml', root), text);
const ready = values.ACCESS_TEAM && values.ACCESS_AUD && values.REPORTS_EMAIL;
console.log(`Wrote reports/wrangler.toml for ${values.NAME}.${ready ? '' : ' Access isn\'t set up yet, so the site will refuse everyone.'}`);
