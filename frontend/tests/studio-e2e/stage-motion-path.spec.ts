import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  type StudioEnvelope,
  type StudioProjectV1,
} from '../../src/studio/document';
import { enableStudioSpritePhysics } from '../../src/studio/physics-authoring';
import { authored, exportStudio, openWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Edit Stage motion path';
const motionName = 'Moving card';
const physicsName = 'Physics card';
const frameCount = 40;
const middleFrame = 8;

function fixture(locked: boolean) {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  project.scenes = [{ id: sceneId, name: 'Motion', frameCount }];
  project.stageFrame = { widthPx: 420, heightPx: 300, background: '#ffffff' };
  const sprite = (name: string, xPx: number, yPx: number, fill: string) => {
    const castId = randomUUID();
    const spriteId = randomUUID();
    const channelId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx, widthPx: 55, heightPx: 36, rotationRad: 0 },
    });
    project.channels.push({ id: channelId, sceneId, name });
    return { spriteId, channelId };
  };
  const moving = sprite(motionName, 64, 64, '#27678e');
  const physics = sprite(physicsName, 295, 64, '#85523c');
  if (locked) project.sprites[0].locked = true;
  const early = { id: randomUUID(), ...moving, firstFrame: 0, endFrame: 20 };
  const late = { id: randomUUID(), ...moving, firstFrame: 24, endFrame: 36 };
  project.spans = [
    early,
    late,
    { id: randomUUID(), ...physics, firstFrame: 0, endFrame: frameCount },
  ];
  const middleKey = randomUUID();
  const lateKey = randomUUID();
  project.tracks = [
    {
      id: randomUUID(),
      spanId: early.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 64, yPx: 64 }, easing: 'ease-in' },
        { id: middleKey, frame: middleFrame, value: { xPx: 160, yPx: 112 }, easing: 'ease-out' },
        { id: randomUUID(), frame: 16, value: { xPx: 224, yPx: 160 } },
      ],
    },
    {
      id: randomUUID(),
      spanId: late.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 95, yPx: 210 } },
        { id: lateKey, frame: 8, value: { xPx: 196, yPx: 220 } },
      ],
    },
    {
      id: randomUUID(),
      spanId: late.id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 0, value: 1 },
        { id: randomUUID(), frame: 8, value: 0 },
      ],
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph: enableStudioSpritePhysics(graph, physics.spriteId),
  };
  return { envelope, middleKey, lateKey, movingId: moving.spriteId };
}

async function openMotionProject(page: Page, locked = false) {
  const data = fixture(locked);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-motion-path.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data.envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('Home');
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await stage
    .getByRole('button', { name: `Select sprite ${motionName}`, exact: true })
    .press('Enter');
  const path = stage.getByRole('group', { name: `Motion path for ${motionName}`, exact: true });
  return {
    ...data,
    stage,
    score,
    ruler,
    path,
    artwork: stage.locator(`[data-sprite-id="${data.movingId}"]`),
    point: (frame: number) =>
      path.getByRole('button', { name: `Position keyframe at frame ${frame}`, exact: true }),
  };
}

async function windowAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}

function cameraScale(stage: Locator) {
  return stage
    .locator('.studio-stage-viewport .react-flow__viewport')
    .evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).a);
}

