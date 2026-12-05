import { readFile } from 'node:fs/promises';
import { expect, type Locator, type Page } from '@playwright/test';
import type { StudioEnvelope, StudioProjectV1 } from '../../src/studio/document';

export async function openWorkspace(page: Page) {
  const password = 'Disposable Studio browser testing passphrase';
  await page.goto('/?studio=1');
  await page.getByLabel('New workspace password', { exact: true }).fill(password);
  await page.getByLabel('Confirm new password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Create encrypted workspace', exact: true }).click();
  await page.getByLabel('I have saved my recovery key in a protected location.').check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I accept local storage and offline caching', { exact: true }).check();
  await page.getByRole('button', { name: 'Accept and continue', exact: true }).click();
  return password;
}

export async function dragCastMemberToStage(page: Page, member: Locator) {
  const surface = page.locator('.studio-stage-surface');
  await member.hover();
  const { x, y, width, height } = (await surface.boundingBox())!;
  const dropX = Math.round(x + width * 0.65);
  const dropY = Math.round(y + height * 0.55);
  await page.mouse.down();
  try {
    await page.mouse.move(dropX, dropY, { steps: 20 });
    // WebKit needs another movement over the drop target to dispatch dragover.
    await page.mouse.move(dropX + 1, dropY);
    await page.mouse.move(dropX, dropY);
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
