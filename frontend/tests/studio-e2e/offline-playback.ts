import { readFile } from 'node:fs/promises';
import { expect, type Browser, type Page, type Locator } from '@playwright/test';
import { unzipSync } from 'fflate';
import { button, openExport, review, servePackage } from './player-preview-fixtures';
export async function offlinePlayback(
  page: Page,
  browser: Browser,
  check: (view: Locator) => Promise<void>,
) {
  await offlinePackage(page, browser, async (player) => {
    await button(player, 'Play').click();
    await check(player.getByRole('region', { name: 'Stage', exact: true }));
  });
}
export async function offlinePackage(
  page: Page,
  browser: Browser,
  check: (player: Locator) => Promise<void>,
) {
  const publish = await openExport(page);
  await expect(button(publish, 'Review package')).toBeVisible();
  await review(publish);
  const download = page.waitForEvent('download');
  await button(publish, 'Download Player package').click();
  const archive = await download;
  const buffer = await readFile(await archive.path());
  const hosting = await servePackage(unzipSync(buffer), false);
  const viewer = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const offline = await viewer.newPage();
    await offline.goto(hosting.url);
    const open = offline.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests: string[] = [];
    await viewer.route(/^https?:/, (route) => {
      requests.push(route.request().url());
      return route.abort();
    });
    await open.setInputFiles({
      name: archive.suggestedFilename(),
      mimeType: 'application/zip',
      buffer,
    });
    const player = offline.getByRole('region', { name: 'Studio Player', exact: true });
    await check(player);
    expect(requests).toEqual([]);
  } finally {
    await viewer.close();
    await hosting.close();
  }
}
