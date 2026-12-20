import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, type BrowserContext, type Locator, type Page } from '@playwright/test';
import type { StudioEnvelope, StudioProjectV1 } from '../../src/studio/document';

const compiledOrigin = 'https://visualnerve.caripson.com';

export async function routeCompiledStudio(context: BrowserContext, build: string) {
  await context.route(/^https?:\/\//, async (route) => {
    const request = route.request();
    const { origin, pathname } = new URL(request.url());
    if (origin !== compiledOrigin || request.method() !== 'GET' || pathname === '/sw.js')
      return route.abort();
    const filename = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    try {
      await route.fulfill({ path: join(build, filename) });
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
      await route.fulfill({ status: 404 });
    }
  });
}

export async function exportFrame(page: Page, format: 'png' | 'svg', transparent = false) {
  await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export Stage', exact: true });
  await dialog
    .getByRole('combobox', { name: 'Stage export format', exact: true })
    .selectOption(format);
  if (transparent) await dialog.getByLabel('Transparent background').check();
  const file = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const contents = await readFile((await (await file).path())!);
  await expect(dialog).toBeHidden();
  return contents;
}

export async function openWorkspace(page: Page, { fromHomepage = false } = {}) {
  const password = 'Disposable Studio browser testing passphrase';
  const compiledBuild = process.env.VN_STUDIO_ALPHA_BUILD;
  if (compiledBuild) await routeCompiledStudio(page.context(), compiledBuild);
  if (compiledBuild && fromHomepage) {
    await page.goto(compiledOrigin);
    await page.getByRole('link', { name: 'Open the Studio preview' }).click();
    await expect(page).toHaveURL(`${compiledOrigin}/app/?studio=1`);
  } else {
    await page.goto(compiledBuild ? `${compiledOrigin}/app/?studio=1` : '/?studio=1');
  }
  await page.getByLabel('New workspace password', { exact: true }).fill(password);
  await page.getByLabel('Confirm new password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create encrypted workspace', exact: true }).click();
  await page.getByLabel('I have saved my recovery key in a protected location.').check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I accept local storage and offline caching', { exact: true }).check();
  await page.getByRole('button', { name: 'Accept and continue', exact: true }).click();
  return password;
}

export async function unlockStudioWorkspace(page: Page, password: string) {
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
}

export async function downloadEncryptedWorkspaceBackup(page: Page) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data', exact: true }).click();
  const bytes = await readFile((await (await download).path())!);
  await expect(page.getByText(/^Encrypted backup downloaded\./)).toBeVisible();
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  return bytes;
}

export async function reviewEncryptedWorkspaceBackup(page: Page, backup: Buffer, password: string) {
  await page.getByRole('button', { name: 'Local only: storage and privacy', exact: true }).click();
  await page.getByLabel('Restore backup file').setInputFiles({
    name: 'studio-workspace-backup.json',
    mimeType: 'application/json',
    buffer: backup,
  });
  const unlock = page.getByRole('dialog', { name: 'Unlock encrypted backup', exact: true });
  await unlock.getByLabel('Backup password', { exact: true }).fill(password);
  await unlock.getByRole('button', { name: 'Read backup', exact: true }).click();
  return page.getByRole('dialog', { name: 'Import Visual Nerve backup', exact: true });
}

export async function replaceEncryptedWorkspaceBackup(
  page: Page,
  backup: Buffer,
  password: string,
) {
  const restore = await reviewEncryptedWorkspaceBackup(page, backup, password);
  await restore.getByLabel('Replace all local data', { exact: true }).check();
  await restore.getByLabel('Confirm replacement of all local data', { exact: true }).check();
  await restore.getByRole('button', { name: 'Restore backup', exact: true }).click();
  await expect(restore).toBeHidden();
}

export function dragCastMemberToStage(page: Page, member: Locator) {
  return dragStudioItem(page, member, page.locator('.studio-stage-surface'), { x: 0.65, y: 0.55 });
}

