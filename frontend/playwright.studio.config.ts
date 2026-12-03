import { defineConfig } from '@playwright/test';

const port = 5183;

export default defineConfig({
  testDir: './tests/studio-e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
    url: `http://127.0.0.1:${port}/?studio=1`,
    reuseExistingServer: false,
  },
});
