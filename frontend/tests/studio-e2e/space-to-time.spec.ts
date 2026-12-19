import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { offlinePlayback } from './offline-playback';
import { button } from './player-preview-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

test.use({ actionTimeout: 10000 });

async function open(page: Page) {
  const title = 'Paper flight';
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = crypto.randomUUID();
  project.stageFrame = { widthPx: 600, heightPx: 300, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: 'Flight', frameCount: 60 });
  for (const [i, name] of ['Launch', 'Apex', 'Land'].entries()) {
    const channelId = crypto.randomUUID(),
      spriteId = crypto.randomUUID(),
      castId = crypto.randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: {
        kind: 'shape',
        shape: i === 1 ? 'ellipse' : 'rectangle',
        style: { fill: ['#224488', '#dd6600', '#009966'][i] },
      },
    });
    project.sprites.push({
      id: spriteId,
      name,
      castId,
      opacity: 1,
      pivot: { x: 0.5, y: 0 },
      transform: {
        xPx: [50, 250, 450][i],
        yPx: i === 1 ? 40 : 200,
        widthPx: 100,
        heightPx: i === 1 ? 80 : 40,
        rotationRad: 0,
      },
    });
    project.channels.push({ id: channelId, sceneId, name });
    project.spans.push({
      id: crypto.randomUUID(),
      channelId,
      spriteId,
      firstFrame: 0,
      endFrame: 4 + i,
    });
  }
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'flight.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', { name: title, level: 1, exact: true });
  await expect(heading).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Space to Time', exact: true });
  const cards = project.sprites.map(({ name }) => button(stage, 'Select sprite ' + name));
  const spans = project.spans.map(({ id }) =>
    score.locator('[data-span-id="' + id + '"]').getByRole('button'),
  );
  const action = page.getByRole('menuitem', { name: 'Space to Time…', exact: true });
  return { password, heading, stage, score, controls, dialog, cards, spans, action };
}

test('Stage poses become one Score animation through Undo, reload, export, replay and offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110_000);
  const { password, heading, stage, controls, dialog, cards, action } = await open(page);
  const original = authored(await exportStudio(page));
  await cards[2].click();
  await cards[0].click({ modifiers: ['Shift'] });
  await cards[1].click({ modifiers: ['Shift'] });
  await cards[0].click({ button: 'right' });
  await action.click();
  await dialog.getByLabel('Separation (frames)').fill('9');
  await dialog.getByLabel('Exposure').selectOption('fixed');
  await dialog.getByLabel('Frames per step').fill('16');
  await expect(dialog.getByText(/^66 Score frames/)).toBeVisible();
  await button(dialog, 'Preview step 2').click();
  await expect(dialog.locator('[data-preview-cast]')).toHaveAttribute(
    'data-preview-cast',
    original.cast[1].id,
  );
  await button(dialog, 'Space to Time').click();
  await expect(dialog).toBeHidden();
  // A non-centered pivot on a later, taller pose must not use frame 0's box.
  const apex = button(stage, 'Position keyframe at frame 25');
  await expect(apex).toHaveCSS('top', '40px');
  await expect(apex).toHaveCSS('left', '300px');
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(original.cast);
  expect(saved.sprites).toEqual([original.sprites[0]]);
  expect(saved.spans).toEqual([
    {
      ...original.spans[0],
      endFrame: 66,
      castFrames: original.cast.map(({ id: castId }, i) => ({
        castId,
        frame: i * 25,
        ...(i === 1 ? { heightScale: 2 } : {}),
      })),
    },
  ]);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(original);
  await button(page, 'Redo').click();
  expect(authored(await exportStudio(page))).toEqual(saved);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(heading).toBeVisible();
  const art = stage.locator('[data-sprite-id]');
  async function check(frame: number, x: number, y: number, h: number) {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await expect(art).toHaveCSS('left', x + 'px');
    await expect(art).toHaveCSS('top', y + 'px');
    await expect(art).toHaveCSS('height', h + 'px');
  }
  await check(15, 50, 200, 40);
  await check(20, 150, 130, 40);
  await check(65, 450, 200, 40);
  await check(25, 250, 40, 80);
  await expect(art.locator('.studio-stage-ellipse')).toBeVisible();
  await expect(page.getByText('Frame · Apex', { exact: true })).toBeVisible();
  await expect(button(page, 'Edit current frame in Paint')).toHaveCount(0);
  const svg = (await exportFrame(page, 'svg')).toString('utf8');
  expect(svg).toContain('#dd6600');
  expect(svg).not.toContain('#224488');
  const pixel = await page.evaluate(
    async (data) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 600;
      canvas.height = 300;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(300, 45, 1, 1).data];
    },
    (await exportFrame(page, 'png')).toString('base64'),
  );
  expect(pixel).toEqual([221, 102, 0, 255]);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect(art.locator('.studio-stage-ellipse')).toBeVisible();
  await button(controls, 'Pause').click();
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, async (view) => {
    const sprite = view.locator('[data-sprite-id]');
    await expect(sprite.locator('.studio-stage-ellipse')).toBeVisible();
    await expect(sprite).toHaveCSS('height', '80px');
    await expect(sprite).toHaveCSS('left', '450px');
  });
});

