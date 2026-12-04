import { defineConfig } from '@playwright/test';

const port = 5292;

export default defineConfig({
  testDir: '.',
  testMatch: 'browser.spec.ts',
  timeout: 600_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
    url: `http://127.0.0.1:${port}/?studio=1`,
    timeout: 90_000,
  },
});
