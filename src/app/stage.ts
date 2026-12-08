// Which copy of the site this is: the staging site, a PR preview, or the live site (null).
// VITE_STAGE and VITE_PR_NUMBER are fixed at build time (vite.config.ts `define`), so in the live build
// this is the constant null and the badge and its text are left out of the bundle.
const STAGE = import.meta.env.VITE_STAGE;

export const STAGE_LABEL: string | null =
  STAGE === 'staging' ? 'Staging' : STAGE === 'preview' ? `PR #${import.meta.env.VITE_PR_NUMBER || '?'}` : null;
