import { expect, test, type Page, type Locator } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioVector } from '../../src/studio/document';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { offlinePlayback } from './offline-playback';
import { injectStudioWriteFault } from './studio-write-fault-fixtures';

test.use({ viewport: { width: 1650, height: 1090 }, actionTimeout: 11000 });

async function setup(page: Page) {
  const password = await openWorkspace(page);
  const graph = blankGraph('Vector lab');
  const project = emptyStudioProject();
  project.stageFrame = { background: '#fffadf', widthPx: 640, heightPx: 360 };
  graph.diagram.settings.studio = project;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'wing.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.getByRole('heading', { name: graph.diagram.name, level: 1, exact: true });
  await expect(title).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const panel = page.getByRole('region', { name: 'Vector Shape panel', exact: true });
  const stage = page.locator('.studio-dock-stage');
  const canvas = panel.getByRole('application', { name: 'Vector canvas' });
  const name = panel.getByLabel('Vector name', { exact: true });
  const paper = canvas.locator('[data-vector-paper]');
  const point = (i: number, j = 0) =>
    canvas.locator('rect[data-v-path="' + j + '"][data-v-point="' + i + '"]');
  const at = async (x: number, y: number) => {
    const bounds = (await paper.boundingBox())!;
    return [bounds.x + (bounds.width * x) / 320, bounds.y + (bounds.height * y) / 240] as const;
  };
  const draw = async (x: number, y: number, dx = 0, dy = 0) => {
    await page.mouse.move(...(await at(x, y)));
    await page.mouse.down();
    if (dx || dy) await page.mouse.move(...(await at(x + dx, y + dy)), { steps: 5 });
    await page.mouse.up();
  };
  const close = async () => {
    await button(panel, 'Close Vector Shape panel').click();
    await expect(panel).toBeHidden();
  };
  const open = async () => {
    await button(page, 'Window').click();
    await button(page, 'Open Vector Shape').click();
    await expect(canvas).toBeVisible();
  };
  const art = stage.locator('[data-sprite-id] [data-studio-vector]');
  return {
    panel,
    canvas,
    cast,
    name,
    art,
    point,
    stage,
    title,
    close,
    open,
    draw,
    paper,
    password,
  };
}
async function number(panel: Locator, label: string, n: number) {
  const input = panel.getByRole('spinbutton', { name: label, exact: true });
  await input.fill(String(n));
  await input.press('Enter');
}
async function wing(a: Awaited<ReturnType<typeof setup>>) {
  await a.name.fill('Kingfisher wing');
  await a.draw(30, 194);
  await a.draw(126, 65, 58, -26);
  await a.draw(290, 44);
  await a.draw(175, 168, -58, 30);
  await a.draw(30, 194);
  await expect(a.panel.getByLabel('Closed', { exact: true })).toBeChecked();
  await a.panel.getByLabel('Fill type').selectOption('linear');
  await number(a.panel, 'Gradient angle', 42);
  await number(a.panel, 'Gradient cycles', 2);
  await number(a.panel, 'Gradient spread (%)', 86);
  await number(a.panel, 'Gradient offset X (%)', 7);
  await number(a.panel, 'Stroke width', 4);
}

