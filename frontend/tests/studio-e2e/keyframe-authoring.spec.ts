import { randomUUID } from 'node:crypto';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
} from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Direct keyframe authoring';
const name = 'Motion card';
const sceneName = 'Opening';
const channelName = 'Artwork';
const firstFrame = 5;
const endFrame = 32;
const frameCount = 48;

function fixture(spriteColor?: string) {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const castId = randomUUID();
  const spriteId = randomUUID();
  const spanId = randomUUID();
  const middleKey = randomUUID();
  project.scenes = [{ id: sceneId, name: sceneName, frameCount }];
  project.channels = [{ id: channelId, sceneId, name: channelName }];
  project.cast = [
    {
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill: '#266494' } },
    },
  ];
  project.sprites = [
    {
      id: spriteId,
      castId,
      name,
      color: spriteColor,
      transform: { xPx: 72, yPx: 64, widthPx: 104, heightPx: 76, rotationRad: 0 },
      opacity: 1,
    },
  ];
  project.spans = [{ id: spanId, spriteId, channelId, firstFrame, endFrame }];
  project.stageFrame = { widthPx: 360, heightPx: 240, background: '#ffffff' };
  project.tracks = [
    {
      id: randomUUID(),
      spanId,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 72, yPx: 64 } },
        { id: middleKey, frame: 5, value: { xPx: 96, yPx: 72 } },
        { id: randomUUID(), frame: 15, value: { xPx: 144, yPx: 88 } },
      ],
    },
  ];
  project.cues = [
    { id: randomUUID(), sceneId, frame: firstFrame, action: { kind: 'wait', signal: 'stay' } },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, middleKey, spriteId, spanId };
}

async function openKeyframeProject(page: Page, spriteColor?: string) {
  const data = fixture(spriteColor);
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'direct-keyframe-authoring.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data.envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return { ...data, password };
}

function scorePanel(page: Page) {
  return page.getByRole('region', { name: 'Score panel', exact: true });
}

function positionKey(page: Page, frame: number) {
  return scorePanel(page).getByRole('button', {
    name: `Edit Position keyframe at frame ${frame}`,
    exact: true,
  });
}

async function selectSpan(page: Page, spanId: string) {
  const span = scorePanel(page).locator(`[data-span-id="${spanId}"]`);
  await span
    .getByRole('button', { name: new RegExp(`^${name}, ${channelName}, frames `) })
    .press('Enter');
  await expect(span).toHaveAttribute('data-primary-span', 'true');
}

async function seek(page: Page, frame: number) {
  const ruler = scorePanel(page).getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('Home');
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  let cursor = 0;
  while (cursor < frame) {
    const step = frame - cursor >= 10 ? 10 : 1;
    cursor += step;
    await ruler.press(step === 10 ? 'PageUp' : 'ArrowRight');
    await expect(ruler).toHaveAttribute('aria-valuenow', String(cursor));
  }
}

async function drag(
  page: Page,
  target: Locator,
  delta: { x: number; y: number },
  during?: () => Promise<void>,
) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(origin.x, origin.y);
  await page.mouse.down();
  try {
    await page.mouse.move(origin.x + delta.x, origin.y + delta.y, { steps: 6 });
    await during?.();
  } finally {
    await page.mouse.up();
  }
}

