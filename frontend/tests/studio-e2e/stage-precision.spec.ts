import { readFile } from 'node:fs/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  authored,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
  exportFrame,
} from './fixtures';

const source = new URL('../fixtures/studio/project.json', import.meta.url);

async function setup(page: Page) {
  await page.setViewportSize({ width: 1720, height: 1040 });
  const password = await openWorkspace(page);
  const envelope = JSON.parse(await readFile(source, 'utf8'));
  // Keep the other sprite off the resize path when Build shows both spans.
  envelope.graph.diagram.settings.studio.sprites[1].transform.yPx = 248;
  envelope.graph.diagram.settings.studio.stageFrame = {
    widthPx: 600,
    heightPx: 360,
    background: '#f7faf9',
  };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'precision.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const stage = page.locator('.studio-stage-viewport');
  await expect(stage).toHaveAttribute('data-stage-frame-mode', 'build');
  const control = stage.getByRole('button', { name: 'Select sprite Intake front', exact: true });
  const artwork = stage
    .locator('[data-sprite-id]')
    .filter({ has: page.getByRole('button', { name: 'Select sprite Intake front', exact: true }) });
  const menu = page.getByRole('button', { name: 'Stage guides and grid', exact: true });
  const ruler = stage.getByRole('button', { name: 'Stage vertical ruler', exact: true });
  await expect(ruler).toBeVisible();
  await expect(control).toBeVisible();
  return { password, stage, control, artwork, menu, ruler };
}
async function camera(stage: Locator) {
  return stage.locator('.react-flow__viewport').evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const matrix = new DOMMatrix(getComputedStyle(element).transform);
    return { x: rect.x, y: rect.y, zoom: matrix.a };
  });
}
async function drag(page: Page, source: Locator, delta: { x: number; y: number }) {
  const box = (await source.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + delta.x, y + delta.y, { steps: 5 });
}
async function addGuide(
  page: Page,
  stage: Locator,
  axis: 'vertical' | 'horizontal',
  position: number,
) {
  const ruler = stage.locator('.canvas-ruler[data-axis="' + axis + '"]');
  const cameraNow = await camera(stage);
  const box = (await ruler.boundingBox())!;
  const x = cameraNow.x + (axis === 'vertical' ? position : 235) * cameraNow.zoom;
  const y = cameraNow.y + (axis === 'horizontal' ? position : 150) * cameraNow.zoom;
  await drag(page, ruler, { x: x - box.x - box.width / 2, y: y - box.y - box.height / 2 });
  await page.mouse.up();
  const guide = stage.locator('.canvas-guide[data-axis="' + axis + '"]').last();
  await expect(guide).toBeVisible();
  const value = Number(await guide.getAttribute('data-position'));
  expect(Math.abs(value - position) * cameraNow.zoom).toBeLessThan(1.2);
  return { value, guide };
}
test('drags Stage guides at zoom, snaps an off-frame sprite in one undo and excludes aids from export', async ({
  page,
}) => {
  const { password, stage, artwork, control, menu, ruler } = await setup(page);
  const original = await exportStudio(page);
  const svgBefore = await exportFrame(page, 'svg');
  const chartsRuler = page.getByRole('button', { name: 'Vertical ruler', exact: true });
  await expect(chartsRuler).toBeVisible();
  await control.press('Control+r');
  await expect(ruler).toBeHidden();
  await expect(chartsRuler).toBeVisible();
  await control.press('Control+r');
  await expect(ruler).toBeVisible();
  await ruler.press('Meta+r');
  await expect(ruler).toBeHidden();
  await page.keyboard.press('Meta+r');
  await expect(ruler).toBeVisible();
  await menu.press('Control+r');
  await expect(ruler).toBeHidden();
  await page.keyboard.press('Control+r');
  await expect(ruler).toBeVisible();
  const { guide, value } = await addGuide(page, stage, 'vertical', 142);
  const horizontal = await addGuide(page, stage, 'horizontal', 180);
  await menu.click();
  await page.getByRole('button', { name: 'Lock guides', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(guide).toBeDisabled();
  await expect(horizontal.guide).toBeDisabled();
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  const before = (await camera(stage)).zoom;
  await stage.getByRole('button', { name: /zoom in/i }).click();
  await expect.poll(async () => (await camera(stage)).zoom).toBeGreaterThan(before);
  const zoom = (await camera(stage)).zoom;
  await drag(page, control, { x: (value - 80) * zoom - 3, y: (horizontal.value - 120) * zoom + 3 });
  await expect(stage.getByLabel('Sprite bounds')).toBeVisible();
  await page.mouse.up();
  const moved = authored(await exportStudio(page)).sprites[0].transform;
  expect(moved.xPx).toBeCloseTo(value, 4);
  expect(moved.yPx).toBeCloseTo(horizontal.value, 4);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(artwork).toHaveCSS('left', '80px');
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await stage.getByRole('button', { name: 'Fit Stage' }).click();
  const step = (await camera(stage)).zoom;
  await drag(page, control, { x: -114 * step, y: 0 });
  await page.mouse.up();
  expect(authored(await exportStudio(page)).sprites[0].transform.xPx).toBeLessThan(-30);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(artwork).toHaveCSS('left', '80px');
  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(stage.locator('.studio-stage-rulers,.studio-stage-grid')).toHaveCount(0);
  await preview.click();
  expect(await exportFrame(page, 'svg')).toEqual(svgBefore);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(guide).toHaveAttribute('data-position', String(value));
  await expect(horizontal.guide).toHaveAttribute('data-position', String(horizontal.value));
  await expect(guide).toBeDisabled();
  await menu.click();
  await page.getByRole('button', { name: 'Lock guides', exact: true }).click();
  await page.keyboard.press('Escape');
  await guide.press('Shift+ArrowRight');
  await expect(guide).toHaveAttribute('data-position', String(Number((value + 10).toFixed(1))));
  await guide.press('Delete');
  await expect(guide).toHaveCount(0);
  await expect(horizontal.guide).toBeVisible();
  const line = (await horizontal.guide.boundingBox())!;
  const cam = await camera(stage);
  // Grab the exposed stretch, outside either sprite and the zoom controls.
  const atX = cam.x + 36 * cam.zoom;
  const atY = line.y + line.height / 2;
  await page.mouse.move(atX, atY);
  await page.mouse.down();
  await page.mouse.move(atX, atY - 14, { steps: 4 });
  await expect(stage.locator('.canvas-guide-reading')).toContainText('Y ');
  await page.mouse.up();
  const newY = Number(await horizontal.guide.getAttribute('data-position'));
  expect(Math.abs((newY - horizontal.value) * cam.zoom + 14)).toBeLessThan(1.2);
});

test('sets a rectangular Stage grid and resizes against a guide or grid with temporary overrides', async ({
  page,
}) => {
  const { password, stage, control, menu } = await setup(page);
  const svgBefore = await exportFrame(page, 'svg');
  const { value } = await addGuide(page, stage, 'vertical', 314);
  await menu.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Snap to grid', exact: true }).click();
  await page.getByLabel('Grid width (px)').fill('32');
  await page.getByLabel('Grid height (px)').fill('24');
  await page.getByLabel('Grid pattern').selectOption('dots');
  await page.keyboard.press('Escape');
  const grid = stage.locator('.studio-stage-grid');
  await expect(grid).toBeVisible();
  await expect(grid).toHaveCSS('background-image', /radial-gradient/);
  expect(await exportFrame(page, 'svg')).toEqual(svgBefore);
  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(
    stage.locator('.studio-stage-rulers,.studio-stage-grid,.studio-stage-guide-targets'),
  ).toHaveCount(0);
  await preview.click();
  await expect(grid).toBeVisible();
  const { zoom } = await camera(stage);
  await control.click();
  const resize = stage.getByRole('button', { name: 'Resize width of Intake front', exact: true });
  await drag(page, resize, { x: (318 - 280) * zoom, y: 0 });
  await page.mouse.up();
  const width = async () => authored(await exportStudio(page)).sprites[0].transform.widthPx;
  expect(await width()).toBeCloseTo(value - 80, 4);
  await drag(page, resize, { x: (350 - value) * zoom, y: 0 });
  await page.mouse.up();
  expect(await width()).toBeCloseTo(352 - 80, 4);
  await page.keyboard.down('Alt');
  await drag(page, resize, { x: 21 * zoom, y: 0 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect(Math.abs((await width()) - 293) * zoom).toBeLessThan(1.2);
  const box = (await resize.boundingBox())!;
  const current = await width();
  await drag(page, resize, { x: 10 * zoom, y: 0 });
  await page.keyboard.down('g');
  await page.mouse.move(
    box.x + box.width / 2 + (405 - 80 - current) * zoom,
    box.y + box.height / 2,
  );
  await page.mouse.up();
  await page.keyboard.up('g');
  expect(Math.abs((await width()) - 325) * zoom).toBeLessThan(1.2);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(grid).toBeVisible();
  await menu.click();
  await expect(page.getByLabel('Grid width (px)')).toHaveValue('32');
  await expect(page.getByLabel('Grid height (px)')).toHaveValue('24');
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Snap to grid', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('draws a snapped Stage rectangle with its own Cast member and Score span', async ({
  page,
}) => {
  const { stage, menu } = await setup(page);
  await menu.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Show grid', exact: true }).click();
  await page.keyboard.press('Escape');
  const x = await addGuide(page, stage, 'vertical', 120);
  const y = await addGuide(page, stage, 'horizontal', 140);
  const right = await addGuide(page, stage, 'vertical', 293);
  const bottom = await addGuide(page, stage, 'horizontal', 248);
  const original = authored(await exportStudio(page));
  const cam = await camera(stage);
  await page
    .getByRole('group', { name: 'Stage tools' })
    .getByRole('button', { name: 'Draw rectangle', exact: true })
    .click();
  await page.mouse.move(cam.x + x.value * cam.zoom - 3, cam.y + y.value * cam.zoom + 3);
  await page.mouse.down();
  await page.mouse.move(cam.x + 257 * cam.zoom, cam.y + 203 * cam.zoom, { steps: 6 });
  const readout = page.getByLabel('Sprite bounds');
  await expect(readout).toBeVisible();
  const free = await readout.innerText();
  await page.keyboard.down('g');
  await expect(readout).not.toHaveText(free);
  await page.keyboard.up('g');
  await expect(readout).toHaveText(free);
  await page.mouse.move(cam.x + 290 * cam.zoom, cam.y + 251 * cam.zoom, { steps: 6 });
  await expect(readout).toContainText('X ' + x.value);
  const snapped = await readout.innerText();
  await page.keyboard.down('Alt');
  await expect(readout).not.toHaveText(snapped);
  await page.keyboard.up('Alt');
  await expect(readout).toHaveText(snapped);
  await page.mouse.up();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(original.sprites.length + 1);
  const result = authored(await exportStudio(page));
  const sprite = result.sprites.find(
    (item) => !original.sprites.some((prev) => prev.id === item.id),
  )!;
  expect(sprite.transform.xPx).toBeCloseTo(x.value, 4);
  expect(sprite.transform.yPx).toBeCloseTo(y.value, 4);
  expect(sprite.transform.widthPx).toBeCloseTo(right.value - x.value, 4);
  expect(sprite.transform.heightPx).toBeCloseTo(bottom.value - y.value, 4);
  expect(result.cast.some((member) => member.id === sprite.castId)).toBe(true);
  expect(result.spans.filter((span) => span.spriteId === sprite.id)).toHaveLength(1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(original);
});
