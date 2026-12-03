import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { getStudioProject } from '../../src/studio/document';
import type { StudioPlayerContent } from '../../src/studio/player/document';
import { openWorkspace } from './fixtures';

const queue = fileURLToPath(new URL('../fixtures/studio/queue-score.json', import.meta.url));
const countdown = fileURLToPath(new URL('../fixtures/studio/countdown.json', import.meta.url));
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
};

async function openStudio(page: Page, fixture = queue, title = 'Studio · Normalday and Rush') {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
}

async function downloadPackage(page: Page, controls: string[] = []) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Export Player package', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Player package', exact: true });
  for (const name of controls) await dialog.getByRole('checkbox', { name, exact: true }).check();
  await dialog.getByRole('button', { name: 'Review package', exact: true }).click();
  const review = dialog.getByRole('region', { name: 'Package content', exact: true });
  await expect(review).toBeVisible();
  if (controls.length)
    await expect(
      review.getByText(`Viewer controls · ${controls.join(', ')}`, { exact: true }),
    ).toBeVisible();
  const saved = page.waitForEvent('download', { timeout: 25_000 });
  await dialog.getByRole('button', { name: 'Download Player package', exact: true }).click();
  const zip = await saved;
  await expect(dialog).toBeHidden();
  const bytes = await readFile((await zip.path())!);
  return { bytes, name: zip.suggestedFilename(), files: unzipSync(bytes) };
}

