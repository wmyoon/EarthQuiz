// Build-time helpers for staging and PR-preview builds (VITE_STAGE=staging | preview). Used by
// vite.config.ts and unit-tested by scripts/tests/stage.test.ts. A live build (no VITE_STAGE) is unchanged.

export type Stage = 'staging' | 'preview';

/** The build's stage, or undefined for the live site (anything other than the two known names). */
export const parseStage = (value: string | undefined): Stage | undefined =>
  value === 'staging' || value === 'preview' ? value : undefined;

const NOINDEX_RULE = '# Staging and PR previews only: keep them out of search engines.\n/*\n  X-Robots-Tag: noindex\n';

/** public/_headers as it should ship: unchanged for the live site, plus a noindex rule for every path otherwise. */
export const stageHeaders = (headers: string, stage: string | undefined): string =>
  parseStage(stage) ? `${headers.replace(/\s*$/, '')}\n\n${NOINDEX_RULE}` : headers;

/** Extra <meta> tags for index.html: robots noindex and the commit, for staging and previews only. */
export const stageMetaTags = (stage: string | undefined, commit: string | undefined): Array<{ name: string; content: string }> => {
  if (!parseStage(stage)) return [];
  const tags = [{ name: 'robots', content: 'noindex' }];
  // The smoke tests poll for this, to know the staging address serves the commit they are testing.
  if (commit && /^[0-9a-f]{7,40}$/i.test(commit)) tags.push({ name: 'geofusion-commit', content: commit });
  return tags;
};
