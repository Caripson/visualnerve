import { defineConfig } from '@playwright/test';
import studio from '../playwright.studio.config';

if (!process.env.VN_STUDIO_ALPHA_BUILD || !process.env.VN_STUDIO_NATIVE_CHROME)
  throw new Error('Provide the clean compiled Studio build and a native Chrome executable.');

export default defineConfig({
  ...studio,
  testDir: '.',
  testMatch: '**/studio-background.spec.ts',
  grep: undefined,
  webServer: undefined,
  outputDir: '../test-results/studio-background',
  reporter: 'list',
});
