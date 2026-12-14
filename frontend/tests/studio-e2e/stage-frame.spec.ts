import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { injectStudioWriteFault } from './studio-write-fault-fixtures';

const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const title = 'Studio · Shared Cast and two sprites';
const expectedFrame = { widthPx: 300, heightPx: 240, background: '#123456' };

async function setStageFrame(page: Page) {
  await page.getByRole('button', { name: 'Stage settings', exact: true }).click();
  const form = page.getByRole('form', { name: 'Stage frame', exact: true });
  await form.getByLabel('Frame width (px)').fill(String(expectedFrame.widthPx));
  await form.getByLabel('Frame height (px)').fill(String(expectedFrame.heightPx));
  await form.getByRole('combobox', { name: 'Background', exact: true }).selectOption('solid');
  await form.getByLabel('Background color').fill(expectedFrame.background);
  await form.getByRole('button', { name: 'Create frame', exact: true }).click();
  const frame = page.locator('[data-stage-frame]');
  await expect(frame).toHaveCSS('background-color', 'rgb(18, 52, 86)');
  return frame;
}

async function exportFrame(page: Page, format: 'png' | 'svg', transparent = false) {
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

test('discards unsaved Stage frame settings after restoring the same project', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  const projectTitle = page.locator('.document-title h1');
  await expect(projectTitle).toHaveText(title);
  const frame = await setStageFrame(page);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  const original = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const form = page.getByRole('form', { name: 'Stage frame', exact: true });
  const width = form.getByLabel('Frame width (px)');
  const background = form.getByRole('combobox', { name: 'Background', exact: true });
  const save = form.getByRole('button', { name: 'Save frame', exact: true });
  await width.fill('500');
  await background.selectOption('transparent');
  await projectTitle.getByRole('button').click();
  const rename = page.getByRole('textbox', { name: 'Project name', exact: true });
  await rename.fill('Working Stage frame');
  await rename.press('Enter');
  await expect(projectTitle).toHaveText('Working Stage frame');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await expect(width).toHaveValue('500');
  await expect(background).toHaveValue('transparent');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(projectTitle).toHaveText(title);
    await save.click();
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(original.graph.diagram.id);
    expect(authored(restored)).toEqual(authored(original));
    await expect(width).toHaveValue(String(expectedFrame.widthPx));
    await expect(background).toHaveValue('solid');
    await expect(frame).toHaveCSS('background-color', 'rgb(18, 52, 86)');

    await width.fill('360');
    await background.selectOption('transparent');
    await save.click();
    expect(authored(await exportStudio(page)).stageFrame).toEqual({
      ...expectedFrame,
      widthPx: 360,
      background: 'transparent',
    });
  } finally {
    await sibling.close();
  }
});

test('keeps the Stage frame and its draft intact when encrypted saves fail', async ({ page }) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const frame = await setStageFrame(page);
  const original = await exportStudio(page);
  const form = page.getByRole('form', { name: 'Stage frame', exact: true });
  const width = form.getByLabel('Frame width (px)');
  const background = form.getByRole('combobox', { name: 'Background', exact: true });
  const alert = form.getByRole('alert');
  const save = form.getByRole('button', { name: 'Save frame', exact: true });
  const remove = form.getByRole('button', { name: 'Remove frame', exact: true });
  await expect(remove).toHaveText('');
  await expect(remove).toHaveAttribute('title', 'Remove frame');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  await width.fill('360');
  await background.selectOption('transparent');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.click();
  await expect(alert).toContainText('Encrypted workspace transaction aborted.');
  await expect(frame).toHaveCSS('width', '300px');
  await expect(frame).toHaveCSS('background-color', 'rgb(18, 52, 86)');
  await expect(width).toHaveValue('360');
  await expect(background).toHaveValue('transparent');
  expect((await exportStudio(page)).graph).toEqual(original.graph);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('viewBox="0 0 300 240"');
  expect(svg).toContain(expectedFrame.background);

  await save.click();
  await expect(alert).toHaveCount(0);
  await expect(frame).toHaveCSS('width', '360px');
  const committed = await exportStudio(page);
  expect(committed.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(authored(committed).stageFrame).toEqual({
    ...expectedFrame,
    widthPx: 360,
    background: 'transparent',
  });
  await undo.click();
  await expect(frame).toHaveCSS('width', '300px');
  await redo.click();
  await expect(frame).toHaveCSS('width', '360px');
  const beforeRemoval = await exportStudio(page);

  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await remove.press('Enter');
  await expect(alert).toContainText('Injected Studio write quota failure.');
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(frame).toHaveCSS('width', '360px');
  expect((await exportStudio(page)).graph).toEqual(beforeRemoval.graph);
  await remove.click();
  await expect(frame).toHaveCount(0);
  await expect(preview).toHaveAttribute('aria-pressed', 'false');
  const removed = await exportStudio(page);
  expect(removed.graph.diagram.version).toBe(beforeRemoval.graph.diagram.version + 1);
  expect(authored(removed).stageFrame).toBeUndefined();
  await undo.click();
  await expect(frame).toHaveCSS('width', '360px');
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(frame).toHaveCSS('width', '360px');
});

