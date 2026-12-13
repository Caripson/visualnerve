import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
const intakeNodeId = 'dad00001-0000-4000-8000-000000000001';
const reviewNodeId = 'dad00001-0000-4000-8000-000000000002';
const secondSpriteId = 'dad10000-0000-4000-8000-000000000003';

test.use({ hasTouch: true });

async function reviewActions(page: Page) {
  const charts = page.locator('.studio-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await charts.locator(`.react-flow__node[data-id="${reviewNodeId}"]`).click();
  return page.getByRole('region', { name: 'Behaviors for Review' });
}

test('deletes a Chart node with its click action and preserves linked Stage sprites', async ({
  page,
}) => {
  const envelope = JSON.parse(await readFile(project, 'utf8')) as StudioEnvelope;
  const studio = authored(envelope);
  const [scene] = studio.scenes;
  const marker = { id: randomUUID(), sceneId: scene.id, frame: 30, name: 'Review complete' };
  studio.markers = [marker];
  studio.chartBindings = [intakeNodeId, reviewNodeId].map((nodeId) => ({
    id: randomUUID(),
    nodeId,
    trigger: 'activate',
    action: { kind: 'goto', markerId: marker.id },
  }));
  studio.behaviorInstances = studio.behaviorInstances?.filter(
    ({ parameters }) => parameters.recipient !== reviewNodeId,
  );
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'delete-chart-node.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(await reviewActions(page)).toBeVisible();
  const original = await exportStudio(page);
  const charts = page.locator('.studio-charts');
  const node = (nodeId: string) => charts.locator(`.react-flow__node[data-id="${nodeId}"]`);
  await node(reviewNodeId).click();
  await page.keyboard.press('Delete');
  await expect(node(reviewNodeId)).toHaveCount(0);
  const deleted = await exportStudio(page);
  expect(deleted.graph.diagram.version).toBe(original.graph.diagram.version + 1);
  expect(deleted.graph.nodes.map(({ id }) => id)).toEqual([intakeNodeId]);
  expect(deleted.graph.edges).toEqual([]);
  expect(authored(deleted)).toEqual({ ...studio, chartBindings: [studio.chartBindings[0]] });

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await exportStudio(page);
  expect(undone.graph.nodes.map(({ id }) => id)).toEqual([intakeNodeId, reviewNodeId]);
  expect(undone.graph.edges.map(({ id }) => id)).toEqual(envelope.graph.edges.map(({ id }) => id));
  expect(authored(undone)).toEqual(studio);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  const redone = await exportStudio(page);
  expect(authored(redone)).toEqual(authored(deleted));

  await page.reload();
  await unlockStudioWorkspace(page, password);
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  await expect(node(reviewNodeId)).toHaveCount(0);
  const beforeBlockedDelete = await exportStudio(page);
  await node(intakeNodeId).click();
  await page.keyboard.press('Delete');
  await expect(page.getByRole('alert').filter({ hasText: 'Intake front' }).first()).toContainText(
    'Relink or remove its sprites on Stage before deleting this Chart node.',
  );
  await expect(node(intakeNodeId)).toBeVisible();
  await page.getByRole('button', { name: 'Dismiss edit error', exact: true }).click();
  const protectedProject = await exportStudio(page);
  expect(protectedProject.graph.diagram.version).toBe(beforeBlockedDelete.graph.diagram.version);
  expect(authored(protectedProject)).toEqual(authored(deleted));
});

test('creates and links the first Score marker from a Chart node in one undoable edit', async ({
  page,
}) => {
  const envelope = JSON.parse(await readFile(project, 'utf8')) as StudioEnvelope;
  const studio = authored(envelope);
  const [scene] = studio.scenes;
  studio.cues = [
    {
      id: randomUUID(),
      sceneId: scene.id,
      frame: 30,
      action: { kind: 'wait', signal: 'reviewed' },
    },
  ];
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-first-marker.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const playhead = page.getByRole('slider', { name: 'Score playhead', exact: true });
  for (let frame = 10; frame <= 30; frame += 10) {
    await playhead.press('PageUp');
    await expect(playhead).toHaveAttribute('aria-valuenow', String(frame));
  }
  const actions = await reviewActions(page);
  const chooser = actions.getByRole('combobox', { name: 'Go to marker', exact: true });
  await expect(chooser).toBeVisible();
  const before = await exportStudio(page);
  const dialog = page.getByRole('dialog', { name: `Add and link marker · ${scene.name}` });
  const openMarker = async () => {
    await chooser.focus();
    await chooser.selectOption({ label: 'Create marker at playhead…' });
  };
  await openMarker();
  const name = dialog.getByLabel('Marker name', { exact: true });
  const frame = dialog.getByLabel('Marker frame', { exact: true });
  await expect(name).toBeFocused();
  await expect(frame).toHaveValue('30');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  await expect(dialog).toBeHidden();
  await expect(chooser).toBeFocused();
  expect(authored(await exportStudio(page))).toEqual(authored(before));

  await openMarker();
  await name.fill('Review complete');
  const add = dialog.getByRole('button', { name: 'Add marker', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await add.press('Enter');
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(name).toHaveValue('Review complete');
  await expect(frame).toHaveValue('30');
  await expect(chooser).toHaveValue('');
  await add.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(chooser).toBeFocused();
  const saved = await exportStudio(page);
  const [marker] = authored(saved).markers!;
  expect(authored(saved).markers).toEqual([
    { id: marker.id, sceneId: scene.id, frame: 30, name: 'Review complete' },
  ]);
  expect(authored(saved).chartBindings).toEqual([
    {
      id: expect.any(String),
      nodeId: reviewNodeId,
      trigger: 'activate',
      action: { kind: 'goto', markerId: marker.id },
    },
  ]);
  expect(saved.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(before));
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(saved));

  await page.getByRole('button', { name: 'Preview interactions', exact: true }).press('Enter');
  const review = page.locator(`.studio-charts .react-flow__node[data-id="${reviewNodeId}"]`);
  await review.press('Enter');
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await expect(score.getByText('Waiting for reviewed', { exact: true })).toBeVisible();
  await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
});

test('retries Chart click actions after encrypted write failures and preserves newer selections', async ({
  page,
  context,
}) => {
  const envelope = JSON.parse(await readFile(project, 'utf8')) as StudioEnvelope;
  const studio = authored(envelope);
  const [scene] = studio.scenes;
  const first = { id: randomUUID(), sceneId: scene.id, frame: 15, name: 'Review begins' };
  const second = { id: randomUUID(), sceneId: scene.id, frame: 30, name: 'Review ends' };
  studio.markers = [first, second];
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-actions.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const actions = await reviewActions(page);
  const selector = actions.getByRole('combobox', { name: 'Go to marker' });
  const alert = actions.getByRole('alert');
  const retry = actions.getByRole('button', { name: 'Retry Chart click action' });
  const discard = actions.getByRole('button', { name: 'Discard Chart click action' });
  const original = await exportStudio(page);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await selector.selectOption(first.id);
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(alert).toBeFocused();
  await expect(alert).toContainText(first.name);
  await expect(selector).toHaveValue('');
  expect(authored(await exportStudio(page))).toEqual(authored(original));
  await expect(retry.locator('svg[aria-hidden="true"]')).toBeVisible();
  await retry.press('Enter');
  await expect(selector).toHaveValue(first.id);
  await expect(selector).toBeFocused();
  const created = await exportStudio(page);
  const [binding] = authored(created).chartBindings!;
  expect(binding).toMatchObject({ nodeId: reviewNodeId, action: { markerId: first.id } });
  expect(created.graph.diagram.version).toBe(original.graph.diagram.version + 1);

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await selector.selectOption('');
  await expect(alert).toBeFocused();
  await expect(selector).toHaveValue(first.id);
  expect(authored(await exportStudio(page))).toEqual(authored(created));

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const siblingActions = await reviewActions(sibling);
    const siblingSelector = siblingActions.getByRole('combobox', { name: 'Go to marker' });
    await siblingSelector.selectOption(second.id);
    await expect(siblingSelector).toHaveValue(second.id);
    await expect(selector).toHaveValue(second.id);
    await expect(alert).toContainText('This Chart click action changed.');
    await expect(retry).toBeDisabled();
    const updated = await exportStudio(sibling);
    expect(authored(updated).chartBindings).toEqual([
      { ...binding, action: { kind: 'goto', markerId: second.id } },
    ]);

    await expect(discard.locator('svg[aria-hidden="true"]')).toBeVisible();
    await discard.press('Enter');
    await expect(selector).toBeFocused();
    await selector.selectOption('');
    await expect(selector).toHaveValue('');
    const removed = await exportStudio(page);
    expect(authored(removed).chartBindings ?? []).toEqual([]);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(authored(updated));

    await reviewActions(page);
    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await selector.selectOption(first.id);
    await expect(retry).toBeEnabled();
    const controls = sibling.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByText('Markers and cues', { exact: true }).click();
    await controls.getByRole('button', { name: 'Edit marker Review begins', exact: true }).click();
    const edit = controls.getByRole('form', { name: 'Edit Score marker', exact: true });
    await edit.getByLabel('Marker frame', { exact: true }).fill('20');
    await edit.getByRole('button', { name: 'Save marker', exact: true }).click();
    await expect(alert).toContainText('The Score marker changed.');
    await expect(retry).toBeDisabled();
    await expect(selector).toHaveValue(second.id);
    await discard.press('Enter');
    await selector.selectOption(first.id);
    await expect(selector).toHaveValue(first.id);
    const reviewed = authored(await exportStudio(page));
    expect(reviewed.chartBindings).toEqual([binding]);
    expect(reviewed.markers).toContainEqual({ ...first, frame: 20 });
  } finally {
    await sibling.close();
  }
});

test('a saved Chart click action selects in Build and activates Studio Score by mouse, touch and keyboard', async ({
  page,
}) => {
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score controls', exact: true });
  await score.getByText('Markers and cues', { exact: true }).click();
  const marker = score.getByRole('form', { name: 'Add Score marker' });
  await marker.getByLabel('Marker name').fill('Review complete');
  await marker.getByLabel('Marker frame').fill('30');
  await marker.getByRole('button', { name: 'Add marker' }).click();
  const cue = score.getByRole('form', { name: 'Add Score cue' });
  await cue.getByLabel('Cue frame').fill('30');
  await cue.getByLabel('Signal name').fill('continue-review');
  await cue.getByRole('button', { name: 'Add cue' }).click();

  const charts = page.locator('.studio-charts');
  await charts.getByRole('button', { name: /^fit view$/i }).click();
  const review = charts.locator(`.react-flow__node[data-id="${reviewNodeId}"]`);
  await review.click();
  const selector = page
    .getByRole('region', { name: 'Behaviors for Review' })
    .getByRole('combobox', { name: 'Go to marker' });
  await selector.selectOption({ label: 'Go to Review complete' });
  const saved = authored(await exportStudio(page));
  const savedMarker = saved.markers!.find(({ name }) => name === 'Review complete')!;
  expect(saved.chartBindings).toEqual([
    {
      id: expect.any(String),
      nodeId: reviewNodeId,
      trigger: 'activate',
      action: { kind: 'goto', markerId: savedMarker.id },
    },
  ]);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await review.click();
  await expect(selector).toHaveValue('');
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await review.click();
  await expect(selector).toHaveValue(savedMarker.id);
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  await score.getByRole('button', { name: 'Remove marker Review complete', exact: true }).click();
  await expect(
    page.getByRole('region', { name: 'Score panel', exact: true }).getByRole('alert'),
  ).toContainText(/Review complete.*Review/);
  await expect(selector).toHaveValue(savedMarker.id);

  const preview = page.getByRole('button', { name: 'Preview interactions', exact: true });
  const presented = page.locator(`.studio-stage [data-sprite-id="${secondSpriteId}"]`);
  await expect(preview).toHaveAttribute('title', 'Preview interactions');
  await expect(preview).toHaveText('');
  await expect(preview.locator('svg[aria-hidden="true"]')).toBeVisible();
  await preview.press('Enter');
  await expect(preview).toHaveAttribute('aria-pressed', 'true');
  await expect(review).toHaveAttribute('role', 'button');
  for (const activate of [() => review.click(), () => review.tap(), () => review.press('Enter')]) {
    await activate();
    await expect(score.getByText('Waiting for continue-review', { exact: true })).toBeVisible();
    await expect(score.getByText('Live frame 30', { exact: true })).toBeVisible();
    await expect(presented).toBeVisible();
    await score.getByRole('button', { name: 'Stop run', exact: true }).click();
    await expect(score.getByText('Ready', { exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Build', exact: true }).click();
  await review.click();
  await expect(review).toHaveClass(/selected/);
  await expect(score.getByText('Ready', { exact: true })).toBeVisible();

  const stageSprite = page.getByRole('combobox', { name: 'Stage sprite', exact: true });
  await stageSprite.selectOption(secondSpriteId);
  const locate = page.getByRole('button', { name: 'Locate node', exact: true });
  await expect(locate).toHaveAttribute('title', 'Locate node');
  await expect(locate).toHaveText('');
  await expect(locate.locator('svg[aria-hidden="true"]')).toBeVisible();
  await locate.tap();
  await expect(charts.locator(`.react-flow__node[data-id="${intakeNodeId}"]`)).toHaveClass(
    /selected/,
  );

  const find = page.getByRole('button', { name: 'Find sprite for node', exact: true });
  await expect(find).toHaveAttribute('title', 'Find sprite for node');
  await expect(find).toHaveText('');
  await expect(find.locator('svg[aria-hidden="true"]')).toBeVisible();
  await find.press('Enter');
  await expect(stageSprite.locator('option:checked')).toHaveText('Intake front');
  expect(authored(await exportStudio(page))).toEqual(saved);
});
