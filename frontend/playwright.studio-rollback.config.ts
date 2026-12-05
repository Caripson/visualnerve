import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/studio-release-rollback.spec.ts',
  outputDir: './test-results/studio-rollback',
  reporter: 'list',
  timeout: 90_000,
  expect: { timeout: 12_000 },
  use: {
    viewport: { width: 1440, height: 980 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
});