test('preserves a newer Stage frame when another tab saves or removes an old draft', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const frame = await setStageFrame(page);
  const form = page.getByRole('form', { name: 'Stage frame', exact: true });
  const width = form.getByLabel('Frame width (px)');
  await width.fill('360');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: 'Stage settings', exact: true }).click();
    const siblingForm = sibling.getByRole('form', { name: 'Stage frame', exact: true });
    await siblingForm.getByLabel('Frame width (px)').fill('420');
    await siblingForm.getByRole('button', { name: 'Save frame', exact: true }).click();
    await expect(frame).toHaveCSS('width', '420px');
    const newer = await exportStudio(sibling);

    await expect(width).toHaveValue('360');
    const alert = form.getByRole('alert');
    await form.getByRole('button', { name: 'Save frame', exact: true }).click();
    await expect(alert).toContainText('The saved Stage frame changed.');
    await form.getByRole('button', { name: 'Remove frame', exact: true }).click();
    await expect(alert).toContainText('The saved Stage frame changed.');
    await expect(width).toHaveValue('360');
    expect((await exportStudio(page)).graph).toEqual(newer.graph);

    await form
      .getByRole('button', { name: 'Discard Stage frame draft', exact: true })
      .press('Enter');
    await expect(alert).toHaveCount(0);
    await expect(width).toHaveValue('420');
    await expect(width).toBeFocused();
    await width.fill('450');
    await siblingForm.getByLabel('Frame width (px)').fill('450');
    await siblingForm.getByRole('button', { name: 'Save frame', exact: true }).click();
    await expect(frame).toHaveCSS('width', '450px');
    const sameFrame = await exportStudio(sibling);

    await form.getByRole('button', { name: 'Save frame', exact: true }).click();
    await expect(form.getByRole('button', { name: 'Discard Stage frame draft' })).toHaveCount(0);
    await expect(alert).toHaveCount(0);
    expect(sameFrame.graph.diagram.version).toBe(newer.graph.diagram.version + 1);
    expect((await exportStudio(page)).graph).toEqual(sameFrame.graph);
  } finally {
    await sibling.close();
  }
});

