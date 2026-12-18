import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against a production build: `pnpm build`, then `pnpm test:e2e`.
// The web server is `next start`, which refuses to run without a build, and an existing
// server is never reused, so a `next dev` server on the port cannot stand in for it.
const port = Number(process.env.E2E_PORT || 3100);

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
