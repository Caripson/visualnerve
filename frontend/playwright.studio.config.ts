import { defineConfig } from '@playwright/test';

function loopbackPort(value: string) {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65_535)
    throw new Error(`Invalid Studio test port: ${value}`);
  return port;
}

const port = loopbackPort(process.env.VISUAL_NERVE_STUDIO_TEST_PORT ?? '5183');
const baseURL = `http://127.0.0.1:${port}`;
const managedBridgePort = process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_PORT;
const bridgePort = managedBridgePort === undefined ? undefined : loopbackPort(managedBridgePort);
const bridgeURL = bridgePort === undefined ? undefined : `http://127.0.0.1:${bridgePort}`;
if (bridgePort === port) throw new Error('Studio and its test bridge require distinct ports.');
if (bridgeURL) process.env.VISUAL_NERVE_STUDIO_TEST_BRIDGE_URL = bridgeURL;

const webServer = {
  reuseExistingServer: false,
  gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
  stdout: 'pipe',
  stderr: 'pipe',
} as const;

export default defineConfig({
  testDir: './tests/studio-e2e',
  outputDir: './test-results/studio',
  reporter: [['list'], ['html', { outputFolder: './playwright-report/studio', open: 'never' }]],
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 1,
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    },
  },
  webServer: [
    {
      ...webServer,
      name: 'Studio',
      command: `npm run dev -- --config perf/soak.vite.config.ts --port ${port} --strictPort`,
      env: { VITE_VISUAL_NERVE_STUDIO_DEV: '1' },
      url: `${baseURL}/?studio=1`,
      timeout: 90_000,
    },
    ...(bridgeURL
      ? [
          {
            ...webServer,
            name: 'Studio bridge',
            command: `../bin/visual-nerve --static ../public --bridge --dev --addr 127.0.0.1:${bridgePort} --allowed-origin ${baseURL}`,
            url: `${bridgeURL}/api/v1/health`,
          },
        ]
      : []),
  ],
});
