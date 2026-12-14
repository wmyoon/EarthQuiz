import { defineConfig, devices, PlaywrightTestConfig } from '@playwright/test';

// End-to-end checks against the production build (`vite preview`), on a desktop profile and a phone profile
// in Chromium and in WebKit (iPhone), plus a desktop profile with WebGL switched off to exercise the 2D fallback.
// `stage-build` runs e2e/stage.spec.ts against a PR-preview build (VITE_STAGE=preview, PR #123) on the next port.
//
// With BASE_URL set (the smoke job after a staging deploy), no local server is started and only the @smoke
// tests in e2e/smoke.spec.ts run against that address, sending the Cloudflare Access service-token headers
// from CF_ACCESS_CLIENT_ID / CF_ACCESS_CLIENT_SECRET when both are set.
const PORT = 4173;
const STAGE_PORT = PORT + 1;
const BASE_URL = process.env.BASE_URL;

const accessHeaders: Record<string, string> | undefined =
  process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET
    ? { 'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID, 'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET }
    : undefined;

const shared: PlaywrightTestConfig = {
  testDir: 'e2e',
  // On CI a failed test gets one more try in the same run (seconds, not a 16-minute re-run of the job). A
  // pass on the retry is reported as flaky, so flaky tests stay visible (WM, 10 Dec 2026).
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: [['list']],
};

const smoke: PlaywrightTestConfig = {
  ...shared,
  // Service workers blocked here too: the browser fetches /sw.js without the Access headers above, so on
  // staging Access redirects it to its sign-in page and Chrome logs an error (the smoke tests fail on any).
  // Testers signed in to Access send its cookie with that request. The worker is tested in e2e/offline.spec.ts.
  use: { baseURL: BASE_URL, trace: 'retain-on-failure', extraHTTPHeaders: accessHeaders, serviceWorkers: 'block' },
  projects: [
    {
      name: 'smoke',
      testMatch: /smoke\.spec\.ts$/,
      grep: /@smoke/,
      use: { ...devices['Desktop Chrome'], launchOptions: { args: ['--mute-audio'] }, viewport: { width: 1280, height: 900 } },
    },
  ],
};

// The smoke tests need a deployed site; the local projects never pick them up.
// Every test is silent: e2e/fixtures.ts mutes the game's Web Audio in each page, and Chromium also runs
// muted (WebKit has no such switch).
const MUTED = { launchOptions: { args: ['--mute-audio'] } };
const LOCAL_IGNORE = /smoke\.spec\.ts$/;

const local: PlaywrightTestConfig = {
  ...shared,
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // The live build has a service worker (src/app/serviceWorker.ts). Blocked here so routed /api and /data
    // answers are never bypassed by its copy; e2e/offline.spec.ts allows it.
    serviceWorkers: 'block',
  },
  webServer: [
    {
      // On CI the Build step has just made dist/: serve it rather than build it again (about a minute).
      command: process.env.CI ? `npx vite preview --port ${PORT} --strictPort` : `npm run build && npx vite preview --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      // A PR-preview build in its own folder, for the badge and noindex checks (project stage-build).
      command: `npx vite build --outDir dist-stage && npx vite preview --outDir dist-stage --port ${STAGE_PORT} --strictPort`,
      env: { VITE_STAGE: 'preview', VITE_PR_NUMBER: '123', VITE_COMMIT: '0123456789abcdef0123456789abcdef01234567' },
      url: `http://localhost:${STAGE_PORT}`,
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
  projects: [
    { name: 'desktop', testIgnore: LOCAL_IGNORE, use: { ...devices['Desktop Chrome'], ...MUTED, viewport: { width: 1280, height: 900 } } },
    { name: 'phone', testIgnore: LOCAL_IGNORE, use: { ...devices['Pixel 7'], ...MUTED, viewport: { width: 390, height: 844 } } },
    // Safari on an iPhone (WebKit): the same checks as `phone` (tests pick both up with isPhone). 390×664 is
    // what an iPhone 13 shows in Safari with its bars; several checks also resize to 375×548 (iPhone SE).
    { name: 'phone-webkit', testIgnore: LOCAL_IGNORE, use: { ...devices['iPhone 13'], viewport: { width: 390, height: 664 } } },
    {
      name: 'no-webgl',
      testIgnore: LOCAL_IGNORE,
      grep: /@fallback/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        launchOptions: { args: ['--mute-audio', '--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] },
      },
    },
    {
      name: 'stage-build',
      testMatch: /stage\.spec\.ts$/,
      use: { ...devices['Pixel 7'], ...MUTED, viewport: { width: 390, height: 664 }, baseURL: `http://localhost:${STAGE_PORT}` },
    },
  ],
};

export default defineConfig(BASE_URL ? smoke : local);
