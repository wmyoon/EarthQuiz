// Checks public/_headers, the Cloudflare Pages cache rules (A5). Run by scripts/run-tests.ts.
import fs from 'node:fs';

type Rules = Map<string, Map<string, string>>;

/** Cloudflare's format: a URL pattern at the start of a line, then indented `Name: value` lines. */
export const parseHeaders = (text: string): Rules => {
  const rules: Rules = new Map();
  let current: Map<string, string> | null = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      current = new Map();
      rules.set(line.trim(), current);
      continue;
    }
    const colon = line.indexOf(':');
    if (!current || colon < 0) throw new Error(`Bad _headers line: ${line}`);
    current.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return rules;
};

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

export const headersTests = [
  {
    name: 'A5: public/_headers caches hashed assets for a year, data for an hour, and never index.html, sw.js or the manifest',
    run: () => {
      const rules = parseHeaders(fs.readFileSync(new URL('../../public/_headers', import.meta.url), 'utf8'));
      const cache = (path: string) => rules.get(path)?.get('cache-control');
      check(cache('/assets/*') === 'public, max-age=31536000, immutable', `/assets/* is ${cache('/assets/*')}`);
      check(cache('/data/*') === 'public, max-age=3600, stale-while-revalidate=86400', `/data/* is ${cache('/data/*')}`);
      // A long-lived index.html would pin players to old asset names after a deploy.
      for (const [path, headers] of rules) {
        const value = headers.get('cache-control') ?? '';
        const coversIndex = path === '/*' || path === '/' || path === '/index.html';
        check(!coversIndex || /max-age=0|no-cache|no-store/.test(value), `${path} would cache index.html: ${value}`);
      }
      // The service worker and manifest are always checked, so a deploy or the kill switch is seen (docs/OFFLINE-PLAN.md).
      check(cache('/sw.js') === 'no-cache', `/sw.js is ${cache('/sw.js')}`);
      check(cache('/manifest.webmanifest') === 'no-cache', `/manifest.webmanifest is ${cache('/manifest.webmanifest')}`);
      check(rules.size === 4, `expected 4 rules, found ${[...rules.keys()].join(', ')}`);
    },
  },
];
