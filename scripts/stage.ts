// Build-time helpers for staging and PR-preview builds (VITE_STAGE=staging | preview). Used by
// vite.config.ts and unit-tested by scripts/tests/stage.test.ts. A live build (no VITE_STAGE) is unchanged, except
// that its index.html names the commit the deploy gives it (indexMetaTags).

export type Stage = 'staging' | 'preview';

/** The build's stage, or undefined for the live site (anything other than the two known names). */
export const parseStage = (value: string | undefined): Stage | undefined =>
  value === 'staging' || value === 'preview' ? value : undefined;

const NOINDEX_RULE = '# Staging and PR previews only: keep them out of search engines.\n/*\n  X-Robots-Tag: noindex\n';

/** public/_headers as it should ship: unchanged for the live site, plus a noindex rule for every path otherwise. */
export const stageHeaders = (headers: string, stage: string | undefined): string =>
  parseStage(stage) ? `${headers.replace(/\s*$/, '')}\n\n${NOINDEX_RULE}` : headers;

type MetaTag = { name: string; content: string };

/**
 * The commit, if it looks like one. The staging smoke tests and the live deploy poll for this tag, to know the site
 * serves the commit they deployed.
 */
const commitTag = (commit: string | undefined): MetaTag[] =>
  commit && /^[0-9a-f]{7,40}$/i.test(commit) ? [{ name: 'geofusion-commit', content: commit }] : [];

/** Extra <meta> tags for staging and previews only, on index.html and the public pages: robots noindex and the commit. */
export const stageMetaTags = (stage: string | undefined, commit: string | undefined): MetaTag[] =>
  parseStage(stage) ? [{ name: 'robots', content: 'noindex' }, ...commitTag(commit)] : [];

/**
 * Extra <meta> tags for the app's own index.html: the same as stageMetaTags on staging and previews. On the live site,
 * only the commit, and only when the deploy gives one (VITE_COMMIT), so deploy.yml can tell when earthquiz.org serves
 * it. The live site's public pages get none: scripts/pages.ts uses stageMetaTags.
 */
export const indexMetaTags = (stage: string | undefined, commit: string | undefined): MetaTag[] =>
  parseStage(stage) ? stageMetaTags(stage, commit) : commitTag(commit);
