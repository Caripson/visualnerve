import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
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
  const moveEarlier = panel.getByRole('button', { name: 'Move scene earlier', exact: true });
  await moveEarlier.click();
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
  await panel.getByRole('button', { name: 'Remove scene', exact: true }).click();
  const confirmation = panel.getByRole('group', { name: `Remove ${second.name}`, exact: true });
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