async function dragPoint(
  page: Page,
  point: Locator,
  dx: number,
  dy: number,
  whileDragging?: () => Promise<void>,
) {
  const box = (await point.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  try {
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await whileDragging?.();
  } finally {
    await page.mouse.up();
  }
}

function updatedMiddle(project: StudioProjectV1, id: string, xPx: number, yPx: number) {
  const changed = structuredClone(project);
  const key = changed.tracks?.flatMap(({ keyframes }) => keyframes).find((key) => key.id === id);
  if (!key) throw new Error('Missing fixture position keyframe.');
  key.value = { xPx, yPx };
  return changed;
}

function scoreKey(score: Locator, id: string) {
  return score.locator(`[data-keyframe-id="${id}"]`);
}

test('follows the exact active position span through one continuous Score scrub', async ({
  page,
}) => {
  const { artwork, lateKey, path, point, ruler, score } = await openMotionProject(page);
  await expect(point(16)).toBeVisible();
  await expect(path.getByRole('button')).toHaveCount(3);
  await expect(path.locator('.studio-motion-path-line')).toHaveAttribute(
    'points',
    '91.5,82 187.5,130 251.5,178',
  );
  await expect(path.locator('[data-motion-path-sample][cx="115.5"][cy="94"]')).toHaveCount(1);
  await expect(path.locator('[data-motion-path-sample][cx="235.5"][cy="166"]')).toHaveCount(1);

  const scoreRuler = (await ruler.boundingBox())!;
  const atFrame = (frame: number) => scoreRuler.x + (scoreRuler.width * (frame + 0.5)) / frameCount;
  const y = scoreRuler.y + scoreRuler.height / 2;
  const scrubTo = async (frame: number) => {
    await page.mouse.move(atFrame(frame), y, { steps: 5 });
    await expect(ruler).toHaveAttribute('aria-valuenow', String(frame));
  };
  await page.mouse.move(atFrame(0), y);
  await page.mouse.down();
  try {
    await scrubTo(4);
    await expect(artwork).toHaveCSS('left', '88px');
    await expect(artwork).toHaveCSS('top', '76px');
    await scrubTo(8);
    await expect(artwork).toHaveCSS('left', '160px');
    await expect(point(8)).toBeVisible();
    await scrubTo(12);
    await expect(artwork).toHaveCSS('left', '208px');
    await scrubTo(19);
    await expect(artwork).toHaveCSS('left', '224px');
    await scrubTo(20);
    await expect(path).toHaveCount(0);
    await expect(artwork).toBeHidden();
    await scrubTo(24);
    await expect(artwork).toHaveCSS('left', '95px');
    await expect(artwork).toHaveCSS('opacity', '1');
    await expect(path.getByRole('button')).toHaveCount(2);
    await expect(point(8)).toBeHidden();
    await expect(point(32)).toBeVisible();
  } finally {
    await page.mouse.up();
  }

  await point(32).press('Enter');
  await expect(ruler).toHaveAttribute('aria-valuenow', '32');
  await expect(scoreKey(score, lateKey)).toHaveAttribute('aria-pressed', 'true');
  await expect(point(32)).toBeFocused();
  await expect(point(32)).toHaveAttribute('aria-pressed', 'true');
  await expect(artwork).toHaveCSS('opacity', '0');

  for (const channelControl of [`Hide channel ${motionName}`, `Solo channel ${physicsName}`]) {
    const control = score.getByRole('button', { name: channelControl, exact: true });
    await control.click();
    await expect(path).toHaveCount(0);
    await control.click();
    await expect(point(32)).toBeVisible();
  }

  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(path).toHaveCount(0);
  await expect(artwork).toHaveCSS('left', '196px');
  await preview.click();
  await expect(point(32)).toBeVisible();
});

test('moves a position key in world coordinates with one Undo and can abandon its drag', async ({
  page,
}) => {
  const { artwork, middleKey, point, ruler, score, stage } = await openMotionProject(page);
  await expect(point(middleFrame)).toBeVisible();
  const original = authored(await exportStudio(page));
  await windowAction(page, 'Close Charts');
  const key = point(middleFrame);
  await key.press('Enter');
  await expect(scoreKey(score, middleKey)).toHaveAttribute('aria-pressed', 'true');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(middleFrame));

  await windowAction(page, 'Close Score');
  const fitScale = await cameraScale(stage);
  await stage.getByRole('button', { name: /^Zoom in$/i }).click();
  await expect.poll(() => cameraScale(stage)).toBeGreaterThan(fitScale);
  const scale = await cameraScale(stage);
  await page.keyboard.down('Shift');
  try {
    await dragPoint(page, key, 30 * scale, 14 * scale, async () => {
      await expect(score).toBeHidden();
    });
  } finally {
    await page.keyboard.up('Shift');
  }
  await expect(score).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', String(middleFrame));
  await expect(scoreKey(score, middleKey)).toHaveAttribute('aria-pressed', 'true');
  await expect(artwork).toHaveCSS('left', '190px');
  await expect(artwork).toHaveCSS('top', '112px');
  expect(authored(await exportStudio(page))).toEqual(updatedMiddle(original, middleKey, 190, 112));

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  await expect(artwork).toHaveCSS('left', '160px');
  expect(authored(await exportStudio(page))).toEqual(original);

  await key.press('Shift+ArrowUp');
  await expect(key).toBeFocused();
  await expect(artwork).toHaveCSS('top', '102px');
  const nudged = updatedMiddle(original, middleKey, 160, 102);
  expect(authored(await exportStudio(page))).toEqual(nudged);
  await dragPoint(page, key, 42, 18, () => page.keyboard.press('Escape'));
  expect(authored(await exportStudio(page))).toEqual(nudged);
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

test('retries a Stage position keyframe move after a failed encrypted save', async ({ page }) => {
  const { artwork, middleKey, point, ruler, score } = await openMotionProject(page);
  const initial = authored(await exportStudio(page));
  const key = point(middleFrame);
  await key.press('Enter');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(middleFrame));
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await key.press('Shift+ArrowRight');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  const retry = page.getByRole('button', { name: 'Retry keyframe edit', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(artwork).toHaveCSS('left', '160px');
  expect(authored(await exportStudio(page))).toEqual(initial);

  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(artwork).toHaveCSS('left', '170px');
  await expect(scoreKey(score, middleKey)).toHaveAttribute('aria-pressed', 'true');
  expect(authored(await exportStudio(page))).toEqual(updatedMiddle(initial, middleKey, 170, 112));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('keeps a locked path read-only and leaves physics-driven sprites outside point editing', async ({
  page,
}) => {
  const { middleKey, path, point, ruler, score, stage } = await openMotionProject(page, true);
  const key = point(middleFrame);
  await expect(key).toBeVisible();
  await key.press('Enter');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(middleFrame));
  await expect(scoreKey(score, middleKey)).toHaveAttribute('aria-pressed', 'true');
  const original = authored(await exportStudio(page));
  await key.press('ArrowRight');
  await dragPoint(page, key, 48, 24);
  expect(authored(await exportStudio(page))).toEqual(original);

  await stage
    .getByRole('button', { name: `Select sprite ${physicsName}`, exact: true })
    .press('Enter');
  await expect(path).toHaveCount(0);
  await expect(
    stage.getByRole('group', { name: `Motion path for ${physicsName}`, exact: true }),
  ).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(original);
});
