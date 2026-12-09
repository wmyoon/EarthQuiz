// Whether this build shows the beta at all. Fixed at build time (vite.config.ts `define`): the live
// site's deploy (deploy.yml) builds with VITE_BETA=off until the repository variable BETA_LIVE is 'true';
// staging, PR previews, development and the tests leave it unset, which means on. Off: no join prompt,
// no silent join from a link, no beta section in Achievements, the beta's screens open Home instead,
// and nothing is ever sent.
// (The unit tests run under tsx, where import.meta.env doesn't exist: the beta is on there.)
export const BETA_ON: boolean = typeof import.meta.env === 'undefined' || import.meta.env.VITE_BETA !== 'off';
