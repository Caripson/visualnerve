import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

test('keeps unsaved scene fields and the previous Score after an encrypted save fails', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const initial = authored(await exportStudio(page));
  const picker = page.locator('.studio-scene-picker');
  const settings = picker.getByLabel('Scene settings', { exact: true });
  await expect(settings).toHaveAttribute('title', 'Scene settings');
  await expect(settings.locator('svg[aria-hidden="true"]')).toBeVisible();
  await settings.press('Enter');
  const name = picker.getByLabel('Scene name', { exact: true });
  const length = picker.getByLabel('Scene length in frames', { exact: true });
  const save = picker.getByRole('button', { name: 'Save scene', exact: true });
  await name.fill('After the intermission');
  await length.fill(String(initial.scenes[0].frameCount + 60));

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(picker.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(name).toHaveValue('After the intermission');
  await expect(length).toHaveValue(String(initial.scenes[0].frameCount + 60));
  expect(authored(await exportStudio(page))).toEqual(initial);

  await save.press('Enter');
  await expect(
    picker.getByRole('option', { name: 'After the intermission', exact: true }),
  ).toHaveCount(1);
  const saved = authored(await exportStudio(page));
  expect(saved.scenes).toEqual([
    {
      ...initial.scenes[0],
      name: 'After the intermission',
      frameCount: initial.scenes[0].frameCount + 60,
    },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('retries scene creation, order and removal in Score after encrypted writes fail', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const initial = authored(await exportStudio(page));
  const picker = page.locator('.studio-scene-picker');
  const scene = picker.getByRole('combobox', { name: 'Scene to edit', exact: true });
  const alerts = picker.getByRole('alert');
  const option = scene.getByRole('option', { name: 'Scene 2', exact: true });
  const checkFailure = async () => {
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false });
    await expect(alerts).toBeVisible({ timeout: 3500 });
  };

  const add = picker.getByRole('button', { name: 'Add scene', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await add.press('Enter');
  await checkFailure();
  await expect(option).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(initial);
  await add.press('Enter');
  await expect(option).toHaveCount(1);
  const created = authored(await exportStudio(page));
  const [, second] = created.scenes;
  await expect(scene).toHaveValue(second.id);
  expect(created.channels.filter(({ sceneId }) => sceneId === second.id)).toHaveLength(1);

  await picker.getByLabel('Scene settings', { exact: true }).click();
  const earlier = picker.getByRole('button', { name: 'Move scene earlier', exact: true });
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await earlier.press('Enter');
  await checkFailure();
  expect(authored(await exportStudio(page))).toEqual(created);
  await picker.getByRole('button', { name: 'Retry scene move', exact: true }).press('Enter');
  await expect(scene.getByRole('option')).toHaveText([
    'Follow playhead',
    'Scene 2',
    initial.scenes[0].name,
  ]);
  const ordered = authored(await exportStudio(page));
  expect(ordered.scenes).toEqual([second, initial.scenes[0]]);

  await picker.getByRole('button', { name: 'Remove scene', exact: true }).press('Enter');
  const confirm = picker.getByRole('button', { name: 'Confirm scene removal', exact: true });
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await confirm.press('Enter');
  await checkFailure();
  await expect(confirm).toBeVisible();
  await expect(scene).toHaveValue(second.id);
  expect(authored(await exportStudio(page))).toEqual(ordered);
  await confirm.press('Enter');
  await expect(option).toHaveCount(0);
  await expect(scene).toHaveValue('');
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(ordered);
});

test('preserves a newer scene edit and asks for a fresh review when another tab adds a Score item', async ({
  context,
  page,
}) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const picker = page.locator('.studio-scene-picker');
  const settings = picker.getByLabel('Scene settings', { exact: true });
  const name = picker.getByLabel('Scene name', { exact: true });
  const save = picker.getByRole('button', { name: 'Save scene', exact: true });
  await settings.click();
  await name.fill('Older draft');
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const newer = sibling.locator('.studio-scene-picker');
    await newer.getByLabel('Scene settings', { exact: true }).click();
    await newer.getByLabel('Scene name', { exact: true }).fill('Newer scene name');
    await newer.getByRole('button', { name: 'Save scene', exact: true }).click();
    await expect(newer.getByRole('option', { name: 'Newer scene name', exact: true })).toHaveCount(
      1,
    );

    await page.bringToFront();
    await expect(picker.getByRole('option', { name: 'Newer scene name', exact: true })).toHaveCount(
      1,
    );
    await expect(name).toHaveValue('Older draft');
    await save.press('Enter');
    await expect(picker.getByRole('alert')).toContainText('This scene changed');
    await expect(name).toHaveValue('Older draft');
    await settings.click();
    await settings.click();
    await expect(name).toHaveValue('Newer scene name');
    const trash = picker.getByRole('button', { name: 'Remove scene', exact: true });
    await trash.press('Enter');
    const confirm = picker.getByRole('button', { name: 'Confirm scene removal', exact: true });
    await expect(confirm).toBeVisible();

    await sibling.bringToFront();
    await sibling
      .getByRole('button', { name: 'Add marker on timeline', exact: true })
      .press('Enter');
    const dialog = sibling.getByRole('dialog', { name: 'Add marker', exact: true });
    await dialog.getByLabel('Marker name', { exact: true }).fill('Added after review');
    await dialog.getByRole('button', { name: 'Add marker', exact: true }).click();
    await expect(dialog).toBeHidden();
    const saved = authored(await exportStudio(sibling));

    await page.bringToFront();
    await expect(
      page.getByRole('button', { name: /^Marker Added after review at frame / }),
    ).toBeVisible();
    await confirm.press('Enter');
    await expect(picker.getByRole('alert')).toContainText('Review the removal again');
    expect(authored(await exportStudio(page))).toEqual(saved);
    await picker.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(trash).toBeFocused();
    await trash.press('Enter');
    await confirm.press('Enter');
    await expect(page.getByRole('button', { name: 'Create Score', exact: true })).toBeVisible();
    const removed = authored(await exportStudio(page));
    expect(removed.scenes).toEqual([]);
    expect(removed.markers).toEqual([]);
    expect(removed.sprites).toEqual(saved.sprites);
  } finally {
    await sibling.close();
  }
});

test('authors and restores ordered scenes while preserving the live playhead', async ({ page }) => {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const original = authored(await exportStudio(page));
  const [first] = original.scenes;
  const panel = page.getByRole('region', { name: 'Score panel', exact: true });
  const timeline = panel.getByRole('region', { name: 'Score', exact: true });
  const scene = panel.getByRole('combobox', { name: 'Scene to edit', exact: true });
  const settings = panel.getByLabel('Scene settings', { exact: true });
  const controls = panel.getByRole('region', { name: 'Score controls', exact: true });

  await expect(scene).toHaveValue('');
  const add = panel.getByRole('button', { name: 'Add scene', exact: true });
  await expect(add).toHaveAttribute('title', 'Add scene');
  await expect(add).toHaveText('');
  await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
  await add.press('Enter');
  await expect(timeline.getByText('Scene 2', { exact: true })).toBeVisible();
  const secondId = await scene.inputValue();
  expect(secondId).toBeTruthy();
  expect(secondId).not.toBe(first.id);

  const second = { id: secondId, name: 'Closing credits', frameCount: 180 };
  await settings.click();
  await panel.getByLabel('Scene name', { exact: true }).fill(second.name);
  await panel.getByLabel('Scene length in frames', { exact: true }).fill(String(second.frameCount));
  await panel.getByRole('button', { name: 'Save scene', exact: true }).click();
  await expect(timeline.getByText(second.name, { exact: true })).toBeVisible();
  const sceneOrder = panel.getByRole('group', { name: 'Scene order', exact: true });
  const moveEarlier = sceneOrder.getByRole('button', { name: 'Move scene earlier', exact: true });
  const moveLater = sceneOrder.getByRole('button', { name: 'Move scene later', exact: true });
  const removeScene = sceneOrder.getByRole('button', { name: 'Remove scene', exact: true });
  for (const [control, title] of [
    [moveEarlier, 'Move scene earlier'],
    [moveLater, 'Move scene later'],
    [removeScene, 'Remove scene'],
  ] as const) {
    await expect(control).toHaveAttribute('title', title);
    await expect(control).toHaveText('');
    await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
  }
  await expect(moveLater).toBeDisabled();
  await moveEarlier.press('Enter');
  await expect(scene.getByRole('option')).toHaveText(['Follow playhead', second.name, first.name]);
  await expect(moveEarlier).toBeDisabled();
  const ordered = authored(await exportStudio(page));
  expect(ordered.scenes).toEqual([second, first]);
  expect(ordered.channels.filter(({ sceneId }) => sceneId === second.id)).toHaveLength(1);
  expect(ordered.spans).toEqual(original.spans);

  await scene.selectOption('');
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  const liveFrame = controls.getByText(/^Live frame /);
  await expect(liveFrame).toHaveText(/^Live frame [1-9]\d*$/);
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
  const pausedFrame = await liveFrame.innerText();
  const simulationTime = controls.getByText(/^Simulation /);
  const pausedTime = await simulationTime.innerText();

  await scene.selectOption(first.id);
  await expect(timeline.getByText(first.name, { exact: true })).toBeVisible();
  await expect(liveFrame).toHaveText(`${pausedFrame} · ${second.name}`);
  await expect(simulationTime).toHaveText(pausedTime);
  await scene.selectOption('');
  await expect(timeline.getByText(second.name, { exact: true })).toBeVisible();
  await expect(liveFrame).toHaveText(pausedFrame);
  await expect(simulationTime).toHaveText(pausedTime);
  await controls.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();

  await scene.selectOption(second.id);
  await removeScene.press('Enter');
  const confirmation = panel.getByRole('group', { name: `Remove ${second.name}`, exact: true });
  await expect(confirmation.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
  await expect(timeline.getByText(second.name, { exact: true })).toBeVisible();
  await confirmation.getByRole('button', { name: 'Confirm scene removal', exact: true }).click();
  await expect(timeline.getByText(first.name, { exact: true })).toBeVisible();
  const secondOption = scene.getByRole('option', { name: second.name, exact: true });
  await expect(secondOption).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(original);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(secondOption).toHaveAttribute('value', second.id);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(timeline.getByText(second.name, { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(ordered);
});

test('places the same timed sprite at the selected channel and frame in a second scene', async ({
  page,
}) => {
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const scene = { id: crypto.randomUUID(), name: 'Closing credits', frameCount: 60 };
  const background = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Background' };
  const chosen = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Credits layer' };
  project.scenes.push(scene);
  project.channels.push(background, chosen);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'scene-placement.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });

  const stage = page.locator('.studio-dock-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).press('Enter');
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  const original = authored(await exportStudio(page));
  const sprite = original.sprites.find(({ name }) => name === 'Rectangle')!;
  expect(original.spans.filter(({ spriteId }) => spriteId === sprite.id)).toHaveLength(1);

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const add = page.getByRole('button', { name: 'Add to Score', exact: true });
  await score.getByRole('combobox', { name: 'Scene to edit', exact: true }).selectOption(scene.id);
  const track = score.locator(`[data-channel-id="${chosen.id}"]`);
  const bounds = (await track.boundingBox())!;
  const frame = 12;
  await track.click({
    position: { x: (bounds.width * (frame + 0.5)) / scene.frameCount, y: bounds.height / 2 },
  });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await expect(playhead).toHaveAttribute('aria-valuenow', String(frame));
  await expect(score.getByRole('button', { name: 'Select channel Credits layer' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const placement = track.getByRole('button', {
    name: 'Rectangle, Credits layer, frames 12 through 41',
    exact: true,
  });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await add.click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  const retry = page.getByRole('button', { name: 'Retry Score placement', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(placement).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(original);
  await playhead.press('End');
  await expect(playhead).toHaveAttribute('aria-valuenow', '59');
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(playhead).toHaveAttribute('aria-valuenow', String(frame));
  await expect(placement).toHaveAttribute('aria-pressed', 'true');
  await expect(stage.getByRole('button', { name: 'Select sprite Rectangle' })).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...original,
    spans: [
      ...original.spans,
      {
        id: expect.any(String),
        spriteId: sprite.id,
        channelId: chosen.id,
        firstFrame: frame,
        endFrame: 42,
      },
    ],
  });

  await add.click();
  await expect(
    page
      .getByRole('alert')
      .filter({ hasText: 'This sprite already has a placement at Score frame 12.' }),
  ).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

test('keeps Stop run available after the last authored scene is removed', async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture);
  const panel = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = panel.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await panel.getByLabel('Scene settings', { exact: true }).click();
  await panel.getByRole('button', { name: 'Remove scene', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm scene removal', exact: true }).click();
  const capture = panel.getByRole('group', { name: 'Current Studio run', exact: true });
  await expect(capture).toBeVisible();
  const stop = capture.getByRole('button', { name: 'Stop run', exact: true });
  await expect(stop).toHaveAttribute('title', 'Stop run');
  await expect(stop).toHaveText('');
  await expect(stop.locator('svg[aria-hidden="true"]')).toBeVisible();
  await stop.press('Enter');
  await expect(capture).toHaveCount(0);
  const create = panel.getByRole('button', { name: 'Create Score', exact: true });
  await expect(create).toBeVisible();
  const empty = authored(await exportStudio(page));
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await create.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(panel.getByRole('alert')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(empty);
  await create.press('Enter');
  await expect(create).toBeHidden();
  const restored = authored(await exportStudio(page));
  expect(restored.scenes).toHaveLength(1);
  expect(restored.channels).toEqual([
    { id: expect.any(String), sceneId: restored.scenes[0].id, name: 'Channel 1' },
  ]);
});
