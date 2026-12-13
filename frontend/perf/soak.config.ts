import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import studio from '../playwright.studio.config';

const port = 5294;
const baseURL = `http://127.0.0.1:${port}`;
const compiledBuild = process.env.VN_STUDIO_ALPHA_BUILD;

export default defineConfig({
  testDir: '.',
  testMatch: 'browser-soak.spec.ts',
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: compiledBuild ? studio.use?.baseURL : baseURL,
    viewport: { width: 1440, height: 900 },
    serviceWorkers: 'block',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
  },
  webServer: compiledBuild
    ? undefined
    : {
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        command: `npm run dev -- --config perf/soak.vite.config.ts --port ${port} --strictPort`,
        env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
        url: `${baseURL}/?studio=1`,
        timeout: 90_000,
      },
});
