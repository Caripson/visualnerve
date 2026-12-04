import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

const port = 5293;
const baseURL = `http://127.0.0.1:${port}`;
const chromeExecutable = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;

export default defineConfig({
  testDir: '../tests/studio-e2e',
  testMatch: '**/standalone-player.spec.ts',
  grep: /keeps hosted Player playback and its text readouts accessible across viewport sizes$/,
  outputDir: '../test-results/player-matrix',
  timeout: 60_000,
  workers: 1,
  use: { baseURL },
  projects: [
    {
      name: 'chrome',
      use: {
        browserName: 'chromium',
        ...(chromeExecutable
          ? { launchOptions: { executablePath: chromeExecutable } }
          : { channel: 'chrome' }),
      },
    },
    { name: 'edge', use: { browserName: 'chromium', channel: 'msedge' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
  webServer: {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    command: `npm run dev -- --port ${port} --strictPort`,
    env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
    url: baseURL,
    reuseExistingServer: false,
  },
});
