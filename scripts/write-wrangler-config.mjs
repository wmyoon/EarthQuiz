// Writes wrangler.toml from wrangler.template.toml with the D1 database ids from the environment
// (the repository variables D1_PRODUCTION_ID and D1_STAGING_ID, passed in by the workflows).
//
//   D1_PRODUCTION_ID=… D1_STAGING_ID=… node scripts/write-wrangler-config.mjs
//
// When either id is missing it writes nothing (and removes a stale wrangler.toml), so the deploy goes
// on exactly as before: the Functions deploy without a database and every /api route answers 503.
// An id that is set but not a D1 id (a UUID) stops the deploy. Prints `configured=true|false` for
// GitHub Actions ($GITHUB_OUTPUT) when that variable is set.
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
// WRANGLER_CONFIG_OUT: another path, for the unit tests only.
const target = process.env.WRANGLER_CONFIG_OUT || new URL('wrangler.toml', root);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const output = (configured) => {
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `configured=${configured}\n`);
};

const production = (process.env.D1_PRODUCTION_ID ?? '').trim();
const staging = (process.env.D1_STAGING_ID ?? '').trim();

if (!production || !staging) {
  if (fs.existsSync(target)) fs.rmSync(target);
  console.log('D1_PRODUCTION_ID or D1_STAGING_ID is not set: no wrangler.toml, the API answers 503.');
  output(false);
} else {
  for (const [name, id] of [['D1_PRODUCTION_ID', production], ['D1_STAGING_ID', staging]]) {
    if (!UUID.test(id)) {
      // The name only: workflow logs are public, and the value could be something pasted by mistake (audit S-04).
      console.error(`${name} is not a D1 database id (a UUID).`);
      process.exit(1);
    }
  }
  if (production.toLowerCase() === staging.toLowerCase()) {
    console.error('D1_PRODUCTION_ID and D1_STAGING_ID must be different databases.');
    process.exit(1);
  }
  const template = fs.readFileSync(new URL('wrangler.template.toml', root), 'utf8');
  const text = template.replaceAll('${D1_PRODUCTION_ID}', production).replaceAll('${D1_STAGING_ID}', staging);
  fs.writeFileSync(target, `# Written by scripts/write-wrangler-config.mjs. Do not edit or commit.\n${text}`);
  console.log('Wrote wrangler.toml: production → geofusion, preview (staging, PR previews) → geofusion-staging.');
  output(true);
}