test('centers untimed Cast artwork on Stage without clipping its original', async ({ page }) => {
  await openWorkspace(page);
  const fixture = JSON.parse(await readFile(projectFile, 'utf8')) as StudioEnvelope;
  const project = authored(fixture);
  project.sprites = [];
  project.spans = [];
  project.behaviorInstances = [];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-for-cast-image.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await setStageFrame(page);

  const size = { widthPx: 260, heightPx: 200 };
  const image = await page.evaluate(({ widthPx, heightPx }) => {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#ff0000';
    context.fillRect(0, 0, widthPx, heightPx);
    return canvas.toDataURL('image/png').split(',')[1];
  }, size);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Stage original.png', exact: true });
  const place = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles({
    name: 'Stage original.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  await member.click();
  await place.click();
  const saved = authored(await exportStudio(page));
  expect(saved.spans).toHaveLength(0);
  expect(saved.assets).toMatchObject([{ ...size, data: image }]);

  const png = await exportFrame(page, 'png');
  const pixels = await page.evaluate(async (data) => {
    const source = new Image();
    source.src = `data:image/png;base64,${data}`;
    await source.decode();
    const canvas = document.createElement('canvas');
    canvas.width = source.naturalWidth;
    canvas.height = source.naturalHeight;
    const context = canvas.getContext('2d')!;
    context.drawImage(source, 0, 0);
    const { data: bytes } = context.getImageData(0, 0, canvas.width, canvas.height);
    let red = 0;
    for (let index = 0; index < bytes.length; index += 4) {
      if (
        bytes[index] === 255 &&
        !bytes[index + 1] &&
        !bytes[index + 2] &&
        bytes[index + 3] === 255
      )
        red++;
    }
    return { width: canvas.width, height: canvas.height, red };
  }, png.toString('base64'));
  expect(pixels).toEqual({ width: 300, height: 240, red: size.widthPx * size.heightPx });
  expect(saved.sprites).toMatchObject([{ transform: { xPx: 20, yPx: 20, ...size } }]);

  await page.getByRole('button', { name: 'Stage settings', exact: true }).click();
  await page.getByRole('button', { name: 'Remove frame', exact: true }).click();
  await expect(page.locator('[data-stage-frame]')).toHaveCount(0);
  const viewport = page.locator('.studio-stage-viewport');
  const center = await viewport.evaluate((element) => {
    const surface = element.querySelector('.react-flow__viewport')!;
    const { width, height } = element.getBoundingClientRect();
    const matrix = new DOMMatrixReadOnly(getComputedStyle(surface).transform);
    return {
      x: Math.round((width / 2 - matrix.e) / matrix.a),
      y: Math.round((height / 2 - matrix.f) / matrix.a),
    };
  });
  await place.click();
  const unframed = authored(await exportStudio(page));
  expect(unframed.assets).toEqual(saved.assets);
  expect(unframed.cast).toEqual(saved.cast);
  expect(unframed.spans).toHaveLength(0);
  expect(unframed.sprites).toHaveLength(2);
  expect(unframed.sprites[0]).toEqual(saved.sprites[0]);
  expect(unframed.sprites[1]).toMatchObject({
    castId: saved.sprites[0].castId,
    transform: { xPx: center.x - size.widthPx / 2, yPx: center.y - size.heightPx / 2, ...size },
  });
});

test('authors and restores the frame and leaves sprites outside it editable in Build', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  const heading = page.getByRole('heading', { name: title, level: 1 });
  await expect(heading).toBeVisible();
  await expect(page.locator('[data-stage-frame]')).toHaveCount(0);
  const frame = await setStageFrame(page);
  await expect(frame).toHaveCSS('width', '300px');
  await expect(frame).toHaveCSS('height', '240px');

  const detail = page.getByRole('button', { name: 'Select sprite Intake detail', exact: true });
  await expect(detail).toBeVisible();
  expect((await detail.boundingBox())!.x).toBeGreaterThan(
    (await frame.boundingBox())!.x + (await frame.boundingBox())!.width,
  );
  await detail.press('Shift+ArrowRight');
  await expect(detail.locator('..')).toHaveCSS('left', '350px');
  await page.getByRole('button', { name: 'Move Stage panel', exact: true }).press('Alt+ArrowUp');
  await expect(frame).toHaveCSS('width', '300px');
  await expect(page.getByRole('status').filter({ hasText: /^Layout saved$/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(heading).toBeVisible();
  await expect(page.locator('.studio-dock-stage')).toHaveAttribute('data-surface-placement', 'top');
  await expect(frame).toHaveCSS('background-color', 'rgb(18, 52, 86)');
  await expect(detail.locator('..')).toHaveCSS('left', '350px');
  await page.getByRole('button', { name: 'Stage settings', exact: true }).click();
  await expect(page.getByLabel('Frame width (px)')).toHaveValue('300');
  await page.getByRole('button', { name: 'Remove frame', exact: true }).click();
  await expect(frame).toHaveCount(0);
  await expect(detail).toBeVisible();
});

test('clips animated sprites in preview, Stage playback, SVG and PNG', async ({ page }) => {
  await openWorkspace(page);
  const fixture = JSON.parse(await readFile(projectFile, 'utf8')) as StudioEnvelope;
  const studio = authored(fixture);
  const sprite = studio.sprites[0];
  studio.tracks = [
    {
      id: 'dad10000-0000-4000-8000-000000000101',
      spanId: studio.spans[0].id,
      property: 'position',
      keyframes: [
        { id: 'dad10000-0000-4000-8000-000000000102', frame: 0, value: { xPx: 100, yPx: 120 } },
        { id: 'dad10000-0000-4000-8000-000000000103', frame: 24, value: { xPx: 340, yPx: 120 } },
      ],
    },
  ];
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'crossing-frame.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture)),
  });
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  const frame = await setStageFrame(page);
  const viewport = page.locator('.studio-stage-viewport');
  const spriteElement = viewport.locator(`[data-sprite-id="${sprite.id}"]`);
  const preview = page.getByRole('form', { name: 'Preview Score position', exact: true });
  const seek = async (position: number) => {
    await preview.getByLabel('Preview frame').fill(String(position));
    await preview.getByRole('button', { name: 'Preview', exact: true }).click();
  };

  await seek(12);
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await expect(spriteElement).toHaveCSS('left', '220px');
  await expect(frame.locator('..')).toHaveCSS('clip-path', 'inset(0px)');
  await expect(
    viewport.getByRole('button', { name: 'Select sprite Intake front', exact: true }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Draw rectangle', exact: true })).toHaveCount(0);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('viewBox="0 0 300 240"');
  expect(svg).toContain('#123456');

  const transparentSample = async () => {
    const png = await exportFrame(page, 'png', true);
    return page.evaluate(async (data) => {
      const source = new Image();
      source.src = `data:image/png;base64,${data}`;
      await source.decode();
      const canvas = document.createElement('canvas');
      canvas.width = source.naturalWidth;
      canvas.height = source.naturalHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(source, 0, 0);
      return {
        width: canvas.width,
        height: canvas.height,
        corner: context.getImageData(0, 0, 1, 1).data[3],
        edge: context.getImageData(293, 155, 1, 1).data[3],
      };
    }, png.toString('base64'));
  };
  const crossing = await transparentSample();
  expect(crossing).toMatchObject({ width: 300, height: 240, corner: 0 });
  expect(crossing.edge).toBeGreaterThan(0);
  await seek(24);
  await expect(spriteElement).toHaveCSS('left', '340px');
  expect(await transparentSample()).toEqual({ width: 300, height: 240, corner: 0, edge: 0 });

  await page.getByRole('button', { name: 'Stage fullscreen', exact: true }).click();
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  const player = page.getByRole('group', { name: 'Stage playback', exact: true });
  await player.getByRole('button', { name: 'Play Stage', exact: true }).click();
  const pause = player.getByRole('button', { name: 'Pause Stage', exact: true });
  await expect(pause).toBeEnabled();
  await pause.click();
  await player.getByRole('button', { name: 'Reset Stage', exact: true }).click();
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  const previewStage = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await previewStage.click();
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'presentation');
  await previewStage.click();
  await expect(viewport).toHaveAttribute('data-stage-frame-mode', 'build');
});

test('keeps the captured Chart title in Stage and SVG until the run stops', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
  await setStageFrame(page);

  const stage = page.locator('.studio-stage-viewport');
  const front = stage.locator('[data-sprite-id="dad10000-0000-4000-8000-000000000002"]');
  await expect(front.getByText('Intake', { exact: true })).toBeVisible();

  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByText('Markers and cues', { exact: true }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue', exact: true });
  await cue.getByLabel('Cue frame').fill('0');
  await cue.getByLabel('Signal name').fill('stage-title-check');
  await cue.getByRole('button', { name: 'Add cue', exact: true }).click();
  await score.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(score.getByText('Waiting for stage-title-check', { exact: true })).toBeVisible();
  await score.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(score.getByRole('status')).toHaveText('Paused');

  const charts = page.locator('.studio-dock-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  const node = charts.locator('.react-flow__node[data-id="dad00001-0000-4000-8000-000000000001"]');
  await node.click();
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await inspector.getByRole('button', { name: 'Diagram', exact: true }).click();
  await inspector.getByRole('textbox', { name: 'Node title', exact: true }).fill('New arrival');
  await expect(node.getByText('New arrival', { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  await expect(score.getByRole('status')).toHaveText('Paused');
  await expect(front.getByText('Intake', { exact: true })).toBeVisible();
  const captured = (await exportFrame(page, 'svg')).toString('utf8');
  expect(captured).toContain('>Intake</tspan>');
  expect(captured).not.toContain('>New arrival</tspan>');

  await score.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(score.getByRole('status')).toHaveText('Ready');
  await expect(front.getByText('New arrival', { exact: true })).toBeVisible();
  const afterStop = (await exportFrame(page, 'svg')).toString('utf8');
  expect(afterStop).toContain('>New arrival</tspan>');
  expect(afterStop).not.toContain('>Intake</tspan>');
});
