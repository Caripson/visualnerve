import { defineConfig } from '@playwright/test';
import studio from '../playwright.studio.config';

const port = 5292;
const compiledBuild = process.env.VN_STUDIO_ALPHA_BUILD;

export default defineConfig({
  testDir: '.',
  testMatch: process.env.VN_PERF_PHYSICS === '1' ? 'browser-physics.spec.ts' : 'browser.spec.ts',
  timeout: 600_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: compiledBuild ? studio.use?.baseURL : `http://127.0.0.1:${port}`,
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: compiledBuild
    ? undefined
    : {
        command: `npm run dev -- --port ${port} --strictPort`,
        env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
        url: `http://127.0.0.1:${port}/?studio=1`,
        timeout: 90_000,
      },
});
