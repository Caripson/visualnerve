import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph, newNode } from '../../src/model/types';
import { acknowledge } from './fixtures';

test.skip(
  process.env.VITE_VISUAL_NERVE_BEHAVIORS_PREVIEW !== '1',
  'Requires the Behavior preview build',
);

async function downloadDiagram(page: Page, format: 'png' | 'svg') {
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Export format', { exact: true }).selectOption(format);
  await dialog.getByLabel('Export area', { exact: true }).selectOption('complete');
  if (format === 'png') await dialog.getByLabel('Export resolution').selectOption('1');
  const pending = page.waitForEvent('download', { timeout: 30000 });
  await dialog.getByRole('button', { name: 'Export', exact: true }).click();
  const download = await pending;
  await expect(dialog).toHaveCount(0);
  return readFile((await download.path())!);
}

test('a v3 workflow saves settings, a connected card and exportable drawing with one undo step', async ({
  page,
}) => {
  const graph = blankGraph('Workflow marker diagram');
  graph.nodes = [newNode(graph.diagram.id, { title: 'Anchor', x: 90, y: 120 })];
  await page.goto('?behaviors=1');
  await acknowledge(page);
  await page.getByLabel('Import file').setInputFiles({
    name: 'workflow-marker.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(graph)),
  });
  await expect(page.getByRole('heading', { name: graph.diagram.name, level: 1 })).toBeVisible();
  const library = page.getByRole('button', { name: 'Behavior library', exact: true });
  const grid = page.getByRole('button', { name: 'Toggle grid', exact: true });
  const snap = page.getByRole('button', { name: 'Snap to grid', exact: true });
  const rulers = page.getByRole('button', { name: 'Rulers and guides', exact: true });
  const drawing = page.getByTestId('drawing-layer').locator('[data-drawing-stroke-id]');
  const card = page.locator('.react-flow__node').filter({ hasText: 'Workflow note' });
  const connections = page.locator('.react-flow__edge');

  await library.click();
  await page.getByRole('button', { name: 'New behavior', exact: true }).click();
  await page.getByRole('combobox', { name: 'Language version', exact: true }).selectOption('3');
  await page
    .getByRole('textbox', { name: 'Behavior name', exact: true })
    .fill('Build a workflow marker');
  await page.getByRole('textbox', { name: 'Behavior source', exact: true })
    .fill(`parameter anchor as node
on run
  set diagram "grid" to false
  set diagram "snap" to true
  set diagram "rulers" to false
  create node "note" named "Workflow note" at 240 180 as card
  connect card to anchor
  draw line from 150 70 to 260 70 color "#ff00aa" width 8
  draw rectangle from 240 180 to 460 280 color "#00ccaa" width 6
end`);
  await page.getByRole('button', { name: 'Activate source', exact: true }).click();
  const definition = page.getByRole('article', { name: 'Build a workflow marker', exact: true });
  await definition.getByText('Manual workflow', { exact: true }).click();
  await definition
    .getByRole('combobox', { name: 'anchor', exact: true })
    .selectOption({ label: 'Anchor' });
  await definition.getByRole('button', { name: 'Run workflow', exact: true }).click();
  await expect(definition.getByText('Workflow complete', { exact: true })).toBeVisible();
  await expect(card).toHaveCount(1);
  const nodeId = await card.getAttribute('data-id');
  await expect(connections).toHaveCount(1);
  await expect(drawing).toHaveCount(2);
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(rulers).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  await expect(card).toHaveCount(0);
  await expect(connections).toHaveCount(0);
  await expect(drawing).toHaveCount(0);
  await expect(grid).toHaveAttribute('aria-pressed', 'true');
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  await expect(rulers).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(card).toHaveAttribute('data-id', nodeId!);
  await expect(drawing).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await page.reload();
  await expect(card).toHaveAttribute('data-id', nodeId!);
  await expect(connections).toHaveCount(1);
  await expect(drawing).toHaveCount(2);
  await expect(grid).toHaveAttribute('aria-pressed', 'false');
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await expect(rulers).toHaveAttribute('aria-pressed', 'false');
  const svg = (await downloadDiagram(page, 'svg')).toString('utf8');
  expect(svg).toMatch(
    /<path data-drawing-stroke-id="[^"]+"[^>]+stroke="rgb\(255, 0, 170\)"[^>]+stroke-width="8px"/u,
  );
  expect(svg).toMatch(
    /<path data-drawing-stroke-id="[^"]+"[^>]+stroke="rgb\(0, 204, 170\)"[^>]+stroke-width="6px"/u,
  );
  const png = await downloadDiagram(page, 'png');
  const colors = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
    const found = [false, false];
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index + 3] !== 255 || pixels[index + 2] !== 170) continue;
      if (pixels[index] === 255 && pixels[index + 1] === 0) found[0] = true;
      if (pixels[index] === 0 && pixels[index + 1] === 204) found[1] = true;
    }
    return found;
  }, png.toString('base64'));
  expect(colors).toEqual([true, true]);
});