test('Pen draws cubic paths, both sprites follow Cast and a separate copy survives undo, reload and offline playback', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const a = await setup(page);
  const { panel, cast, canvas, name, title, art, close, password } = a;
  await a.open();
  await wing(a);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await button(panel, 'Save and place on Score').click();
  await expect(panel.getByRole('alert')).toContainText('aborted');
  await expect(art).toHaveCount(0);
  await button(panel, 'Save and place on Score').click();
  await expect(art).toHaveCount(1);
  await expect(panel.getByText('1 sprite', { exact: true })).toBeVisible();
  await close();
  const card = button(cast, 'Kingfisher wing');
  await card.press('Enter');
  await button(cast, 'Place at Score frame').press('Enter');
  await expect(art).toHaveCount(2);
  const first = authored(await exportStudio(page));
  expect(first.cast).toHaveLength(1);
  expect(first.spans).toHaveLength(2);
  const content = first.cast[0].content as StudioVector;
  expect(content.paths[0].vertices).toHaveLength(4);
  expect(content.paths[0].vertices[1]).toHaveProperty('out');
  expect(content.fill).toMatchObject({
    kind: 'linear',
    cycles: 2,
    angle: 42,
    spread: 86,
    offsetX: 7,
  });
  await card.dblclick();
  await expect(canvas).toBeVisible();
  await expect(name).toHaveValue('Kingfisher wing');
  await panel.getByLabel('Fill type').selectOption('radial');
  await a.point(1).click();
  await number(panel, 'Point X', 111);
  await button(panel, 'Save to Cast').click();
  await expect(art.locator('radialGradient')).toHaveCount(2);
  const paths = await art
    .locator('path')
    .evaluateAll((nodes) => nodes.map((el) => el.getAttribute('d')));
  expect(paths[0]).toBe(paths[1]);
  expect(paths[0]).toContain('111 ');
  await close();
  const shared = authored(await exportStudio(page));
  expect(shared.sprites).toEqual(first.sprites);
  expect(shared.spans).toEqual(first.spans);
  await button(page, 'Edit vector shape in Cast').click();
  await expect(panel.getByText(/links only Kingfisher wing/)).toBeVisible();
  await panel.getByLabel('Fill type').selectOption('solid');
  await button(panel, 'Save as separate copy').click();
  await expect(name).toHaveValue('Kingfisher wing copy');
  await close();
  const detached = authored(await exportStudio(page));
  expect(new Set(detached.sprites.map((s) => s.castId)).size).toBe(2);
  expect(detached.sprites.map((s) => s.transform)).toEqual(first.sprites.map((s) => s.transform));
  expect(detached.spans).toEqual(first.spans);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(shared);
  await button(page, 'Redo').click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(detached);
  await expect(art.locator('radialGradient')).toHaveCount(1);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('radialGradient');
  expect(svg).toContain('111 ');
  expect((await exportFrame(page, 'png')).byteLength).toBeGreaterThan(2000);
  await offlinePlayback(page, browser, async (view) => {
    const vector = view.locator('[data-sprite-id] [data-studio-vector]');
    await expect(vector).toHaveCount(2);
    await expect(vector.locator('radialGradient')).toHaveCount(1);
    await expect(vector.locator('path').first()).toHaveAttribute('d', paths[0]!);
  });
});

test('open paths, point insertion, multiple selection, pivot, hand, zoom and guarded drafts', async ({
  page,
}) => {
  const { cast, panel, canvas, open, close, draw, point, paper, name } = await setup(page);
  await button(cast, 'New vector shape').click();
  await expect(canvas).toBeVisible();
  await name.fill('River');
  await draw(40, 40);
  await page.keyboard.down('Shift');
  await draw(252, 46);
  await page.keyboard.up('Shift');
  const first = await point(0).getAttribute('y');
  await expect(point(1)).toHaveAttribute('y', first!);
  await page.keyboard.down('Alt');
  await draw(142, 40);
  await page.keyboard.up('Alt');
  await expect(point(2)).toBeVisible();
  await page.keyboard.down('Alt');
  await draw(142, 40, 36, 26);
  await page.keyboard.up('Alt');
  const handle = canvas.locator('[data-v-handle="out"]');
  await expect(handle).toBeVisible();
  await button(panel, 'Select points').click();
  await point(0).click();
  await point(2).click({ modifiers: ['Shift'] });
  await page.keyboard.press('ArrowDown');
  await expect(point(0)).not.toHaveAttribute('y', first!);
  await page.keyboard.press('Backspace');
  await expect(point(1)).toHaveCount(0);
  await button(panel, 'Undo vector edit').click();
  await expect(point(2)).toBeVisible();
  await draw(14, 14, 276, 95);
  await expect(panel.getByText('3 points selected')).toBeVisible();
  await button(panel, 'Registration point').click();
  await draw(80, 60);
  await button(panel, 'Hand').click();
  const b = (await paper.boundingBox())!;
  await draw(140, 90, 35, -20);
  expect((await paper.boundingBox())!.x).toBeGreaterThan(b.x + 10);
  await button(panel, 'Zoom in').click();
  expect((await paper.boundingBox())!.width).toBeGreaterThan(b.width);
  await button(panel, 'Fit vector').click();
  await close();
  await open();
  await expect(name).toHaveValue('River');
  await button(panel, 'New vector').click();
  await button(panel, 'Keep editing').click();
  await button(panel, 'Save to Cast').click();
  await expect(panel.getByText('Saved to Cast')).toBeVisible();
  await close();
  const original = authored(await exportStudio(page));
  expect(original.sprites).toHaveLength(0);
  const river = original.cast[0].content as StudioVector;
  expect(river.paths[0].closed).toBe(false);
  expect(river.paths[0].vertices[1].in).toBeDefined();
  expect(river.regPoint?.x).toBeCloseTo(0.25, 2);
  expect(river.regPoint?.y).toBeCloseTo(0.25, 2);
});

