import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import type { StudioEnvelope, StudioProjectV1 } from '../../src/studio/document';

async function openWorkspace(page: Page) {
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

async function whiteboard(page: Page, name: string, marker: string) {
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

async function exportStudio(page: Page): Promise<StudioEnvelope> {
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

function authored(file: StudioEnvelope): StudioProjectV1 {
  return file.graph.diagram.settings.studio as StudioProjectV1;
}

test('imports, places, replaces, locks and reopens a shared Cast original', async ({ page }) => {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio whiteboard');
  await page.getByRole('button', { name: 'Blank', exact: false }).click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  const first = await whiteboard(page, 'Queue sketch.png', '#214c6d');
  await page.getByLabel('Import image to Cast').setInputFiles(first);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Queue sketch.png', exact: true });
  await expect(member).toBeVisible();
  await expect(cast.getByText('image/png · 0 uses')).toBeVisible();

  const stage = page.locator('.studio-stage');
  await cast.getByRole('button', { name: 'Place on Stage' }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(1);
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await member.dispatchEvent('dragstart', { dataTransfer: transfer });
  const stageBounds = (await stage.boundingBox())!;
  await stage.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: stageBounds.x + 65,
    clientY: stageBounds.y + 48,
  });
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();

  await page.getByRole('button', { name: 'Lock sprite', exact: true }).click();
  await expect(stage.locator('[data-locked="true"]')).toHaveCount(1);
  const original = authored(await exportStudio(page));
  expect(original.assets).toHaveLength(1);
  expect(original.sprites.map(({ castId }) => castId)).toEqual([
    original.cast[0].id,
    original.cast[0].id,
  ]);
  expect(original.sprites[0].transform).not.toEqual(original.sprites[1].transform);

  const replacement = await whiteboard(page, 'Revision.png', '#95671c');
  await cast.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByLabel('Replacement Cast image').setInputFiles(replacement);
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${replacement.buffer.toString('base64')}`,
  );
  const replaced = authored(await exportStudio(page));
  expect(replaced.sprites).toEqual(original.sprites);
  expect(replaced.cast[0].id).toBe(original.cast[0].id);
  expect(replaced.assets).toHaveLength(1);
  expect(replaced.assets[0].id).not.toBe(original.assets[0].id);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${first.buffer.toString('base64')}`,
  );

  const fileDrop = await page.evaluateHandle((bytes) => {
    const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([data], 'Stage sketch.png', { type: 'image/png' }));
    return transfer;
  }, first.buffer.toString('base64'));
  await stage.dispatchEvent('drop', {
    dataTransfer: fileDrop,
    clientX: stageBounds.x + 120,
    clientY: stageBounds.y + 95,
  });
  await expect(cast.getByRole('button', { name: 'Stage sketch.png', exact: true })).toBeVisible();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(3);
  const direct = authored(await exportStudio(page));
  expect(direct.assets).toEqual(original.assets);
  expect(direct.cast).toHaveLength(2);
  expect(direct.cast.map(({ content }) => content)).toEqual([
    original.cast[0].content,
    original.cast[0].content,
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  await page.getByLabel('Import image to Cast').setInputFiles({
    name: 'Invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expect(cast.getByRole('alert')).toContainText(/image|PNG/);
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  const addNode = page.getByRole('button', { name: 'Add node', exact: true });
  await addNode.click();
  await addNode.click();
  await expect(stage.locator('.react-flow__node')).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  const final = await exportStudio(page);
  expect(authored(final)).toEqual(original);
  expect(final.graph.nodes).toHaveLength(2);
});