test('Score rejects a skipped channel and retries an aborted encrypted Space to Time as one edit', async ({
  page,
}) => {
  const { stage, score, spans, dialog, action } = await open(page);
  const initial = authored(await exportStudio(page));
  await spans[0].press('Enter');
  await spans[2].press('Shift+Enter');
  await button(score, 'Edit Score').press('Enter');
  await action.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('adjacent channels');
  await expect(button(dialog, 'Space to Time')).toBeDisabled();
  await button(dialog, 'Cancel').click();
  await spans[1].press('Shift+Enter');
  await spans[1].press('Shift+F10');
  await action.press('Enter');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await button(dialog, 'Space to Time').click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(dialog.getByRole('alert')).toContainText('aborted');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(3);
  await button(dialog, 'Space to Time').click();
  await expect(dialog).toBeHidden();
  const result = authored(await exportStudio(page));
  expect(result.spans).toHaveLength(1);
  expect(result.spans[0].endFrame).toBe(15);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('three shapes drawn on a blank Stage can be joined without editing their default span lengths', async ({
  page,
}) => {
  await openWorkspace(page);
  await page
    .getByRole('button', { name: /^(New diagram\b|Create a diagram$)/ })
    .first()
    .click();
  const create = page.getByRole('dialog', { name: 'New diagram', exact: true });
  await create.getByLabel('Template collection').selectOption('studio');
  await create.getByRole('button', { name: /^Blank Studio\b/ }).click();
  await create.getByLabel('New diagram name').fill('Three poses');
  await button(create, 'Create diagram').click();
  const stage = page.locator('.studio-dock-stage');
  const sprites = stage.locator('[data-sprite-id]');
  for (const [i, tool] of ['rectangle', 'circle', 'rectangle'].entries()) {
    await button(stage, 'Draw ' + tool).click();
    const draw = stage.getByRole('group', { name: 'Draw ' + tool + ' on Stage', exact: true });
    const area = (await draw.boundingBox())!;
    const x = area.x + area.width * (0.18 + i * 0.27);
    const y = area.y + area.height * (i === 1 ? 0.26 : 0.57);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + area.width * 0.11, y + area.height * 0.1, { steps: 6 });
    await page.mouse.up();
    await expect(sprites).toHaveCount(i + 1);
    await draw.press('Escape');
  }
  const original = authored(await exportStudio(page));
  expect(original.spans.map((s) => s.firstFrame)).toEqual([0, 0, 0]);
  const artwork = stage.getByRole('button', { name: /^Select sprite / });
  await artwork.nth(2).click();
  await artwork.nth(0).click({ modifiers: ['Shift'] });
  await artwork.nth(1).click({ modifiers: ['Shift'] });
  await artwork.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Space to Time…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Space to Time', exact: true });
  await dialog.getByLabel('Exposure').selectOption('fixed');
  await dialog.getByLabel('Separation (frames)').fill('9');
  await expect(dialog.getByText(/^21 Score frames/)).toBeVisible();
  await button(dialog, 'Space to Time').click();
  await expect(dialog).toBeHidden();
  await expect(sprites).toHaveCount(1);
  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(original.cast);
  expect(saved.spans[0].castFrames?.map((k) => k.frame)).toEqual([0, 10, 20]);
  expect(
    saved.tracks?.find((t) => t.property === 'position')?.keyframes.map((k) => k.frame),
  ).toEqual([0, 10, 20]);
});