async function servePackage(files: Record<string, Uint8Array>, includeContent: boolean) {
  const server = createServer((request, response) => {
    const pathname = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const path = pathname === '/' ? 'index.html' : pathname.slice(1);
    if (
      !Object.hasOwn(files, path) ||
      (!includeContent && ['manifest.json', 'content.json'].includes(path))
    ) {
      response.writeHead(404).end();
      return;
    }
    const bytes = files[path];
    const extension = path.split('.').at(-1) as keyof typeof types;
    response.writeHead(200, { 'Content-Type': types[extension] ?? 'application/octet-stream' });
    response.end(bytes);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

async function keepOffline(context: BrowserContext) {
  const requests: string[] = [];
  context.on('request', (request) => {
    if (/^https?:/i.test(request.url())) requests.push(request.url());
  });
  await context.setOffline(true);
  return requests;
}

function playerButton(player: Locator, name: string) {
  return player.getByRole('button', { name, exact: true });
}

async function expectOfflineAudience(page: Page, requests: string[]) {
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => indexedDB.databases())).toEqual([]);
}

test('publishes the Stage bounce and runs the extracted player offline after exact source review', async ({
  browser,
  page,
}) => {
  await openStudio(page);
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByText('Physics examples', { exact: true }).click();
  await page.getByRole('button', { name: 'Open bouncing ball example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
  const archive = await downloadPackage(page);
  await page.close();
  const published = JSON.parse(
    new TextDecoder().decode(archive.files['content.json']),
  ) as StudioPlayerContent;
  const ball = getStudioProject(published.graph)?.sprites.find(({ name }) => name === 'Ball');
  expect(ball?.id).toBeTruthy();
  const hosting = await servePackage(archive.files, true);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(player.getByRole('heading', { name: 'Bouncing ball', level: 1 })).toBeVisible();
    const stage = player.getByRole('region', { name: 'Stage', exact: true });
    const art = stage.locator(`[data-sprite-id="${ball!.id}"] .studio-stage-shape`);
    const results = stage.getByRole('region', { name: 'Physics values', exact: true });
    await expect(art).toHaveCSS('background-color', 'rgb(53, 104, 220)');
    await expect(playerButton(player, 'Play')).toBeDisabled();
    const requests = await keepOffline(viewer);

    const definitions = player.getByRole('region', { name: 'Behavior sources', exact: true });
    await definitions.getByText(/^Floor contact · v\d+$/).tap();
    await expect(definitions.getByLabel('Source for Floor contact')).toContainText(
      'on spriteContactBegin',
    );
    await playerButton(definitions, 'Allow Floor contact').tap();
    await playerButton(player, 'Play').tap();
    await expect(results.getByText(/^Hits [1-9]\d*$/)).toBeVisible();
    await expect(art).toHaveCSS('background-color', 'rgb(224, 93, 50)');
    await playerButton(player, 'Reset').tap();
    await expect(art).toHaveCSS('background-color', 'rgb(53, 104, 220)');
    await playerButton(player, 'Play').tap();
    await expect(art).toHaveCSS('background-color', 'rgb(224, 93, 50)');
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

test('opens a local ZIP offline and exposes only the published redundancy controls', async ({
  browser,
  page,
}) => {
  await openStudio(page);
  await page
    .getByRole('group', { name: 'Studio mode', exact: true })
    .getByRole('button', { name: 'Explore', exact: true })
    .click();
  await page.getByRole('button', { name: 'Open redundancy example', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Redundancy example', level: 1 })).toBeVisible();
  const archive = await downloadPackage(page, ['Primary route', 'Reserve route']);
  await page.close();
  const hosting = await servePackage(archive.files, false);
  const viewer = await browser.newContext({
    serviceWorkers: 'block',
    viewport: { width: 1100, height: 900 },
  });
  try {
    const standalone = await viewer.newPage();
    await standalone.goto(hosting.url);
    const open = standalone.getByLabel('Open Player package', { exact: true });
    await expect(open).toBeEnabled();
    const requests = await keepOffline(viewer);
    await open.setInputFiles({
      name: archive.name,
      mimeType: 'application/zip',
      buffer: archive.bytes,
    });
    const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
    await expect(
      player.getByRole('heading', { name: 'Redundancy example', level: 1 }),
    ).toBeVisible();
    const controls = player.getByRole('region', { name: 'Explore controls', exact: true });
    const primary = controls.getByRole('checkbox', { name: 'Primary route', exact: true });
    const reserve = controls.getByRole('checkbox', { name: 'Reserve route', exact: true });
    await expect(primary).toBeChecked();
    await expect(reserve).toBeChecked();
    await expect(controls.getByRole('article', { name: 'Offered load', exact: true })).toHaveCount(
      0,
    );
    await playerButton(player, 'Play').press('Enter');
    const charts = player.getByRole('region', { name: 'Charts Explore readout', exact: true });
    const stage = player.getByRole('region', { name: 'Stage Explore readout', exact: true });
    await expect(charts.getByText('Last route: Primary route', { exact: true })).toBeVisible();
    await primary.press('Space');
    await expect(primary).not.toBeChecked();
    await expect(charts.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await expect(stage.getByText('Last route: Reserve route', { exact: true })).toBeVisible();
    await reserve.click();
    await expect(reserve).not.toBeChecked();
    await expect(charts.getByText(/^Failed deliveries: [1-9]\d*$/)).toBeVisible();
    await expect(stage.getByText('Last route: No open route', { exact: true })).toBeVisible();
    await playerButton(player, 'Reset').click();
    await expect(primary).toBeChecked();
    await expect(reserve).toBeChecked();
    await expectOfflineAudience(standalone, requests);
  } finally {
    await viewer.close();
    await hosting.close();
  }
});

const scoreCases = [
  {
    fixture: countdown,
    title: 'Studio · Countdown',
    async verify(player: Locator) {
      const stage = player.getByRole('region', { name: 'Stage', exact: true });
      await expect(
        stage.getByText('Countdown · 30 Score frames per second', { exact: true }),
      ).toBeVisible();
      await expect(stage.getByText('3', { exact: true })).toHaveCount(0);
      await playerButton(player, 'Play').tap();
      await expect(stage.getByText('3', { exact: true })).toBeVisible();
      await expect(stage.getByText('2', { exact: true })).toBeVisible();
      await expect(stage.getByText('1', { exact: true })).toBeVisible();
      await expect(stage.getByText('Go!', { exact: true })).toBeVisible();
      await playerButton(player, 'Reset').tap();
      await expect(player.getByText('Live frame 0', { exact: true })).toBeVisible();
      await expect(stage.getByText('3', { exact: true })).toHaveCount(0);
    },
  },
  {
    fixture: queue,
    title: 'Studio · Normalday and Rush',
    async verify(player: Locator) {
      const stage = player.getByRole('region', { name: 'Stage', exact: true });
      const charts = player.getByRole('region', { name: 'Charts', exact: true });
      const queueLength = charts.getByLabel('Queue length', { exact: true });
      await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
      await playerButton(player, 'Play').tap();
      await expect(stage.getByText('Rush', { exact: true })).toBeVisible();
      await expect.poll(async () => Number(await queueLength.textContent())).toBeGreaterThan(10);
      await expect(queueLength).toHaveText('0');
      await expect(stage.getByText('Normalday', { exact: true })).toBeVisible();
      await expect(
        charts.getByLabel('Live model values', { exact: true }).getByText('24', { exact: true }),
      ).toBeVisible();
    },
  },
];

for (const example of scoreCases) {
  test(`plays ${example.title} on Standalone Stage with the shared logical clock offline`, async ({
    browser,
    page,
  }) => {
    await openStudio(page, example.fixture, example.title);
    const archive = await downloadPackage(page);
    await page.close();
    const hosting = await servePackage(archive.files, true);
    const viewer = await browser.newContext({
      serviceWorkers: 'block',
      hasTouch: true,
      viewport: { width: 390, height: 844 },
    });
    try {
      const standalone = await viewer.newPage();
      await standalone.goto(hosting.url);
      const player = standalone.getByRole('region', { name: 'Studio Player', exact: true });
      await expect(player.getByRole('heading', { name: example.title, level: 1 })).toBeVisible();
      const requests = await keepOffline(viewer);
      await example.verify(player);
      await expectOfflineAudience(standalone, requests);
    } finally {
      await viewer.close();
      await hosting.close();
    }
  });
}
