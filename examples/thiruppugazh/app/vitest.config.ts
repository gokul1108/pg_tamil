import { defineConfig } from 'vitest/config';

// Unit tests only. Playwright specs under tests/ run through `pnpm test:e2e`.
export default defineConfig({
  test: {
    include: ['**/*.test.{ts,tsx}'],
    exclude: ['node_modules/**', '.next/**', 'tests/**'],
  },
});
