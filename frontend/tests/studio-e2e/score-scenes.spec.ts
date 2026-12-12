import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

const fixture = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));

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
  const settings = panel.getByText('Scene settings', { exact: true });
  const controls = panel.getByRole('region', { name: 'Score controls', exact: true });

  await expect(scene).toHaveValue('');
  await panel.getByRole('button', { name: 'Add scene', exact: true }).click();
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
  await add.click();

  const placement = track.getByRole('button', {
    name: 'Rectangle, Credits layer, frames 12 through 41',
    exact: true,
  });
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
  await panel.getByText('Scene settings', { exact: true }).click();
  await panel.getByRole('button', { name: 'Remove scene', exact: true }).click();
  await panel.getByRole('button', { name: 'Confirm scene removal', exact: true }).click();
  const capture = panel.getByRole('group', { name: 'Current Studio run', exact: true });
  await expect(capture).toBeVisible();
  await capture.getByRole('button', { name: 'Stop run', exact: true }).click();
  await expect(capture).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Create Score', exact: true })).toBeVisible();
});