test('split a closed curve, constrain the selected point and save the last number with the keyboard', async ({
  page,
}) => {
  const a = await setup(page);
  const { canvas, panel, point, draw, close } = a;
  await a.open();
  await a.name.fill('Sail');
  await draw(25, 40);
  await draw(285, 40);
  await draw(285, 210);
  await draw(25, 40);
  await draw(150, 40);
  await expect(point(3)).toBeVisible();
  const y = await point(1).getAttribute('y');
  await page.keyboard.down('Shift');
  await draw(150, 40, 44, 5);
  await page.keyboard.up('Shift');
  await expect(point(1)).toHaveAttribute('y', y!);
  await expect.poll(async () => Number(await point(1).getAttribute('x'))).toBeGreaterThan(180);
  await canvas.press('Enter');
  await draw(65, 49);
  await draw(188, 82);
  await expect(point(1, 1)).toBeVisible();
  const stroke = panel.getByLabel('Stroke width', { exact: true });
  await stroke.fill('101');
  await stroke.press('Control+s');
  await expect(panel.getByRole('alert')).toContainText('allowed range');
  await stroke.fill('7');
  await stroke.press('Control+s');
  await expect(panel.getByText('Saved to Cast')).toBeVisible();
  await close();
  const project = authored(await exportStudio(page));
  const sail = project.cast[0].content as StudioVector;
  expect(sail.strokeWidthPx).toBe(7);
  expect(sail.paths.map((p) => [p.closed, p.vertices.length])).toEqual([
    [true, 4],
    [false, 2],
  ]);
});

test('recover a changed draft in Cast if undo removes the original and its sprite', async ({
  page,
}) => {
  const a = await setup(page);
  const { panel, open, close, name, draw, art } = a;
  await open();
  await name.fill('Tern');
  await draw(20, 40);
  await draw(200, 40);
  await button(panel, 'Save and place on Score').click();
  await expect(panel.getByText('1 sprite', { exact: true })).toBeVisible();
  await number(panel, 'Stroke width', 8);
  await close();
  await button(page, 'Undo').click();
  await expect(art).toHaveCount(0);
  await open();
  await expect(panel.getByRole('alert')).toContainText('original changed');
  await expect(button(panel, 'Save to Cast')).toBeDisabled();
  await button(panel, 'Save as separate copy').click();
  await expect(name).toHaveValue('Tern copy');
  await close();
  const project = authored(await exportStudio(page));
  expect(project.sprites).toHaveLength(0);
  expect(project.cast).toMatchObject([{ name: 'Tern copy', content: { strokeWidthPx: 8 } }]);
});