test('discards keyframe editing and Stage recording after restoring the same project', async ({
  context,
  page,
}) => {
  const { middleKey, spanId, password } = await openKeyframeProject(page);
  const original = authored(await exportStudio(page));
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const diagramTitle = page.locator('.document-title h1');
  const editor = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  const x = editor.getByLabel('X position (px)', { exact: true });
  const stage = page.locator('.studio-dock-stage');
  const sibling = await context.newPage();

  const rename = async (label: string) => {
    await diagramTitle.getByRole('button').click();
    const name = page.getByRole('textbox', { name: 'Project name', exact: true });
    await name.fill(label);
    await name.press('Enter');
    await expect(diagramTitle).toHaveText(label);
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  };
  const restore = async (workingName: string) => {
    await expect(sibling.locator('.document-title h1')).toHaveText(workingName);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(diagramTitle).toHaveText(title);
  };
  const chooseKeyframe = async () => {
    await selectSpan(page, spanId);
    await seek(page, 10);
    await expect(positionKey(page, 10)).toHaveAttribute('data-keyframe-id', middleKey);
  };

  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await rename('Unsaved Score keyframe edit');
    await chooseKeyframe();
    await positionKey(page, 10).press('Enter');
    await x.fill('987');
    await restore('Unsaved Score keyframe edit');
    await expect(editor).toBeHidden();
    expect(authored(await exportStudio(page))).toEqual(original);

    await rename('Armed Stage position recording');
    await chooseKeyframe();
    await stage.getByRole('button', { name: 'Edit Stage keyframes', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Edit Stage keyframes', exact: true })
      .getByRole('button', { name: 'Record position on Stage', exact: true })
      .click();
    const done = stage.getByRole('button', { name: 'Finish recording position', exact: true });
    await expect(done).toBeVisible();
    await restore('Armed Stage position recording');
    await expect(done).toBeHidden();
    expect(authored(await exportStudio(page))).toEqual(original);

    await chooseKeyframe();
    await positionKey(page, 10).press('Enter');
    await expect(x).toHaveValue('96');
    await x.fill('110');
    await editor.getByRole('button', { name: 'Save keyframe', exact: true }).press('Enter');
    await expect(editor).toBeHidden();
    const saved = authored(await exportStudio(page));
    expect(saved.tracks?.[0].keyframes.find(({ id }) => id === middleKey)?.value).toEqual({
      xPx: 110,
      yPx: 72,
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(original);
  } finally {
    await sibling.close();
  }
});

test('preserves a newer saved keyframe when another tab submits an old keyframe draft', async ({
  context,
  page,
}) => {
  const { spanId, spriteId, password } = await openKeyframeProject(page);
  await selectSpan(page, spanId);
  await seek(page, 10);
  await positionKey(page, 10).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  const x = dialog.getByLabel('X position (px)', { exact: true });
  await x.fill('112');
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await selectSpan(sibling, spanId);
    await positionKey(sibling, 10).press('Enter');
    const newer = sibling.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
    await newer.getByLabel('X position (px)', { exact: true }).fill('128');
    await newer.getByRole('button', { name: 'Save keyframe', exact: true }).click();
    await expect(newer).toBeHidden();
    const saved = authored(await exportStudio(sibling));

    await page.bringToFront();
    await expect(page.locator(`.studio-dock-stage [data-sprite-id="${spriteId}"]`)).toHaveCSS(
      'left',
      '128px',
    );
    await expect(x).toHaveValue('112');
    await dialog.getByRole('button', { name: 'Save keyframe', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('This keyframe changed');
    await expect(x).toHaveValue('112');
    await x.press('Escape');
    expect(authored(await exportStudio(page))).toEqual(saved);
  } finally {
    await sibling.close();
  }
});

test('retries the same Score keyframe retime after an encrypted save fails', async ({ page }) => {
  const { spanId, middleKey } = await openKeyframeProject(page);
  await selectSpan(page, spanId);
  const initial = authored(await exportStudio(page));
  const point = positionKey(page, 10);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await point.press('ArrowRight');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  const retry = page.getByRole('button', { name: 'Retry keyframe edit', exact: true });
  await expect(retry).toBeVisible();
  await expect(point).toHaveAttribute('data-keyframe-id', middleKey);
  expect(authored(await exportStudio(page))).toEqual(initial);
  const cancel = page.getByRole('button', { name: 'Cancel keyframe edit', exact: true });
  await expect(cancel).toHaveAttribute('title', 'Cancel keyframe edit');
  await expect(cancel).toHaveText('');
  await expect(cancel.locator('svg[aria-hidden="true"]')).toBeVisible();
  await retry.press('Enter');
  await expect(positionKey(page, 11)).toHaveAttribute('data-keyframe-id', middleKey);
  await expect(positionKey(page, 11)).toBeFocused();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('authors and retimes Score diamonds while the captured run stays paused', async ({ page }) => {
  const { middleKey, spriteId, spanId, password } = await openKeyframeProject(page);
  const score = scorePanel(page);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const sprite = page.locator(`.studio-dock-stage [data-sprite-id="${spriteId}"]`);
  const editor = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  const opacityProperty = score.getByRole('combobox', {
    name: 'Score keyframe property',
    exact: true,
  });
  const clock = controls.getByText(/^Simulation /);
  const offset = editor.getByLabel('Frame offset', { exact: true });

  await selectSpan(page, spanId);
  await expect(
    score.getByRole('button', { name: 'Add keyframe at frame 0', exact: true }),
  ).toBeDisabled();
  await expect(
    score.getByRole('group', { name: `Position keyframes for ${name}`, exact: true }),
  ).toBeVisible();
  await expect(positionKey(page, 10)).toHaveAttribute('data-keyframe-id', middleKey);
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Live frame 5', { exact: true })).toBeVisible();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByRole('status').filter({ hasText: /^Paused/ })).toBeVisible();
  const pausedTime = await clock.textContent();
  await expect(sprite).toHaveCSS('left', '72px');

  await seek(page, 12);
  await opacityProperty.selectOption('opacity');
  await score.getByRole('button', { name: 'Add keyframe at frame 12', exact: true }).press('Enter');
  await expect(editor).toBeVisible();
  await expect(offset).toHaveValue('7');
  await editor.getByLabel('Opacity', { exact: true }).fill('0.65');
  const add = editor.getByRole('button', { name: 'Add keyframe', exact: true });
  await expect(add).toHaveAttribute('title', 'Add keyframe');
  await expect(add).toHaveText('');
  await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
  await add.press('Enter');
  await expect(editor).toBeHidden();
  await expect(
    score.getByRole('button', { name: 'Edit Opacity keyframe at frame 12' }),
  ).toBeVisible();
  await expect(sprite).toHaveCSS('opacity', '1');

  await positionKey(page, 10).press('Enter');
  await expect(editor).toBeVisible();
  await expect(offset).toHaveValue('5');
  const x = editor.getByLabel('X position (px)', { exact: true });
  await expect(x).toHaveValue('96');
  await x.fill('112');
  await editor.getByLabel('Easing to next keyframe').selectOption('ease-in');
  await editor.getByRole('button', { name: 'Save keyframe', exact: true }).click();
  await expect(editor).toBeHidden();

  await positionKey(page, 10).press('Shift+ArrowRight');
  await expect(positionKey(page, 10)).toHaveAttribute('data-keyframe-id', middleKey);
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: /keyframe/i })
      .first(),
  ).toBeVisible();
  await positionKey(page, 10).press('ArrowRight');
  await expect(positionKey(page, 11)).toHaveAttribute('data-keyframe-id', middleKey);
  const beforeDrag = authored(await exportStudio(page));
  const timeline = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const ruler = (await timeline.boundingBox())!;
  await drag(page, positionKey(page, 11), { x: (2 * ruler.width) / frameCount, y: 0 }, async () => {
    await expect(score.locator('[data-keyframe-preview-frame="13"]')).toBeVisible();
    await expect(positionKey(page, 11)).toHaveAttribute('data-keyframe-id', middleKey);
  });
  await expect(positionKey(page, 13)).toHaveAttribute('data-keyframe-id', middleKey);
  await expect(editor).toBeHidden();
  const dragged = authored(await exportStudio(page));
  expect(dragged.tracks?.find(({ property }) => property === 'opacity')?.keyframes).toMatchObject([
    { frame: 7, value: 0.65 },
  ]);
  expect(dragged.tracks?.find(({ property }) => property === 'position')?.keyframes).toContainEqual(
    {
      id: middleKey,
      frame: 8,
      value: { xPx: 112, yPx: 72 },
      easing: 'ease-in',
    },
  );
  expect(dragged.spans).toEqual(beforeDrag.spans);
  expect(dragged.sprites).toEqual(beforeDrag.sprites);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(positionKey(page, 11)).toHaveAttribute('data-keyframe-id', middleKey);
  expect(authored(await exportStudio(page))).toEqual(beforeDrag);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(positionKey(page, 13)).toHaveAttribute('data-keyframe-id', middleKey);
  await controls.getByRole('button', { name: 'Return to live Score', exact: true }).click();
  await expect(controls.getByText('Live frame 5', { exact: true })).toBeVisible();
  await expect(controls.getByRole('status').filter({ hasText: /^Paused/ })).toBeVisible();
  await expect(clock).toHaveText(pausedTime!);
  await expect(sprite).toHaveCSS('left', '72px');
  expect(authored(await exportStudio(page))).toEqual(dragged);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await selectSpan(page, spanId);
  await expect(positionKey(page, 13)).toHaveAttribute('data-keyframe-id', middleKey);
  expect(authored(await exportStudio(page))).toEqual(dragged);
});

test('starts Score color keys from the sprite fill and interpolates later keys', async ({
  page,
}) => {
  const { spriteId, spanId } = await openKeyframeProject(page, '#af2544');
  const score = scorePanel(page);
  const rectangle = page.locator(
    `.studio-dock-stage [data-sprite-id="${spriteId}"] .studio-stage-rectangle`,
  );
  const editor = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  const color = editor.getByLabel('Color', { exact: true });
  const addKey = editor.getByRole('button', { name: 'Add keyframe', exact: true });

  await seek(page, 10);
  await selectSpan(page, spanId);
  await score.getByRole('combobox', { name: 'Score keyframe property' }).selectOption('color');
  await expect(rectangle).toHaveCSS('background-color', 'rgb(175, 37, 68)');
  await score.getByRole('button', { name: 'Add keyframe at frame 10', exact: true }).click();
  await expect(color).toHaveValue('#af2544');
  await addKey.click();
  await expect(editor).toBeHidden();
  await expect(rectangle).toHaveCSS('background-color', 'rgb(175, 37, 68)');

  await seek(page, 20);
  await score.getByRole('button', { name: 'Add keyframe at frame 20', exact: true }).click();
  await color.fill('#4f4564');
  await addKey.click();
  await expect(editor).toBeHidden();
  await expect(rectangle).toHaveCSS('background-color', 'rgb(79, 69, 100)');

  await seek(page, 15);
  await expect(rectangle).toHaveCSS('background-color', 'rgb(127, 53, 84)');
  await score.getByRole('button', { name: 'Add keyframe at frame 15', exact: true }).click();
  await expect(color).toHaveValue('#7f3554');
  await addKey.click();
  const saved = authored(await exportStudio(page));
  expect(saved.sprites.find(({ id }) => id === spriteId)?.color).toBe('#af2544');
  const keys = saved.tracks?.find(({ property }) => property === 'color')?.keyframes;
  expect(keys?.slice().sort((left, right) => left.frame - right.frame)).toMatchObject([
    { frame: 5, value: '#af2544' },
    { frame: 10, value: '#7f3554' },
    { frame: 15, value: '#4f4564' },
  ]);
});

test('adds a Stage key and records a position without moving the authored sprite', async ({
  page,
}) => {
  const { spriteId, spanId } = await openKeyframeProject(page);
  const frame = 13;
  const stage = page.locator('.studio-dock-stage');
  const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
  const spriteControl = sprite.getByRole('button', {
    name: `Record position for ${name}`,
    exact: true,
  });
  const add = stage.getByRole('button', { name: 'Edit Stage keyframes', exact: true });
  const editor = page.getByRole('dialog', { name: 'Edit Stage keyframes', exact: true });
  const record = editor.getByRole('button', { name: 'Record position on Stage', exact: true });

  await selectSpan(page, spanId);
  await seek(page, frame);
  await expect(add).toBeEnabled();
  await add.click();
  await editor
    .getByRole('combobox', { name: 'Animated property', exact: true })
    .selectOption('scale');
  await expect(editor.getByLabel('Frame offset', { exact: true })).toHaveValue('8');
  await editor.getByLabel('Scale factor', { exact: true }).fill('1.4');
  await editor.getByRole('button', { name: 'Add keyframe', exact: true }).click();
  await expect(editor).toBeHidden();
  const beforeRecord = authored(await exportStudio(page));
  expect(
    beforeRecord.tracks?.find(({ property }) => property === 'scale')?.keyframes,
  ).toMatchObject([{ frame: 8, value: 1.4 }]);

  await add.click();
  await record.click();
  await expect(editor).toBeHidden();
  const done = stage.getByRole('button', { name: 'Finish recording position', exact: true });
  await expect(done).toHaveAttribute('title', 'Finish recording position');
  await expect(done.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(done).toHaveText('');
  await expect(done).toBeVisible();
  const origin = await sprite.evaluate((element) => ({
    x: parseFloat(getComputedStyle(element).left),
    y: parseFloat(getComputedStyle(element).top),
  }));
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await drag(page, spriteControl, { x: 24, y: 12 });
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  const retry = page.getByRole('button', { name: 'Retry keyframe edit', exact: true });
  await expect(retry).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(beforeRecord);
  await retry.press('Enter');
  await expect(positionKey(page, frame)).toBeVisible();
  await done.click();
  const recorded = authored(await exportStudio(page));
  const key = recorded.tracks
    ?.find(({ property }) => property === 'position')
    ?.keyframes.find(({ frame: offset }) => offset === 8);
  expect(key?.value).toEqual({ xPx: expect.any(Number), yPx: expect.any(Number) });
  const coordinates = key!.value as { xPx: number; yPx: number };
  expect(coordinates.xPx).toBeGreaterThan(origin.x);
  expect(coordinates.yPx).toBeGreaterThan(origin.y);
  expect(recorded.sprites).toEqual(beforeRecord.sprites);
  expect(recorded.spans).toEqual(beforeRecord.spans);
  await expect(positionKey(page, frame)).toHaveAttribute('data-keyframe-id', key!.id);

  const inspector = page.getByRole('region', { name: 'Keyframes', exact: true });
  const choices = inspector.getByRole('combobox', { name: 'Keyframe', exact: true });
  await choices.selectOption({ label: 'Offset 8' });
  const x = inspector.getByLabel('X position (px)', { exact: true });
  await expect(x).toHaveValue(String(coordinates.xPx));
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(positionKey(page, frame)).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(beforeRecord);

  await add.click();
  await record.click();
  await expect(done).toBeVisible();
  const ruler = scorePanel(page).getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(frame + 1));
  await expect(done).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(beforeRecord);
});

test('preserves a position key added in another tab during Stage recording', async ({
  page,
  context,
}) => {
  const { spriteId, spanId, password } = await openKeyframeProject(page);
  const frame = 15;
  const position = { xPx: 120, yPx: 80 };
  const stage = page.locator('.studio-dock-stage');
  const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
  const control = sprite.getByRole('button', { name: `Record position for ${name}`, exact: true });
  const keyframeAtPlayhead = (project: ReturnType<typeof authored>) =>
    project.tracks
      ?.find(({ property }) => property === 'position')
      ?.keyframes.find(({ frame: offset }) => offset === frame - firstFrame);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await selectSpan(sibling, spanId);
    await seek(sibling, frame);
    await scorePanel(sibling)
      .getByRole('button', { name: 'Add keyframe at frame 15', exact: true })
      .press('Enter');
    const newKey = sibling.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
    await expect(newKey.getByLabel('X position (px)', { exact: true })).toHaveValue(
      String(position.xPx),
    );
    await expect(newKey.getByLabel('Y position (px)', { exact: true })).toHaveValue(
      String(position.yPx),
    );
    await newKey.getByRole('combobox', { name: 'Easing to next key' }).selectOption('ease-out');

    await page.bringToFront();
    await selectSpan(page, spanId);
    await seek(page, frame);
    await stage.getByRole('button', { name: 'Edit Stage keyframes', exact: true }).click();
    await page.getByRole('button', { name: 'Record position on Stage', exact: true }).click();
    await expect(control).toBeVisible();
    await expect(sprite).toHaveCSS('left', `${position.xPx}px`);
    await drag(page, control, { x: 24, y: 12 }, async () => {
      await newKey.getByRole('button', { name: 'Add keyframe', exact: true }).evaluate((button) => {
        (button as HTMLButtonElement).click();
      });
      await expect(newKey).toBeHidden();
      await expect(positionKey(page, frame)).toBeVisible();
      await expect(sprite).not.toHaveCSS('left', `${position.xPx}px`);
    });

    const afterSiblingSave = authored(await exportStudio(page));
    const savedKey = keyframeAtPlayhead(afterSiblingSave);
    expect(savedKey).toMatchObject({ value: position, easing: 'ease-out' });
    await expect(
      page.getByRole('alert').filter({ hasText: 'This track already has a keyframe at frame 15.' }),
    ).toBeVisible();
    await expect(sprite).toHaveCSS('left', `${position.xPx}px`);

    await drag(page, control, { x: 24, y: 12 });
    await expect(sprite).not.toHaveCSS('left', `${position.xPx}px`);
    const afterNewDrag = authored(await exportStudio(page));
    const recorded = keyframeAtPlayhead(afterNewDrag);
    expect(recorded).toMatchObject({ id: savedKey!.id, easing: 'ease-out' });
    expect(recorded!.value).not.toEqual(position);
    expect(afterNewDrag.sprites).toEqual(afterSiblingSave.sprites);
    await stage.getByRole('button', { name: 'Finish recording position', exact: true }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(afterSiblingSave);
  } finally {
    await sibling.close();
  }
});

test('starts Stage recording on the selected span’s first frame from a ready Score', async ({
  page,
}) => {
  const { envelope, spriteId, spanId } = await openKeyframeProject(page);
  const original = authored(envelope);
  const track = original.tracks![0];
  const firstKey = track.keyframes[0];
  const ruler = scorePanel(page).getByRole('slider', { name: 'Score playhead', exact: true });
  const stage = page.locator('.studio-dock-stage');
  const sprite = stage.locator(`[data-sprite-id="${spriteId}"]`);
  const dialog = page.getByRole('dialog', { name: 'Edit Stage keyframes', exact: true });
  const recording = stage
    .getByRole('status')
    .filter({ hasText: /^Recording position at frame 5$/ });
  const artwork = sprite.getByRole('button', { name: `Record position for ${name}`, exact: true });

  await selectSpan(page, spanId);
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await stage.getByRole('button', { name: 'Edit Stage keyframes', exact: true }).press('Enter');
  await expect(dialog.getByLabel('Frame offset', { exact: true })).toHaveValue('0');
  await dialog
    .getByRole('button', { name: 'Record position on Stage', exact: true })
    .press('Enter');
  await expect(recording).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuetext', 'Preview frame 5');
  await expect(sprite).toHaveCSS('left', '72px');

  await artwork.focus();
  await expect(artwork).toBeFocused();
  await artwork.press('ArrowRight');
  await expect(sprite).toHaveCSS('left', '73px');
  await stage
    .getByRole('button', { name: 'Finish recording position', exact: true })
    .press('Enter');
  await expect(recording).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuetext', 'Preview frame 5');
  await expect(sprite).toHaveCSS('left', '73px');
  await expect(positionKey(page, firstFrame)).toHaveAttribute('data-keyframe-id', firstKey.id);

  const saved = authored(await exportStudio(page));
  expect(saved.tracks).toEqual([
    {
      ...track,
      keyframes: [{ ...firstKey, value: { xPx: 73, yPx: 64 } }, ...track.keyframes.slice(1)],
    },
  ]);
  expect(saved.sprites).toEqual(original.sprites);
});
