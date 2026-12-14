/// <reference types="vite/client" />

// Build-time settings (see vite.config.ts). All optional: the live site sets none of the stage ones.
interface ImportMetaEnv {
  /** 'staging' or 'preview' for the staging site and PR previews; '' for the live site. */
  readonly VITE_STAGE?: string;
  /** The pull request a preview build was made from (previews only). */
  readonly VITE_PR_NUMBER?: string;
  /** The commit a staging or preview build was made from (a meta tag in index.html, read by the smoke tests). */
  readonly VITE_COMMIT?: string;
  /** 'off' hides the beta (the live site until BETA_LIVE is 'true'); anything else shows it (src/beta/switch.ts). */
  readonly VITE_BETA?: string;
  /** The service worker: 'on', 'off' or 'kill' (src/app/serviceWorker.ts, vite.config.ts). */
  readonly VITE_SW?: string;
  /** Overrides for the registry files (development). */
  readonly VITE_COUNTRY_REGISTRY_URL?: string;
  readonly VITE_CHINA_REGISTRY_URL?: string;
}