export async function dragStudioItem(
  page: Page,
  source: Locator,
  target: Locator,
  targetFraction = { x: 0.5, y: 0.5 },
) {
  const reveal = (locator: Locator) =>
    locator.evaluate((element) =>
      element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
    );
  const hitPoint = (locator: Locator, fraction: { x: number; y: number }) =>
    locator.evaluate((element, fraction) => {
      const bounds = element.getBoundingClientRect();
      const x = bounds.left + bounds.width * fraction.x;
      const y = bounds.top + bounds.height * fraction.y;
      return { x, y, exposed: element.contains(document.elementFromPoint(x, y)) };
    }, fraction);
  const endpoints = async () => ({
    from: await hitPoint(source, { x: 0.5, y: 0.5 }),
    to: await hitPoint(target, targetFraction),
  });

  // Reveal both independently scrolling panels before WebKit presses the mouse.
  await reveal(target);
  await reveal(source);
  await expect
    .poll(async () => {
      const { from, to } = await endpoints();
      return from.exposed && to.exposed;
    })
    .toBe(true);
  const { from, to } = await endpoints();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  try {
    await page.mouse.move(to.x, to.y, { steps: 20 });
    // WebKit needs another movement over the drop target to dispatch dragover.
    await page.mouse.move(to.x + 1, to.y);
    await page.mouse.move(to.x, to.y);
  } finally {
    await page.mouse.up();
  }
}

export async function whiteboard(page: Page, name: string, marker: string) {
  const data = await page.evaluate((color) => {
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 320;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fffff4';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 3;
    ctx.strokeStyle = color;
    ctx.strokeRect(35, 100, 150, 67);
    ctx.strokeRect(310, 100, 155, 67);
    ctx.beginPath();
    ctx.moveTo(185, 133);
    ctx.lineTo(310, 133);
    ctx.lineTo(295, 119);
    ctx.moveTo(310, 133);
    ctx.lineTo(295, 145);
    ctx.stroke();
    ctx.font = '23px sans-serif';
    ctx.fillStyle = color;
    ctx.fillText('Arrivals', 61, 143);
    ctx.fillText('Checkout', 338, 143);
    return canvas.toDataURL('image/png').split(',')[1];
  }, marker);
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') };
}

export async function exportStudio(page: Page): Promise<StudioEnvelope> {
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Export diagram', exact: true });
  await dialog.getByRole('combobox', { name: 'Export format' }).selectOption('json');
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const file = await download;
  const result = JSON.parse(await readFile((await file.path())!, 'utf8')) as StudioEnvelope;
  await expect(dialog).toBeHidden();
  expect(result.format).toBe('visual-nerve-studio');
  return result;
}

export function authored(file: StudioEnvelope): StudioProjectV1 {
  return file.graph.diagram.settings.studio as StudioProjectV1;
}

export function stageCamera(stage: Locator) {
  return stage.evaluate((element) => {
    const surface = element.querySelector('.react-flow__viewport')!;
    const { width, height } = element.getBoundingClientRect();
    const corner = element.querySelector('.canvas-ruler-corner')?.getBoundingClientRect();
    const { e: x, f: y, a: zoom } = new DOMMatrixReadOnly(getComputedStyle(surface).transform);
    const center = [
      Math.round(((width + (corner?.width ?? 0)) / 2 - x) / zoom),
      Math.round(((height + (corner?.height ?? 0)) / 2 - y) / zoom),
    ];
    return { width, height, x, y, zoom, center };
  });
}

export async function panStage(stage: Locator) {
  const corner = (await stage
    .getByRole('button', { name: 'Stage ruler origin', exact: true })
    .boundingBox())!;
  const x = corner.x + corner.width + 8;
  const y = corner.y + corner.height + 8;
  const { mouse } = stage.page();
  await mouse.move(x, y);
  await mouse.down();
  await mouse.move(x + 61, y + 22, { steps: 4 });
  await mouse.up();
}
