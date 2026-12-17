// Staging and PR-preview builds: noindex header and meta tags only there, never on the live site, whose index.html
// carries only the commit its deploy names.
import fs from 'node:fs';
import { indexMetaTags, stageHeaders, stageMetaTags } from '../stage.ts';
import { parseHeaders } from './headers.test.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

const live = fs.readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8');

export const stageTests = [
  {
    name: 'Staging: the live build ships _headers unchanged, with no noindex, and no extra meta tags on its public pages',
    run: () => {
      for (const stage of [undefined, '', 'production', 'master']) {
        check(stageHeaders(live, stage) === live, `_headers changed for stage ${String(stage)}`);
        check(stageMetaTags(stage, 'abc1234').length === 0, `meta tags added for stage ${String(stage)}`);
      }
      check(!/x-robots-tag/i.test(live), 'public/_headers itself must not say noindex');
    },
  },
  {
    name: 'Staging: staging and preview builds add X-Robots-Tag: noindex for every path and keep the cache rules',
    run: () => {
      for (const stage of ['staging', 'preview']) {
        const text = stageHeaders(live, stage);
        const rules = parseHeaders(text);
        check(rules.get('/*')?.get('x-robots-tag') === 'noindex', `${stage}: no /* noindex rule`);
        check(rules.get('/assets/*')?.get('cache-control') === 'public, max-age=31536000, immutable', `${stage}: /assets/* rule lost`);
        check(rules.get('/data/*')?.get('cache-control') === 'public, max-age=3600, stale-while-revalidate=86400', `${stage}: /data/* rule lost`);
        check(rules.get('/sw.js')?.get('cache-control') === 'no-cache', `${stage}: /sw.js rule lost`);
        check(rules.size === 5, `${stage}: expected 5 rules, found ${[...rules.keys()].join(', ')}`);
        // The /* rule adds only the robots header: index.html must not gain a cache rule.
        check(rules.get('/*')?.size === 1, `${stage}: /* has extra headers`);
        check(text.startsWith(live.replace(/\s*$/, '')), `${stage}: the live rules are not kept verbatim`);
      }
    },
  },
  {
    name: 'Staging: robots and commit meta tags for staging and previews; a malformed commit is left out',
    run: () => {
      const sha = '8341bb9a0c1d2e3f405162738495a6b7c8d9e0f1';
      const tags = stageMetaTags('preview', sha);
      check(JSON.stringify(tags) === JSON.stringify([{ name: 'robots', content: 'noindex' }, { name: 'geofusion-commit', content: sha }]), JSON.stringify(tags));
      check(stageMetaTags('staging', undefined).length === 1, 'staging without a commit: robots only');
      check(stageMetaTags('staging', '"><script>').length === 1, 'a malformed commit is ignored');
    },
  },
  {
    name: 'Staging: the live index.html names the commit its deploy gives, and nothing else; its public pages do not',
    run: () => {
      const sha = '8341bb9a0c1d2e3f405162738495a6b7c8d9e0f1';
      for (const stage of [undefined, '', 'production', 'master']) {
        const tags = indexMetaTags(stage, sha);
        check(JSON.stringify(tags) === JSON.stringify([{ name: 'geofusion-commit', content: sha }]), `${String(stage)}: ${JSON.stringify(tags)}`);
        check(indexMetaTags(stage, undefined).length === 0, `${String(stage)}: a tag with no commit given`);
        check(indexMetaTags(stage, '"><script>').length === 0, `${String(stage)}: a malformed commit is used`);
        check(stageMetaTags(stage, sha).length === 0, `${String(stage)}: the public pages gained a tag`);
      }
      for (const stage of ['staging', 'preview']) {
        check(JSON.stringify(indexMetaTags(stage, sha)) === JSON.stringify(stageMetaTags(stage, sha)), `${stage}: index.html differs from the public pages`);
      }
    },
  },
];
