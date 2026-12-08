import { defineConfig, devices } from '@playwright/test';

// End-to-end checks against the production build (`vite preview`), on a desktop profile and a phone profile
// in Chromium and in WebKit (iPhone), plus a desktop profile with WebGL switched off to exercise the 2D fallback.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 180_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
    // Safari on an iPhone (WebKit): the same checks as `phone` (tests pick both up with isPhone). 390×664 is
    // what an iPhone 13 shows in Safari with its bars; several checks also resize to 375×548 (iPhone SE).
    { name: 'phone-webkit', use: { ...devices['iPhone 13'], viewport: { width: 390, height: 664 } } },
    {
      name: 'no-webgl',
      grep: /@fallback/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 900 },
        launchOptions: { args: ['--disable-webgl', '--disable-webgl2', '--disable-3d-apis'] },
      },
    },
  ],
});
