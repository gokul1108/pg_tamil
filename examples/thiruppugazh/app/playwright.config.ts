import { existsSync } from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run against a production build: `pnpm build`, then `pnpm test:e2e`.
// The server is attached only once a build exists, so an empty suite passes before T2.3.
const port = 3100;
const hasBuild = existsSync(new URL('./.next/BUILD_ID', import.meta.url));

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
  ...(hasBuild && {
    webServer: {
      command: 'pnpm start',
      url: `http://localhost:${port}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  }),
});
