import { defineConfig, devices } from '@playwright/test';

// Browser tests. `npm run test:e2e` builds the site, starts it with a
// throw-away database (scripts/e2e-server.ts) and drives it in Chromium at a
// desktop and a phone size. Set E2E_BASE_URL to test a server that is already
// running instead.
const port = Number(process.env.E2E_PORT ?? 3210);
const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${port}`;

// Software WebGL, so the depth scenes render the same on a machine without a GPU.
const webglArgs = [
  '--enable-unsafe-swiftshader',
  '--use-angle=swiftshader',
  '--ignore-gpu-blocklist',
];

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: '.local/e2e-results',
  // One database is shared by every test, and several tests change it.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: '.local/e2e-report', open: 'never' }]],
  use: {
    baseURL,
    trace: 'off',
    screenshot: 'only-on-failure',
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
  },
  projects: [
    {
      name: 'desktop',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions: { args: webglArgs },
      },
    },
    {
      name: 'phone',
      // Tests that change bookings run once, on the desktop project.
      grepInvert: /@desktop-only/,
      use: { ...devices['Pixel 7'], launchOptions: { args: webglArgs } },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: 'npm run e2e:server',
        url: `${baseURL}/api/health`,
        timeout: 600_000,
        reuseExistingServer: !process.env.CI,
        stdout: 'pipe',
        stderr: 'pipe',
      },
});
