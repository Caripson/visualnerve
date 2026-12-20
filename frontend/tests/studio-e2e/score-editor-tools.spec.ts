import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  dragCastMemberToStage,
  dragStudioItem,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Score editor artwork';
const sceneName = 'Opening';
const editing = 'Editing lane';
const parallel = 'Parallel lane';
const castName = 'Margin note';
const targetFrame = 7;
const nextOccupiedFrame = 12;

test.use({ hasTouch: true });

function scoreFixture() {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const parallelChannelId = randomUUID();
  const newCastId = randomUUID();
  const addArtwork = (name: string, fill: string, xPx: number) => {
    const id = randomUUID();
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle', style: { fill } },
    });
    project.sprites.push({
      id,
      castId,
      name,
      opacity: 1,
      transform: { xPx, yPx: 20, widthPx: 75, heightPx: 50, rotationRad: 0 },
    });
    return id;
  };
  const primaryId = addArtwork('Scheduled drawing', '#266494', 20);
  const parallelId = addArtwork('Concurrent drawing', '#88433d', 112);
  const freeId = addArtwork('Untimed legend', '#527049', 206);
  project.cast.push({
    id: newCastId,
    name: castName,
    content: { kind: 'shape', shape: 'ellipse', style: { fill: '#664699' } },
  });
  project.stageFrame = { widthPx: 360, heightPx: 200, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: sceneName, frameCount: 900 });
  project.channels.push(
    { id: parallelChannelId, sceneId, name: parallel },
    { id: channelId, sceneId, name: editing },
  );
  project.spans.push(
    { id: randomUUID(), spriteId: primaryId, channelId, firstFrame: 0, endFrame: 6 },
    {
      id: randomUUID(),
      spriteId: primaryId,
      channelId,
      firstFrame: nextOccupiedFrame,
      endFrame: 18,
    },
    {
      id: randomUUID(),
      spriteId: parallelId,
      channelId: parallelChannelId,
      firstFrame: 0,
      endFrame: 24,
    },
  );
  project.cues = [
    { id: randomUUID(), sceneId, frame: 0, action: { kind: 'wait', signal: 'stay' } },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, channelId, parallelChannelId, newCastId, primaryId, parallelId, freeId };
}

async function openScore(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-editor-artwork.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Studio', exact: true })).toBeVisible();
  return password;
}

function stageArtwork(page: Page, id: string) {
  return page.locator(`.studio-stage-viewport [data-sprite-id="${id}"]`);
}

async function expectChannelWriteAborted(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
}

test('saves Moveable for one placement through Score and Inspector without a script', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const [first, second] = initial.spans;
  expect(second.spriteId).toBe(first.spriteId);
  const score = page.getByRole('region', { name: 'Score editing', exact: true });
  const select = (id: string) => score.locator(`[data-span-id="${id}"] > button`).press('Enter');
  const toggle = score.getByRole('checkbox', { name: 'Moveable', exact: true });
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  const inInspector = inspector.getByRole('checkbox', { name: 'Moveable', exact: true });
  await select(first.id);
  await expect(toggle).not.toBeChecked();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await toggle.press('Space');
  await expectChannelWriteAborted(page);
  await expect(score.getByRole('alert')).toBeVisible();
  await expect(toggle).not.toBeChecked();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await toggle.press('Space');
  await expect(inInspector).toBeChecked();
  await select(second.id);
  await expect(inInspector).not.toBeChecked();
  await expect(toggle).not.toBeChecked();
  await select(first.id);
  await expect(toggle).toBeChecked();
  const enabled = authored(await exportStudio(page));
  expect(enabled).toEqual({
    ...initial,
    spans: [{ ...first, moveable: true }, ...initial.spans.slice(1)],
  });
  await inInspector.click();
  await expect(toggle).not.toBeChecked();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(toggle).toBeChecked();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(toggle).not.toBeChecked();
  await inInspector.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(enabled);
});

test('keeps a removed Score span and its keyframes until the encrypted save succeeds', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  const project = authored(envelope);
  const [original] = project.spans;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: original.id,
      property: 'opacity',
      keyframes: [
        {
          id: randomUUID(),
          frame: 2,
          value: 0.6,
        },
      ],
    },
  ];
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score editing', exact: true });
  const point = score.locator(`[data-span-id="${original.id}"] > button`);
  await point.press('Enter');
  await point.press('Delete');
  const dialog = page.getByRole('dialog', { name: 'Remove span', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Confirm span removal', exact: true });
  await expect(dialog.getByText('This also removes 1 keyframe.', { exact: true })).toBeVisible();
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await confirm.press('Enter');
  await expectChannelWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(point).toBeVisible();
  await expect(
    score.locator(`[data-keyframe-id="${initial.tracks![0].keyframes[0].id}"]`),
  ).toHaveCount(1);
  await confirm.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(point).toHaveCount(0);
  await expect(score).toBeFocused();
  const removed = authored(await exportStudio(page));
  expect(removed).toEqual({ ...initial, spans: initial.spans.slice(1), tracks: [] });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(removed);
});

test('protects a sprite when another tab adds a placement after the last-placement review', async ({
  context,
  page,
}) => {
  const { envelope, parallelId } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const original = initial.spans.find(({ spriteId }) => spriteId === parallelId)!;
  const selector = `[data-span-id="${original.id}"] > button`;
  await page.locator(selector).press('Delete');
  const review = page.getByRole('dialog', { name: 'Remove sprite', exact: true });
  const oldConfirm = review.getByRole('button', { name: 'Confirm sprite removal', exact: true });
  await expect(oldConfirm).toBeEnabled();

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const score = sibling.getByRole('region', { name: 'Score', exact: true });
    await sibling.locator(selector).press('Enter');
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    await ruler.press('End');
    await expect(ruler).toHaveAttribute('aria-valuenow', '899');
    await sibling.getByRole('button', { name: 'Add to Score', exact: true }).press('Enter');
    const newPlacement = score.getByRole('button', {
      name: /Concurrent drawing, .*frames 899 through 899$/,
    });
    await expect(newPlacement).toBeVisible();
    const saved = authored(await exportStudio(sibling));
    expect(saved.spans.filter(({ spriteId }) => spriteId === parallelId)).toHaveLength(2);

    await page.bringToFront();
    await expect(review.getByRole('alert')).toContainText('Review the removal again');
    await expect(oldConfirm).toBeDisabled();
    await review.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    expect(authored(await exportStudio(page))).toEqual(saved);
    await page.locator(selector).press('Delete');
    const updated = page.getByRole('dialog', { name: 'Remove span', exact: true });
    await updated.getByRole('button', { name: 'Confirm span removal', exact: true }).press('Enter');
    await expect(updated).toBeHidden();
    expect(authored(await exportStudio(page))).toEqual({
      ...saved,
      spans: saved.spans.filter(({ id }) => id !== original.id),
    });
  } finally {
    await sibling.close();
  }
});

test('keeps the Score channel name and rename draft after an encrypted save fails', async ({
  page,
}) => {
  const { envelope, channelId } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const old = score.getByRole('button', { name: `Select channel ${editing}`, exact: true });
  const updated = score.getByRole('button', { name: 'Select channel Saved layer', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  await old.press('Enter');
  await edit.press('Enter');
  await page.getByRole('menuitem', { name: 'Rename Channel', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Rename Score channel', exact: true });
  const name = dialog.getByLabel('Channel name', { exact: true });
  const save = dialog.getByRole('button', { name: 'Save name', exact: true });
  await name.fill('Saved layer');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.press('Enter');
  await expectChannelWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(name).toHaveValue('Saved layer');
  await expect(old).toHaveAttribute('aria-pressed', 'true');
  await expect(updated).toHaveCount(0);

  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(updated).toHaveAttribute('aria-pressed', 'true');
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...initial,
    channels: initial.channels.map((channel) =>
      channel.id === channelId ? { ...channel, name: 'Saved layer' } : channel,
    ),
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('retries Score channel creation, ordering and removal without losing its spans', async ({
  page,
}) => {
  const { envelope, channelId } = scoreFixture();
  const project = authored(envelope);
  project.tracks = [
    {
      id: randomUUID(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [
        {
          id: randomUUID(),
          frame: 2,
          value: 0.6,
        },
      ],
    },
  ];
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const channels = score.getByRole('button', { name: /^Select channel / });
  const add = score.getByRole('button', { name: 'Add channel', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await add.press('Enter');
  await expectChannelWriteAborted(page);
  await expect(score.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(channels).toHaveText([parallel, editing]);
  expect(authored(await exportStudio(page))).toEqual(initial);
  await add.press('Enter');
  await expect(channels).toHaveText([parallel, editing, 'Channel 3']);
  const withThird = authored(await exportStudio(page));
  expect(withThird.channels.slice(0, 2)).toEqual(initial.channels);
  expect(withThird.spans).toEqual(initial.spans);

  const selected = score.getByRole('button', { name: `Select channel ${editing}`, exact: true });
  await selected.press('Enter');
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  await edit.press('Enter');
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await page.getByRole('menuitem', { name: 'Move Channel Up', exact: true }).press('Enter');
  await expectChannelWriteAborted(page);
  const retry = score.getByRole('button', { name: 'Retry channel move', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(channels).toHaveText([parallel, editing, 'Channel 3']);
  expect(authored(await exportStudio(page))).toEqual(withThird);
  await retry.press('Enter');
  await expect(channels).toHaveText([editing, parallel, 'Channel 3']);
  await expect(selected).toHaveAttribute('aria-pressed', 'true');
  const reordered = authored(await exportStudio(page));
  expect(reordered.spans).toEqual(initial.spans);
  expect(reordered.tracks).toEqual(initial.tracks);

  await score.getByRole('button', { name: 'Remove channel', exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Remove channel', exact: true });
  const confirm = dialog.getByRole('button', { name: 'Confirm channel removal', exact: true });
  await expect(
    dialog.getByText('This also removes 2 Score spans and 1 keyframe.', { exact: true }),
  ).toBeVisible();
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await confirm.press('Enter');
  await expectChannelWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(selected).toHaveCount(1);
  await confirm.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(channels).toHaveText([parallel, 'Channel 3']);
  const removed = authored(await exportStudio(page));
  expect(removed.spans).toEqual(reordered.spans.filter((span) => span.channelId !== channelId));
  expect(removed.tracks).toEqual([]);
  expect(removed.sprites).toEqual(reordered.sprites);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(reordered);
});

test('requires a new Score channel draft or removal review after another tab edits it', async ({
  context,
  page,
}) => {
  const { envelope, channelId } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const original = score.getByRole('button', { name: `Select channel ${editing}`, exact: true });
  async function renameDialog(tab: Page) {
    await tab.getByRole('button', { name: 'Edit Score', exact: true }).press('Enter');
    await tab.getByRole('menuitem', { name: 'Rename Channel', exact: true }).press('Enter');
    return tab.getByRole('dialog', { name: 'Rename Score channel', exact: true });
  }
  await original.press('Enter');
  const draft = await renameDialog(page);
  const name = draft.getByLabel('Channel name', { exact: true });
  await name.fill('Older draft');
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling
      .getByRole('button', { name: `Select channel ${editing}`, exact: true })
      .press('Enter');
    const newer = await renameDialog(sibling);
    await newer.getByLabel('Channel name', { exact: true }).fill('Renamed elsewhere');
    await newer.getByRole('button', { name: 'Save name', exact: true }).press('Enter');
    await expect(newer).toBeHidden();

    await page.bringToFront();
    const savedChannel = score.getByRole('button', {
      name: 'Select channel Renamed elsewhere',
      exact: true,
    });
    await expect(savedChannel).toHaveAttribute('aria-pressed', 'true');
    await draft.getByRole('button', { name: 'Save name', exact: true }).press('Enter');
    await expect(draft.getByRole('alert')).toContainText('This Score channel changed');
    await expect(name).toHaveValue('Older draft');
    await draft.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    const trash = score.getByRole('button', { name: 'Remove channel', exact: true });
    await trash.press('Enter');
    const review = page.getByRole('dialog', { name: 'Remove channel', exact: true });
    const confirm = review.getByRole('button', { name: 'Confirm channel removal', exact: true });
    await expect(confirm).toBeEnabled();

    await sibling.bringToFront();
    const selector = `[data-span-id="${initial.spans[0].id}"] > button`;
    await sibling.locator(selector).press('Enter');
    const range = sibling.getByRole('form', { name: 'Selected Score span', exact: true });
    await range.getByLabel('End frame (exclusive)', { exact: true }).fill('5');
    await range.getByRole('button', { name: 'Apply range', exact: true }).press('Enter');
    await expect(sibling.locator(selector)).toHaveAccessibleName(/frames 0 through 4$/);
    const updated = authored(await exportStudio(sibling));

    await page.bringToFront();
    await expect(review.getByRole('alert')).toContainText(
      'This channel or its Score spans changed',
    );
    await expect(confirm).toBeDisabled();
    await expect(page.locator(selector)).toHaveAccessibleName(/frames 0 through 4$/);
    await review.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    expect(authored(await exportStudio(page))).toEqual(updated);
    await trash.press('Enter');
    await confirm.press('Enter');
    await expect(review).toBeHidden();
    await expect(savedChannel).toHaveCount(0);
    const removed = authored(await exportStudio(page));
    expect(removed.spans).toEqual(updated.spans.filter((span) => span.channelId !== channelId));
    expect(removed.sprites).toEqual(updated.sprites);
  } finally {
    await sibling.close();
  }
});

test('creates the first Score channel with the same icon as later channels', async ({ page }) => {
  const { envelope } = scoreFixture();
  const project = authored(envelope);
  project.channels = [];
  project.spans = [];
  await page.setViewportSize({ width: 430, height: 850 });
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  if (!(await score.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).tap();
    await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
  }
  const add = score.getByRole('button', { name: 'Add channel', exact: true });
  await expect(add).toHaveText('');
  await expect(add).toHaveAttribute('title', 'Add channel');
  await expect(add.locator('svg[aria-hidden="true"]')).toBeVisible();
  await add.press('Enter');
  await expect(
    score.getByRole('button', { name: 'Select channel Channel 1', exact: true }),
  ).toBeVisible();
  await expect(add).toHaveText('');
});

test('uses compact Score icons with touch and keyboard', async ({ page }) => {
  const { envelope } = scoreFixture();
  const project = authored(envelope);
  const sceneId = project.scenes[0].id;
  project.tempoPoints = [{ id: randomUUID(), sceneId, frame: 3, rate: 2 }];
  project.transitionPoints = [
    { id: randomUUID(), sceneId, frame: 5, durationFrames: 3, kind: 'fadeIn' },
  ];
  await page.setViewportSize({ width: 430, height: 850 });
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  if (!(await score.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).tap();
    await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
  }

  const sceneSettings = score.getByLabel('Scene settings', { exact: true });
  await expect(sceneSettings).toHaveText('');
  await sceneSettings.tap();
  const sceneName = score.getByLabel('Scene name', { exact: true });
  await expect(sceneName).toBeVisible();
  await sceneSettings.press('Space');
  await expect(sceneName).toBeHidden();
  await expect(sceneSettings).toBeFocused();
  await sceneSettings.press('Enter');
  await expect(sceneName).toBeVisible();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(sceneName).toBeHidden();

  const firstSpan = authored(envelope).spans[0];
  await score.locator(`[data-span-id="${firstSpan.id}"]`).getByRole('button').press('Enter');
  const zoom = score.getByRole('combobox', { name: 'Score zoom', exact: true });
  const zoomLabel = zoom.locator('..');
  await expect(zoomLabel).toHaveAttribute('title', 'Score zoom');
  await expect(zoomLabel.locator('svg[aria-hidden="true"]')).toBeVisible();
  await zoom.selectOption('150');
  await expect(zoom).toHaveValue('150');
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('Home');
  const tempo = score.getByRole('button', { name: 'Add tempo point at playhead', exact: true });
  const channel = score.getByRole('button', { name: 'Add channel', exact: true });
  const key = score.getByRole('button', { name: 'Add keyframe at frame 0', exact: true });
  for (const [control, label] of [
    [tempo, 'Add tempo point at playhead'],
    [channel, 'Add channel'],
    [key, 'Add keyframe at frame 0'],
  ] as const) {
    await expect(control).toHaveAttribute('title', label);
    await expect(control).toHaveText('');
    await expect(control.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  }

  await tempo.press('Enter');
  const addTempo = page.getByRole('dialog', { name: 'Add tempo point', exact: true });
  await expect(addTempo.getByRole('spinbutton', { name: 'Tempo frame' })).toBeFocused();
  await addTempo.getByRole('button', { name: 'Cancel tempo edit', exact: true }).press('Enter');
  await expect(tempo).toBeFocused();

  const tempoPoint = score.getByRole('button', { name: 'Tempo 2× at frame 3', exact: true });
  await tempoPoint.press('Enter');
  const editTempo = page.getByRole('dialog', { name: 'Edit tempo point', exact: true });
  const removeTempo = editTempo.getByRole('button', { name: 'Remove tempo point', exact: true });
  await expect(removeTempo).toHaveAttribute('title', 'Remove tempo point');
  await expect(removeTempo).toHaveText('');
  await expect(removeTempo.locator('svg')).toHaveAttribute('aria-hidden', 'true');
  await removeTempo.press('Enter');
  await expect(tempoPoint).toHaveCount(0);
  await expect(tempo).toBeFocused();

  const transition = score.getByRole('button', {
    name: 'Fade in at frame 5, 3 frames',
    exact: true,
  });
  await transition.tap();
  const transitionEditor = page.getByRole('dialog', { name: 'Edit transition', exact: true });
  const removeTransition = transitionEditor.getByRole('button', {
    name: 'Remove transition point',
    exact: true,
  });
  await expect(removeTransition).toHaveAttribute('title', 'Remove transition point');
  await expect(removeTransition.locator('svg[aria-hidden="true"]')).toBeVisible();
  await removeTransition.tap();
  await expect(transitionEditor).toBeHidden();
  await expect(transition).toHaveCount(0);
  await ruler.press('Home');

  await key.tap();
  const keyEditor = page.getByRole('dialog', { name: 'Edit Score keyframe', exact: true });
  await expect(keyEditor.getByLabel('Frame offset', { exact: true })).toHaveValue('0');
  await keyEditor.getByRole('button', { name: 'Add keyframe', exact: true }).tap();
  const edit = score.getByRole('button', { name: 'Edit keyframe at frame 0', exact: true });
  await expect(edit).toHaveAttribute('title', 'Edit keyframe at frame 0');

  await channel.tap();
  await expect(
    score.getByRole('button', { name: 'Select channel Channel 3', exact: true }),
  ).toBeVisible();

  const secondSpan = project.spans[1];
  const first = score.locator(`[data-span-id="${firstSpan.id}"]`).getByRole('button');
  const second = score.locator(`[data-span-id="${secondSpan.id}"]`).getByRole('button');
  await first.press('Enter');
  await score.getByRole('button', { name: 'Select multiple spans' }).press('Enter');
  await second.press('Enter');
  const clear = score.getByRole('button', { name: 'Clear extra spans', exact: true });
  await expect(clear).toHaveAttribute('title', 'Clear extra spans');
  await expect(clear).toHaveText('');
  await expect(clear.locator('svg[aria-hidden="true"]')).toBeVisible();
  await clear.tap();
  await expect(clear).toBeHidden();
  await expect(second).toHaveAttribute('aria-pressed', 'true');

  const controls = score.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Return to live Score', exact: true }).press('Enter');
  const play = controls.getByRole('button', { name: 'Play', exact: true });
  await play.tap();
  const send = controls.getByRole('button', { name: 'Send stay signal', exact: true });
  await expect(send).toHaveAttribute('title', 'Send stay signal');
  await expect(send).toHaveText('');
  await expect(send.locator('svg[aria-hidden="true"]')).toBeVisible();
  const size = await send.boundingBox();
  const minimum = (await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches))
    ? 44
    : 32;
  expect(size?.width).toBeGreaterThanOrEqual(minimum);
  expect(size?.height).toBeGreaterThanOrEqual(minimum);
  await send.press('Space');
  await expect(send).toBeHidden();
});

test('places an existing untimed Stage sprite at the playhead with Score closed', async ({
  page,
}) => {
  const { envelope, channelId, freeId } = scoreFixture();
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', '10');
  const inspector = page.getByRole('region', { name: 'Inspector panel', exact: true });
  await stageArtwork(page, freeId)
    .getByRole('button', { name: 'Select sprite Untimed legend' })
    .click();
  const window = page.getByRole('button', { name: 'Window', exact: true });
  await window.click();
  await page.getByRole('button', { name: 'Close Score', exact: true }).click();
  await expect(score).toBeHidden();

  const initial = authored(await exportStudio(page));
  const add = inspector.getByRole('button', { name: 'Add to Score', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await add.press('Enter');
  await expectChannelWriteAborted(page);
  const retry = page.getByRole('button', { name: 'Retry Score placement', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(add).toBeFocused();
  await expect(score).toBeHidden();
  await expect(stageArtwork(page, freeId)).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(score).toBeVisible();
  await expect(playhead).toHaveAttribute('aria-valuenow', '10');
  await expect(
    score.getByRole('button', { name: /^Untimed legend, Editing lane, frames 10 through/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  const timed = authored(await exportStudio(page));
  expect(timed.cast).toEqual(initial.cast);
  expect(timed.sprites).toEqual(initial.sprites);
  expect(timed.spans.slice(0, -1)).toEqual(initial.spans);
  const placement = timed.spans.at(-1)!;
  expect(placement).toMatchObject({
    spriteId: freeId,
    channelId,
    firstFrame: 10,
    endFrame: nextOccupiedFrame,
  });
  await expect(
    score.locator(`[data-span-id="${placement.id}"]`).getByRole('button'),
  ).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await expect(stageArtwork(page, freeId)).toBeVisible();
});

test('saves a workspace default for new still sprite spans and restores automatic lengths', async ({
  page,
}) => {
  const { envelope, parallelChannelId } = scoreFixture();
  const password = await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Score placement preferences', exact: true });
  const duration = dialog.getByRole('spinbutton', {
    name: 'New sprite duration (frames)',
    exact: true,
  });
  const save = dialog.getByRole('button', { name: 'Save preferences', exact: true });
  const openPreferences = async () => {
    await edit.press('Enter');
    await page.getByRole('menuitem', { name: 'Placement Preferences', exact: true }).press('Enter');
    await expect(duration).toBeFocused();
  };
  const stage = page.locator('.studio-stage');
  const drawRectangle = async () => {
    await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
    const tool = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
    await tool.press('Enter');
    await tool.press('Escape');
    return authored(await exportStudio(page));
  };
  const range = ({ firstFrame, endFrame }: { firstFrame: number; endFrame: number }) => [
    firstFrame,
    endFrame,
  ];

  await openPreferences();
  await expect(duration).toHaveValue('');
  await duration.fill('0');
  await save.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText(/positive whole number/);
  await expect(duration).toBeFocused();
  await duration.fill('7');
  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  const first = await drawRectangle();
  expect(range(first.spans.at(-1)!)).toEqual([0, 7]);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await openPreferences();
  await expect(duration).toHaveValue('7');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  for (let move = 0; move < 3; move++) await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '30');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: 'Rectangle', exact: true }).click();
  const channel = cast.getByRole('combobox', { name: 'Score channel', exact: true });
  await channel.selectOption(parallelChannelId);
  const place = cast.getByRole('button', { name: 'Place at Score frame', exact: true });
  await place.press('Enter');
  const placed = authored(await exportStudio(page));
  expect(range(placed.spans.at(-1)!)).toEqual([30, 37]);
  expect(placed.spans.at(-1)!.channelId).toBe(parallelChannelId);

  await openPreferences();
  await duration.fill('');
  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await ruler.press('PageUp');
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '50');
  await channel.selectOption(parallelChannelId);
  await place.press('Enter');
  const direct = authored(await exportStudio(page));
  expect(range(direct.spans.at(-1)!)).toEqual([50, 80]);
  const automatic = await drawRectangle();
  expect(range(automatic.spans.at(-1)!)).toEqual([50, automatic.scenes[0].frameCount]);
  expect(automatic.spans.slice(0, -2)).toEqual(placed.spans);
});

test('renames a Score channel without replacing its spans or animation', async ({ page }) => {
  const { envelope, channelId } = scoreFixture();
  const project = authored(envelope);
  project.tracks = [
    {
      id: randomUUID(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 2, value: 0.6 }],
    },
  ];
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const menu = page.getByRole('menu', { name: 'Score edit actions', exact: true });
  const rename = menu.getByRole('menuitem', { name: 'Rename Channel', exact: true });
  const oldChannel = score.getByRole('button', { name: `Select channel ${editing}`, exact: true });
  const newName = 'Foreground artwork';
  const newChannel = score.getByRole('button', { name: `Select channel ${newName}`, exact: true });
  const dialog = page.getByRole('dialog', { name: 'Rename Score channel', exact: true });
  const name = dialog.getByRole('textbox', { name: 'Channel name', exact: true });

  await edit.press('Enter');
  await expect(rename).toBeDisabled();
  await page.keyboard.press('Escape');
  await oldChannel.press('Enter');
  await edit.press('Enter');
  await rename.press('Enter');
  await expect(name).toBeFocused();
  await expect(name).toHaveValue(editing);
  await name.fill('   ');
  await name.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Enter a name.');
  await expect(name).toHaveAttribute('aria-invalid', 'true');
  await expect(name).toBeFocused();

  await name.fill(newName);
  await name.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(newChannel).toHaveAttribute('aria-pressed', 'true');
  await expect(
    score.getByRole('button', {
      name: `Scheduled drawing, ${newName}, frames 0 through 5`,
      exact: true,
    }),
  ).toBeVisible();
  const renamed = {
    ...initial,
    channels: initial.channels.map((channel) =>
      channel.id === channelId ? { ...channel, name: newName } : channel,
    ),
  };
  expect(authored(await exportStudio(page))).toEqual(renamed);

  await edit.press('Enter');
  await rename.press('Enter');
  await name.fill('Discard this draft');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(newChannel).toBeVisible();

  await page.getByRole('button', { name: 'Workspace fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
  await edit.click();
  await rename.click();
  await expect(name).toBeFocused();
  expect(await dialog.evaluate((element) => document.fullscreenElement?.contains(element))).toBe(
    true,
  );
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(edit).toBeFocused();
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(oldChannel).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(newChannel).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(renamed);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(newChannel).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(renamed);
});

test('moves a Score channel up and down with its spans and restores the order after reload', async ({
  page,
}) => {
  const { envelope, primaryId, parallelId } = scoreFixture();
  const project = authored(envelope);
  project.stageLayerOrder = 'score';
  project.sprites[1].transform.xPx = project.sprites[0].transform.xPx;
  const sceneId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Another scene', frameCount: 20 });
  project.channels.splice(1, 0, { id: randomUUID(), sceneId, name: 'Other scene channel' });
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const menu = page.getByRole('menu', { name: 'Score edit actions', exact: true });
  const up = menu.getByRole('menuitem', { name: 'Move Channel Up', exact: true });
  const down = menu.getByRole('menuitem', { name: 'Move Channel Down', exact: true });
  const channelButtons = score.getByRole('button', { name: /^Select channel / });
  const editingChannel = score.getByRole('button', { name: `Select channel ${editing}` });
  const overlappingForeground = page.locator('.studio-stage-artwork [data-sprite-id]').nth(1);
  const [back, other, front] = initial.channels;
  const moved = { ...initial, channels: [front, other, back] };

  await expect(channelButtons).toHaveText([parallel, editing]);
  await expect(overlappingForeground).toHaveAttribute('data-sprite-id', primaryId);
  await edit.press('Enter');
  await expect(up).toBeDisabled();
  await expect(down).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();

  await editingChannel.press('Enter');
  await edit.press('Enter');
  await expect(down).toBeDisabled();
  await up.press('Enter');
  await expect(menu).toBeHidden();
  await expect(edit).toBeFocused();
  await expect(channelButtons).toHaveText([editing, parallel]);
  await expect(editingChannel).toHaveAttribute('aria-pressed', 'true');
  await expect(overlappingForeground).toHaveAttribute('data-sprite-id', parallelId);
  expect(authored(await exportStudio(page))).toEqual(moved);

  await edit.press('Enter');
  await expect(up).toBeDisabled();
  await down.click();
  await expect(edit).toBeFocused();
  await expect(channelButtons).toHaveText([parallel, editing]);
  await expect(overlappingForeground).toHaveAttribute('data-sprite-id', primaryId);
  expect(authored(await exportStudio(page))).toEqual(initial);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(channelButtons).toHaveText([editing, parallel]);
  expect(authored(await exportStudio(page))).toEqual(moved);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(channelButtons).toHaveText([editing, parallel]);
  expect(authored(await exportStudio(page))).toEqual(moved);
});

test('drawing on Stage creates a selected Score layer at the editing playhead', async ({
  page,
}) => {
  const graph = blankGraph(title);
  graph.diagram.settings.studio = emptyStudioProject();
  const password = await openScore(page, {
    format: 'visual-nerve-studio',
    formatVersion: 1,
    graph,
  });
  const stage = page.locator('.studio-stage');
  const rectangleTool = stage.getByRole('button', { name: 'Draw rectangle', exact: true });
  await rectangleTool.click();
  const drawing = page.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  const { x, y, width, height } = (await drawing.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height * 0.25);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.65, y + height * 0.6, { steps: 6 });
  await page.mouse.up();

  const selectedArtwork = stage.locator('.studio-stage-sprite[data-selected="true"]');
  await expect(selectedArtwork).toBeVisible();
  await expect(selectedArtwork).toHaveCSS('outline-style', 'solid');
  await expect(rectangleTool).toHaveAttribute('aria-pressed', 'true');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await expect(cast.getByRole('button', { name: 'Rectangle', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const first = authored(await exportStudio(page));
  const [scene] = first.scenes;
  const [rectangle] = first.sprites;
  const [rectangleChannel] = first.channels;
  expect(first.cast).toMatchObject([{ id: rectangle.castId, content: { shape: 'rectangle' } }]);
  expect(first.spans).toMatchObject([
    {
      spriteId: rectangle.id,
      channelId: rectangleChannel.id,
      firstFrame: 0,
      endFrame: scene.frameCount,
    },
  ]);
  expect(first.channels).toEqual([
    { id: rectangleChannel.id, sceneId: scene.id, name: 'Channel 1' },
  ]);
  await expect(selectedArtwork).toHaveAttribute('data-sprite-id', rectangle.id);

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const rectangleSpan = score.locator(`[data-span-id="${first.spans[0].id}"]`).getByRole('button');
  await expect(rectangleSpan).toBeVisible();
  await expect(rectangleSpan).toHaveAttribute('aria-pressed', 'true');
  await expect(rectangleTool).toHaveAttribute('aria-pressed', 'true');
  await drawing.press('v');
  await expect(stage.getByRole('button', { name: 'Select and move', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(selectedArtwork).toHaveAttribute('data-sprite-id', rectangle.id);
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');

  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  const circleDrawing = page.getByRole('group', { name: 'Draw circle on Stage', exact: true });
  await circleDrawing.press('Enter');
  await circleDrawing.press('Escape');
  const second = authored(await exportStudio(page));
  const circle = second.sprites[1];
  const circleChannel = second.channels[1];
  expect(second.channels).toMatchObject([rectangleChannel, { sceneId: scene.id, name: 'Circle' }]);
  expect(second.spans).toMatchObject([
    first.spans[0],
    {
      spriteId: circle.id,
      channelId: circleChannel.id,
      firstFrame: 10,
      endFrame: scene.frameCount,
    },
  ]);
  const circleSpan = score.locator(`[data-span-id="${second.spans[1].id}"]`).getByRole('button');
  await expect(circleSpan).toHaveAttribute('aria-pressed', 'true');
  await expect(stageArtwork(page, circle.id)).toBeVisible();
  await ruler.press('Home');
  await expect(stageArtwork(page, circle.id)).toHaveCount(0);
  await expect(stageArtwork(page, rectangle.id)).toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(first);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(second);
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(circleSpan).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(second);

  await score.getByRole('button', { name: 'Add channel', exact: true }).click();
  const withSpare = authored(await exportStudio(page));
  const spare = withSpare.channels[2];
  const spareRow = score.locator(`[data-channel-id="${spare.id}"]`);
  const row = (await spareRow.boundingBox())!;
  await spareRow.click({
    position: { x: (5.5 * row.width) / scene.frameCount, y: row.height / 2 },
  });
  await expect(ruler).toHaveAttribute('aria-valuenow', '5');
  await expect(
    score.getByRole('button', { name: `Select channel ${spare.name}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  await drawing.click();
  const chosen = authored(await exportStudio(page));
  const third = chosen.sprites.find(({ id }) => !second.sprites.some((sprite) => sprite.id === id));
  expect(chosen.channels).toEqual(withSpare.channels);
  expect(chosen.spans[2]).toMatchObject({
    spriteId: third?.id,
    channelId: spare.id,
    firstFrame: 5,
    endFrame: scene.frameCount,
  });
});

test('draws a rectangle in the newly selected Score scene after scrubbing another scene', async ({
  page,
}) => {
  const { envelope, parallelId } = scoreFixture();
  const project = authored(envelope);
  const secondScene = { id: randomUUID(), name: 'Review', frameCount: 48 };
  const secondChannel = { id: randomUUID(), sceneId: secondScene.id, name: 'Review drawings' };
  project.scenes.push(secondScene);
  project.channels.push(secondChannel);
  await openScore(page, envelope);

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const scene = score.getByRole('combobox', { name: 'Scene to edit', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await expect(stageArtwork(page, parallelId)).toBeVisible();
  await scene.selectOption(secondScene.id);
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');

  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  const { x, y, width, height } = (await drawing.boundingBox())!;
  await page.mouse.move(x + width * 0.3, y + height * 0.25);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.55, y + height * 0.55, { steps: 4 });
  await page.mouse.up();

  const saved = authored(await exportStudio(page));
  const member = saved.cast.find(({ name }) => name === 'Rectangle')!;
  const rectangle = saved.sprites.find(({ castId }) => castId === member.id)!;
  const span = saved.spans.find(({ spriteId }) => spriteId === rectangle.id)!;
  expect(span).toMatchObject({
    channelId: secondChannel.id,
    firstFrame: 0,
    endFrame: secondScene.frameCount,
  });
  expect(saved.spans.filter(({ spriteId }) => spriteId !== rectangle.id)).toEqual(project.spans);
  await expect(scene).toHaveValue(secondScene.id);
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await expect(stageArtwork(page, rectangle.id)).toHaveAttribute('data-selected', 'true');
  await expect(score.locator(`[data-span-id="${span.id}"]`).getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('selects and moves Stage artwork at the stopped Score playhead', async ({ page }) => {
  const { envelope, parallelId } = scoreFixture();
  const project = authored(envelope);
  const animatedSpan = project.spans.find(({ spriteId }) => spriteId === parallelId)!;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: animatedSpan.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 112, yPx: 20 } },
        { id: randomUUID(), frame: 20, value: { xPx: 151, yPx: 20 } },
      ],
    },
  ];
  await openScore(page, envelope);
  const stage = page.locator('.studio-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');

  const animated = stageArtwork(page, parallelId);
  const selectAnimated = animated.getByRole('button', { name: 'Select sprite Concurrent drawing' });
  await selectAnimated.press('Enter');
  await expect(animated).toHaveAttribute('data-selected', 'true');
  await expect(
    score.locator(`[data-span-id="${animatedSpan.id}"]`).getByRole('button'),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(animated).toHaveCSS('left', '131.5px');
  await selectAnimated.press('ArrowRight');
  await expect(animated).toHaveCSS('left', '131.5px');
  const before = authored(await exportStudio(page));
  expect(before.sprites.find(({ id }) => id === parallelId)?.transform.xPx).toBe(112);
  expect(before.tracks).toEqual(project.tracks);

  await stage.getByRole('button', { name: 'Draw circle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw circle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('v');
  const drawn = authored(await exportStudio(page));
  const circle = drawn.sprites.find(
    ({ id }) => !before.sprites.some((sprite) => sprite.id === id),
  )!;
  const span = drawn.spans.find(({ spriteId }) => spriteId === circle.id)!;
  expect(span.firstFrame).toBe(10);
  const artwork = stageArtwork(page, circle.id);
  const selectCircle = artwork.getByRole('button', { name: 'Select sprite Circle', exact: true });
  await selectCircle.press('Shift+ArrowRight');
  await expect(artwork).toHaveCSS('left', `${circle.transform.xPx + 10}px`);
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await expect(score.locator(`[data-span-id="${span.id}"]`).getByRole('button')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const after = authored(await exportStudio(page));
  expect(after.sprites.find(({ id }) => id === circle.id)?.transform).toEqual({
    ...circle.transform,
    xPx: circle.transform.xPx + 10,
  });
  expect(after.spans).toEqual(drawn.spans);

  await selectCircle.hover();
  const bounds = (await selectCircle.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 24, y, { steps: 4 });
  await page.mouse.up();
  const dragged = authored(await exportStudio(page));
  const moved = dragged.sprites.find(({ id }) => id === circle.id)!;
  expect(moved.transform.xPx).toBeCloseTo(
    circle.transform.xPx + 10 + (24 * circle.transform.widthPx) / bounds.width,
    1,
  );
  expect(moved.transform.yPx).toBe(circle.transform.yPx);
  expect(dragged.spans).toEqual(drawn.spans);
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
});

test('extends and trims a Score sprite by its right grip or keyboard while preserving animation', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  const project = authored(envelope);
  const [first, next, parallel] = project.spans;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: first.id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 0, value: 0.25 },
        { id: randomUUID(), frame: 4, value: 1 },
      ],
    },
  ];
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = score.locator(`[data-span-id="${first.id}"]`);
  const button = span.getByRole('button');
  const grip = span.locator('.studio-score-grip-end');
  const preview = score.locator('.studio-score-end-preview');
  const ruler = score.getByRole('slider', { name: 'Score playhead' });
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-pressed', 'true');
  expect(
    await grip.evaluate((el) => Number(getComputedStyle(el, '::after').opacity)),
  ).toBeGreaterThan(0);
  const step = (await span.boundingBox())!.width / (first.endFrame - first.firstFrame);
  const drag = async (delta: number) => {
    await grip.hover();
    const { x, y, width, height } = (await grip.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(x + width / 2 + delta * step, y + height / 2, { steps: 4 });
  };
  const expectEnd = async (endFrame: number) => {
    await expect(button).toHaveAccessibleName(new RegExp(`frames 0 through ${endFrame - 1}$`));
    expect(authored(await exportStudio(page))).toEqual({
      ...project,
      spans: [{ ...first, endFrame }, next, parallel],
    });
  };

  await page.keyboard.down('Alt');
  await drag(10);
  await expect(preview).toHaveText('End 11 · 12 frames');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expectEnd(12);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expectEnd(6);

  await button.press('Shift+ArrowRight');
  await expectEnd(7);
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await ruler.press('ControlOrMeta+b');
  await expectEnd(11);
  await drag(-9);
  await expect(preview).toHaveText('End 4 · 5 frames');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  await expectEnd(11);
  await drag(-9);
  await page.mouse.up();
  await expectEnd(5);
  await expect(score.getByRole('alert')).toHaveCount(0);
});

test('scales selected animations across Score channels up to the nearest neighbor in one undoable drag', async ({
  page,
}) => {
  const { envelope, newCastId } = scoreFixture();
  const project = authored(envelope);
  const [short, next, long] = project.spans;
  short.castFrames = [{ frame: 3, castId: newCastId }];
  project.tracks = [short, next, long].map((span) => ({
    id: randomUUID(),
    spanId: span.id,
    property: 'opacity',
    keyframes: [
      { id: randomUUID(), frame: 0, value: 0.25, easing: 'ease-out' },
      { id: randomUUID(), frame: span === long ? 23 : 4, value: 1 },
    ],
  }));
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = (id: string) => score.locator(`[data-span-id="${id}"]`);
  const shortButton = span(short.id).getByRole('button');
  const longButton = span(long.id).getByRole('button');
  await shortButton.press('Enter');
  await longButton.press('Shift+Enter');
  await expect(shortButton).toHaveAttribute('aria-pressed', 'true');
  await expect(longButton).toHaveAttribute('aria-pressed', 'true');

  const grip = span(short.id).locator('.studio-score-grip-end');
  await grip.hover();
  const step = (await span(short.id).boundingBox())!.width / (short.endFrame - short.firstFrame);
  const { x, y, width, height } = (await grip.boundingBox())!;
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + 10 * step, y + height / 2, { steps: 4 });
  await expect(score.locator('.studio-score-end-preview')).toHaveText('End 11 · 12 frames');
  await page.mouse.up();

  await expect(shortButton).toHaveAccessibleName(/frames 0 through 11$/);
  await expect(longButton).toHaveAccessibleName(/frames 0 through 29$/);
  const expected = structuredClone(project);
  expected.spans[0].endFrame = 12;
  expected.spans[0].castFrames![0].frame = 6;
  expected.spans[2].endFrame = 30;
  expected.tracks![0].keyframes[1].frame = 9;
  expected.tracks![2].keyframes[1].frame = 29;
  expect(authored(await exportStudio(page))).toEqual(expected);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(project);
});

test('ends selected sprite spans on the playhead with one undoable edit', async ({ page }) => {
  const { envelope } = scoreFixture();
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const [short, next, long] = initial.spans;
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const multiple = score.getByRole('button', { name: 'Select multiple spans', exact: true });
  const endAtPlayhead = page.getByRole('menuitem', { name: 'Extend Sprite', exact: true });
  const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');

  for (const [control, label] of [
    [edit, 'Edit Score'],
    [multiple, 'Select multiple spans'],
  ] as const) {
    await expect(control.locator('svg[aria-hidden="true"]')).toBeVisible();
    await expect(control).toHaveAttribute('title', label);
    await expect(control).toHaveText('');
  }
  await spanButton(short.id).press('Enter');
  await expect(multiple).toHaveAttribute('aria-pressed', 'false');
  await multiple.press('Enter');
  await expect(multiple).toHaveAttribute('aria-pressed', 'true');
  await spanButton(long.id).press('Enter');
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await expect(spanButton(short.id)).toHaveAttribute('aria-pressed', 'true');
  await expect(spanButton(long.id)).toHaveAttribute('aria-pressed', 'true');
  await edit.press('Enter');
  await expect(endAtPlayhead).toHaveAttribute('aria-keyshortcuts', 'Control+B Meta+B');
  await expect(endAtPlayhead.locator('kbd')).toHaveText('Ctrl/⌘ B');
  await endAtPlayhead.press('Enter');
  await expect(edit).toBeFocused();
  await expect(spanButton(short.id)).toHaveAccessibleName(/frames 0 through 10$/);
  await expect(spanButton(long.id)).toHaveAccessibleName(/frames 0 through 10$/);
  const changed = {
    ...initial,
    spans: [{ ...short, endFrame: 11 }, next, { ...long, endFrame: 11 }],
  };
  expect(authored(await exportStudio(page))).toEqual(changed);
  await expect(stageArtwork(page, short.spriteId)).toBeVisible();
  await ruler.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', '11');
  await expect(stageArtwork(page, short.spriteId)).toHaveCount(0);

  await ruler.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', '12');
  await spanButton(long.id).press('Shift+F10');
  await endAtPlayhead.press('Enter');
  await expect(score.getByRole('alert')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(changed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('deleting the last Score placement removes the sprite and keeps its Cast source', async ({
  page,
}) => {
  const { envelope, primaryId, parallelId } = scoreFixture();
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const [first, last, parallelSpan] = initial.spans;
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');

  await spanButton(first.id).press('Enter');
  const removeSpan = score
    .getByRole('form', { name: 'Selected Score span', exact: true })
    .getByRole('button', { name: 'Remove span', exact: true });
  await expect(removeSpan.locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect(removeSpan).toHaveAttribute('title', 'Remove span');
  await expect(removeSpan).toHaveText('');
  await removeSpan.tap();
  await page
    .getByRole('dialog', { name: 'Remove span', exact: true })
    .getByRole('button', { name: 'Confirm span removal', exact: true })
    .click();
  await expect(spanButton(first.id)).toHaveCount(0);
  const withOnePlacement = { ...initial, spans: [last, parallelSpan] };
  expect(authored(await exportStudio(page))).toEqual(withOnePlacement);

  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await expect(stageArtwork(page, primaryId)).toHaveCount(0);
  await ruler.press('ArrowRight');
  await ruler.press('ArrowRight');
  await expect(stageArtwork(page, primaryId)).toBeVisible();

  await spanButton(last.id).press('Shift+F10');
  await page.getByRole('menuitem', { name: 'Delete Placement', exact: true }).press('Enter');
  await page
    .getByRole('dialog', { name: 'Remove sprite', exact: true })
    .getByRole('button', { name: 'Confirm sprite removal', exact: true })
    .click();
  await expect(spanButton(last.id)).toHaveCount(0);
  await expect(stageArtwork(page, primaryId)).toHaveCount(0);
  await expect(stageArtwork(page, parallelId)).toBeVisible();
  const removed = {
    ...initial,
    sprites: initial.sprites.filter(({ id }) => id !== primaryId),
    spans: [parallelSpan],
  };
  expect(authored(await exportStudio(page))).toEqual(removed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(withOnePlacement);
});

test('requires pointer movement before a Score span can move', async ({ page }) => {
  const { envelope, channelId } = scoreFixture();
  const project = authored(envelope);
  const [span, , concurrent] = project.spans;
  const sceneId = project.scenes[0].id;
  const destination = randomUUID();
  project.channels.push({ id: destination, sceneId, name: 'Destination lane' });
  project.channels.push(
    ...Array.from({ length: 10 }, (_, index) => ({
      id: randomUUID(),
      sceneId,
      name: `Extra lane ${index + 1}`,
    })),
  );
  await openScore(page, envelope);
  const scrollport = page.getByRole('region', { name: 'Score channels and frames', exact: true });
  const spanCell = scrollport.locator(`[data-span-id="${span.id}"]`);
  const spanButton = spanCell.getByRole('button');
  const originalLane = scrollport.locator(`[data-channel-id="${channelId}"]`);
  const destinationLane = scrollport.locator(`[data-channel-id="${destination}"]`);
  const grabSpan = async () => {
    await scrollport.evaluate((scroll) => {
      scroll.scrollTop = 0;
      scroll.scrollLeft = 0;
    });
    await spanButton.scrollIntoViewIfNeeded();
    const { x, y, width, height } = (await spanButton.boundingBox())!;
    const pointer = { x: x + width / 2, y: y + height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await page.mouse.down();
    await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
    return pointer;
  };
  // Selection can scroll Score. Put a different lane under the held pointer on purpose.
  const scrollToLaneUnderPointer = async (clientY: number, horizontalPixels: number) => {
    const scrollLeft = await scrollport.evaluate(
      (scroll, x) => scroll.scrollLeft + x,
      horizontalPixels,
    );
    await expect
      .poll(() =>
        destinationLane.evaluate(
          (lane, { clientY, scrollLeft }) => {
            const scroll = lane.closest('.studio-score-scroll')!;
            const bounds = lane.getBoundingClientRect();
            scroll.scrollTop += bounds.top + bounds.height / 2 - clientY;
            scroll.scrollLeft = scrollLeft;
            const moved = lane.getBoundingClientRect();
            return moved.top <= clientY && clientY < moved.bottom;
          },
          { clientY, scrollLeft },
        ),
      )
      .toBe(true);
  };

  await test.step('stationary selection keeps the original lane and frame range', async () => {
    const pointer = await grabSpan();
    await scrollToLaneUnderPointer(pointer.y, 20);
    await page.mouse.up();
    await expect(originalLane.locator(`[data-span-id="${span.id}"]`)).toHaveCount(1);
    expect(authored(await exportStudio(page)).spans).toEqual(project.spans);
  });

  const pixelsPerFrame = (await spanCell.boundingBox())!.width / (span.endFrame - span.firstFrame);
  await test.step('horizontal motion includes horizontal scroll and keeps the lane', async () => {
    const pointer = await grabSpan();
    await scrollToLaneUnderPointer(pointer.y, 2 * pixelsPerFrame);
    await page.mouse.move(pointer.x + 2 * pixelsPerFrame, pointer.y);
    await page.mouse.up();
    await expect(spanButton).toHaveAccessibleName(
      'Scheduled drawing, Editing lane, frames 4 through 9',
    );
  });

  await test.step('vertical motion changes lane and keeps the frame range', async () => {
    const pointer = await grabSpan();
    await scrollToLaneUnderPointer(pointer.y + 8, 20);
    await page.mouse.move(pointer.x, pointer.y + 8);
    await expect(destinationLane.locator('.studio-score-span-preview')).toHaveCount(1);
    await page.mouse.up();
    await expect(spanButton).toHaveAccessibleName(
      'Scheduled drawing, Destination lane, frames 4 through 9',
    );
  });

  await spanButton.press('ArrowUp');
  await spanButton.press('ArrowLeft');
  await expect(spanButton).toHaveAccessibleName(
    'Scheduled drawing, Editing lane, frames 3 through 8',
  );
  await page.getByRole('button', { name: 'Select multiple spans', exact: true }).tap();
  const concurrentButton = scrollport
    .locator(`[data-span-id="${concurrent.id}"]`)
    .getByRole('button');
  await concurrentButton.tap();
  await expect(concurrentButton).toHaveAttribute('aria-pressed', 'true');
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('dialog', { name: 'Remove span', exact: true })).toHaveCount(0);
  expect(authored(await exportStudio(page)).spans).toEqual([
    { ...span, firstFrame: 3, endFrame: 9 },
    ...project.spans.slice(1),
  ]);
});

test('hides and solos channels only in the editor even while a Score run is paused', async ({
  page,
}) => {
  const { envelope, primaryId, parallelId, freeId } = scoreFixture();
  const password = await openScore(page, envelope);
  const saved = await exportStudio(page);
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const primary = stageArtwork(page, primaryId);
  const concurrent = stageArtwork(page, parallelId);
  const untimed = stageArtwork(page, freeId);
  const hide = score.getByRole('button', { name: `Hide channel ${editing}`, exact: true });
  const solo = score.getByRole('button', { name: `Solo channel ${editing}`, exact: true });
  const audience = page.getByRole('button', { name: 'Preview Stage', exact: true });

  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Live frame 0', { exact: true })).toBeVisible();
  const pause = controls.getByRole('button', { name: 'Pause', exact: true });
  await expect(pause).toBeEnabled();
  await pause.click();
  await expect(controls.getByRole('status').filter({ hasText: /^Paused/ })).toBeVisible();
  const clock = controls.getByText(/^Simulation /);
  const time = await clock.textContent();
  for (const artwork of [primary, concurrent, untimed]) await expect(artwork).toBeVisible();
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await expect(solo).toHaveAttribute('aria-pressed', 'false');

  await hide.press('Enter');
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(primary).toBeHidden();
  await expect(concurrent).toBeVisible();
  await expect(untimed).toBeVisible();
  await expect(
    score.getByRole('button', { name: /^Scheduled drawing, Editing lane, frames 0 through 5$/ }),
  ).toBeVisible();

  await solo.tap();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(primary).toBeVisible();
  await expect(concurrent).toBeHidden();
  await expect(untimed).toBeHidden();

  await page.getByRole('button', { name: 'Export Stage', exact: true }).click();
  const stageExport = page.getByRole('dialog', { name: 'Export Stage', exact: true });
  await stageExport.getByRole('combobox', { name: 'Stage export format' }).selectOption('svg');
  const download = page.waitForEvent('download');
  await stageExport.getByRole('button', { name: 'Export', exact: true }).click();
  const svg = await readFile((await (await download).path())!, 'utf8');
  await expect(stageExport).toBeHidden();
  for (const fill of ['#266494', '#88433d', '#527049']) expect(svg).toContain(`fill="${fill}"`);

  await audience.click();
  await expect(audience).toHaveAttribute('aria-pressed', 'true');
  for (const artwork of [primary, concurrent, untimed]) await expect(artwork).toBeVisible();
  await audience.click();
  await expect(concurrent).toBeHidden();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');

  await solo.press('Enter');
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(hide).toHaveAttribute('aria-pressed', 'true');
  await expect(primary).toBeHidden();
  await expect(concurrent).toBeVisible();
  await expect(untimed).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await expect(clock).toHaveText(time!);
  expect(await exportStudio(page)).toEqual(saved);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(hide).toHaveAttribute('aria-pressed', 'false');
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(primary).toBeVisible();
});

test('drawing on Stage honors the selected Score cell while a different channel is soloed', async ({
  page,
}) => {
  const { envelope, channelId } = scoreFixture();
  const project = authored(envelope);
  const [{ id: sceneId, frameCount }] = project.scenes;
  const soloChannel = { id: randomUUID(), sceneId, name: 'Isolated empty lane' };
  project.channels.push(soloChannel);
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const solo = score.getByRole('button', { name: `Solo channel ${soloChannel.name}`, exact: true });
  const hidden = score.getByRole('button', { name: `Hide channel ${parallel}`, exact: true });
  await hidden.click();
  await solo.click();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');

  const channel = score.locator(`[data-channel-id="${channelId}"]`);
  const row = (await channel.boundingBox())!;
  await channel.click({
    position: { x: ((targetFrame + 0.5) * row.width) / frameCount, y: row.height / 2 },
  });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await expect(ruler).toHaveAttribute('aria-valuenow', String(targetFrame));
  await expect(
    score.getByRole('button', { name: `Select channel ${editing}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  const stage = page.locator('.studio-stage');
  await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
  const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
  await drawing.press('Enter');
  await drawing.press('Escape');
  const placed = authored(await exportStudio(page));
  const sprite = placed.sprites.find(({ name }) => name === 'Rectangle')!;
  expect(placed.channels).toEqual(project.channels);
  expect(placed.cast.at(-1)).toMatchObject({ id: sprite.castId, content: { shape: 'rectangle' } });
  expect(placed.spans).toMatchObject([
    ...project.spans,
    { spriteId: sprite.id, channelId, firstFrame: targetFrame, endFrame: nextOccupiedFrame },
  ]);
  const span = score.locator(`[data-span-id="${placed.spans.at(-1)!.id}"]`).getByRole('button');
  await expect(span).toHaveAttribute('aria-pressed', 'true');
  await expect(stageArtwork(page, sprite.id)).toBeVisible();
  await expect(solo).toHaveAttribute('aria-pressed', 'false');
  await expect(hidden).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(project);
});

for (const method of ['drawing a rectangle', 'dragging from Cast'] as const) {
  test(`does not place Stage content in a hidden solo channel when ${method}`, async ({ page }) => {
    const { envelope, channelId } = scoreFixture();
    const project = authored(envelope);
    const hiddenChannel = { id: randomUUID(), sceneId: project.scenes[0].id, name: 'Hidden lane' };
    project.channels.push(hiddenChannel);
    await openScore(page, envelope);
    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const hide = score.getByRole('button', { name: 'Hide channel Hidden lane', exact: true });
    const solo = score.getByRole('button', { name: 'Solo channel Hidden lane', exact: true });
    await hide.click();
    await solo.click();
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(solo).toHaveAttribute('aria-pressed', 'true');
    const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
    await ruler.press('PageUp');
    await expect(ruler).toHaveAttribute('aria-valuenow', '10');

    if (method === 'drawing a rectangle') {
      const stage = page.locator('.studio-stage');
      await stage.getByRole('button', { name: 'Draw rectangle', exact: true }).click();
      const drawing = stage.getByRole('group', { name: 'Draw rectangle on Stage', exact: true });
      const { x, y, width, height } = (await drawing.boundingBox())!;
      await page.mouse.move(x + width * 0.3, y + height * 0.3);
      await page.mouse.down();
      await page.mouse.move(x + width * 0.6, y + height * 0.6, { steps: 5 });
      await page.mouse.up();
      await drawing.press('Escape');
    } else {
      const member = page
        .getByRole('complementary', { name: 'Cast', exact: true })
        .getByRole('button', { name: castName, exact: true });
      await dragCastMemberToStage(page, member);
    }

    const placed = authored(await exportStudio(page));
    const sprite = placed.sprites.at(-1)!;
    expect(placed.channels).toEqual(project.channels);
    expect(placed.spans.at(-1)).toMatchObject({
      spriteId: sprite.id,
      channelId,
      firstFrame: 10,
      endFrame: nextOccupiedFrame,
    });
    await expect(hide).toHaveAttribute('aria-pressed', 'true');
    await expect(solo).toHaveAttribute('aria-pressed', 'false');
    await expect(stageArtwork(page, sprite.id)).toBeVisible();
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(project);
  });
}

test('opens the dropped Score frame on Stage so the new Cast sprite can be moved immediately', async ({
  page,
}) => {
  const { envelope, channelId, newCastId } = scoreFixture();
  authored(envelope).scenes[0].frameCount = 40;
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('ArrowRight');
  await playhead.press('ArrowRight');
  await expect(playhead).toHaveAttribute('aria-valuenow', '2');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: castName, exact: true });
  const row = score.locator(`[data-channel-id="${channelId}"]`);
  const frameCount = initial.scenes[0].frameCount;
  await dragStudioItem(page, member, row, { x: (targetFrame + 0.5) / frameCount, y: 0.5 });
  await expect(playhead).toHaveAttribute('aria-valuenow', String(targetFrame));
  const placed = authored(await exportStudio(page));
  const sprite = placed.sprites.find(({ castId }) => castId === newCastId)!;
  const span = placed.spans.find(({ spriteId }) => spriteId === sprite.id)!;
  expect(span).toMatchObject({ channelId, firstFrame: targetFrame, endFrame: nextOccupiedFrame });
  const spanButton = score.locator(`[data-span-id="${span.id}"]`).getByRole('button');
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
  const artwork = stageArtwork(page, sprite.id);
  await expect(artwork).toHaveAttribute('data-selected', 'true');
  const move = artwork.getByRole('button', { name: `Select sprite ${castName}`, exact: true });
  await move.press('Shift+ArrowRight');
  await expect(artwork).toHaveCSS('left', `${sprite.transform.xPx + 10}px`);
  const moved = authored(await exportStudio(page));
  expect(moved.sprites.find(({ id }) => id === sprite.id)?.transform).toEqual({
    ...sprite.transform,
    xPx: sprite.transform.xPx + 10,
  });
  expect(moved.spans).toEqual(placed.spans);
  expect(moved.cast).toEqual(initial.cast);
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(placed);
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('dragging a Cast member onto Stage uses the selected Score cell', async ({ page }) => {
  const { envelope, channelId, newCastId } = scoreFixture();
  const project = authored(envelope);
  const soloChannel = { id: randomUUID(), sceneId: project.scenes[0].id, name: 'Isolated lane' };
  project.channels.push(soloChannel);
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const solo = score.getByRole('button', { name: `Solo channel ${soloChannel.name}`, exact: true });
  await solo.click();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const channel = score.locator(`[data-channel-id="${channelId}"]`);
  const row = (await channel.boundingBox())!;
  const [{ frameCount }] = initial.scenes;
  await channel.click({
    position: { x: ((targetFrame + 0.5) * row.width) / frameCount, y: row.height / 2 },
  });
  await expect(ruler).toHaveAttribute('aria-valuenow', String(targetFrame));
  await expect(
    score.getByRole('button', { name: `Select channel ${editing}`, exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  const member = page
    .getByRole('complementary', { name: 'Cast', exact: true })
    .getByRole('button', { name: castName, exact: true });
  const spanButton = score.getByRole('button', {
    name: `${castName}, ${editing}, frames ${targetFrame} through ${nextOccupiedFrame - 1}`,
    exact: true,
  });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await dragCastMemberToStage(page, member);
  await expectChannelWriteAborted(page);
  const retry = page.getByRole('button', { name: 'Retry Cast placement', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(spanButton).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(initial);
  await ruler.press('End');
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', String(targetFrame));
  await expect(spanButton).toHaveAttribute('aria-pressed', 'true');
  const placed = authored(await exportStudio(page));
  const sprite = placed.sprites.find(({ castId }) => castId === newCastId)!;
  expect(placed.cast).toEqual(initial.cast);
  expect(placed.channels).toEqual(initial.channels);
  expect(placed.spans).toMatchObject([
    ...initial.spans,
    { spriteId: sprite.id, channelId, firstFrame: targetFrame, endFrame: nextOccupiedFrame },
  ]);
  await expect(stageArtwork(page, sprite.id)).toBeVisible();
  await expect(solo).toHaveAttribute('aria-pressed', 'false');

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(spanButton).toHaveCount(0);
  await expect(stageArtwork(page, sprite.id)).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('places a Cast member at a scrubbed Score frame by keyboard and touch', async ({ page }) => {
  const { envelope, channelId, parallelChannelId, newCastId } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('Home');
  await ruler.press('PageUp');
  for (let frame = 10; frame > targetFrame; frame--) await ruler.press('ArrowLeft');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(targetFrame));

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: castName, exact: true });
  await member.press('Enter');
  const placeUntimed = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  const retry = page.getByRole('button', { name: 'Retry Cast placement', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await placeUntimed.press('Enter');
  await expectChannelWriteAborted(page);
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(placeUntimed).toBeDisabled();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Cancel Cast placement', exact: true }).press('Enter');
  await expect(retry).toBeHidden();
  await expect(placeUntimed).toBeEnabled();
  await placeUntimed.press('Enter');
  await expect(
    page.getByRole('button', { name: `Select sprite ${castName}`, exact: true }),
  ).toBeVisible();
  const plain = authored(await exportStudio(page));
  const [untimed] = plain.sprites.filter(({ castId }) => castId === newCastId);
  expect(plain.sprites).toHaveLength(initial.sprites.length + 1);
  expect(untimed).toBeDefined();
  expect(plain.spans).toEqual(initial.spans);
  await expect(stageArtwork(page, untimed.id)).toBeVisible();

  const placement = cast.getByRole('group', { name: 'Score placement', exact: true });
  await expect(
    placement.getByText(`${sceneName} · Frame ${targetFrame}`, { exact: true }),
  ).toBeVisible();
  const channel = placement.getByRole('combobox', { name: 'Score channel', exact: true });
  const place = placement.getByRole('button', { name: 'Place at Score frame', exact: true });
  await expect(channel).toHaveValue('');
  await channel.selectOption(parallelChannelId);
  await place.press('Enter');
  await expect(cast.getByRole('alert')).toContainText(`Score frame ${targetFrame} is occupied`);
  expect(authored(await exportStudio(page))).toEqual(plain);

  await channel.selectOption('');
  const spanButton = score.getByRole('button', {
    name: `${castName}, ${editing}, frames ${targetFrame} through ${nextOccupiedFrame - 1}`,
    exact: true,
  });
  await place.press('Enter');
  await expect(spanButton).toBeVisible();
  const keyboard = authored(await exportStudio(page));
  const keyboardSpan = keyboard.spans.find(
    ({ id }) => !plain.spans.some((span) => span.id === id),
  )!;
  expect(keyboard.spans).toHaveLength(plain.spans.length + 1);
  expect(keyboardSpan).toMatchObject({
    channelId,
    firstFrame: targetFrame,
    endFrame: nextOccupiedFrame,
  });
  expect(keyboard.sprites).toContainEqual(
    expect.objectContaining({ id: keyboardSpan.spriteId, castId: newCastId }),
  );
  await expect(stageArtwork(page, keyboardSpan.spriteId)).toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(spanButton).toHaveCount(0);
  await expect(stageArtwork(page, keyboardSpan.spriteId)).toHaveCount(0);
  await expect(stageArtwork(page, untimed.id)).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(plain);

  await member.tap();
  await channel.selectOption(channelId);
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await place.tap();
  await expectChannelWriteAborted(page);
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(spanButton).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(plain);
  await ruler.press('End');
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', String(targetFrame));
  await expect(spanButton).toBeVisible();
  const touched = authored(await exportStudio(page));
  const [touchSpan] = touched.spans.filter(({ id }) => !plain.spans.some((span) => span.id === id));
  expect(touchSpan).toMatchObject({
    channelId,
    firstFrame: targetFrame,
    endFrame: nextOccupiedFrame,
  });
  expect(touched.sprites).toHaveLength(plain.sprites.length + 1);

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(spanButton).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(touched);
});

test('creates the first Score layer from Cast by keyboard', async ({ page }) => {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const castId = randomUUID();
  project.cast.push({ id: castId, name: castName, content: { kind: 'shape', shape: 'rectangle' } });
  graph.diagram.settings.studio = project;
  await openScore(page, { format: 'visual-nerve-studio', formatVersion: 1, graph });
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: castName, exact: true }).press('Enter');
  const place = cast.getByRole('button', { name: 'Place at Score frame', exact: true });
  await expect(place).toHaveAccessibleDescription('New scene · Frame 0 · New channel');
  await place.press('Enter');
  await expect(place).toHaveAccessibleDescription('Scene 1 · Frame 0');
  await expect(place).toBeFocused();

  const saved = authored(await exportStudio(page));
  expect(saved.cast).toEqual(project.cast);
  expect(saved.scenes).toHaveLength(1);
  expect(saved.channels).toHaveLength(1);
  expect(saved.sprites).toMatchObject([{ castId }]);
  expect(saved.spans).toMatchObject([
    {
      spriteId: saved.sprites[0].id,
      channelId: saved.channels[0].id,
      firstFrame: 0,
      endFrame: saved.scenes[0].frameCount,
    },
  ]);
});

test('requires a new Cast placement after another tab changes its original', async ({
  context,
  page,
}) => {
  const { envelope, newCastId } = scoreFixture();
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: castName, exact: true }).press('Enter');
  const place = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await place.press('Enter');
  await expectChannelWriteAborted(page);
  const retry = page.getByRole('button', { name: 'Retry Cast placement', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    const otherCast = sibling.getByRole('complementary', { name: 'Cast', exact: true });
    await otherCast.getByRole('button', { name: castName, exact: true }).press('Enter');
    await otherCast.getByRole('button', { name: 'Edit content', exact: true }).press('Enter');
    const editor = sibling.getByRole('form', { name: 'Cast content', exact: true });
    await editor.getByRole('combobox', { name: 'Fill', exact: true }).selectOption('solid');
    await editor.getByLabel('Fill value', { exact: true }).fill('#336699');
    const save = editor.getByRole('button', { name: 'Save content', exact: true });
    await save.press('Enter');
    await expect(save).toBeDisabled();
    await expect(editor.getByRole('alert')).toHaveCount(0);
    const updated = authored(await exportStudio(sibling));
    expect(updated.cast.find(({ id }) => id === newCastId)?.content).toMatchObject({
      style: { fill: '#336699' },
    });
    expect(updated.sprites).toEqual(initial.sprites);

    await page.bringToFront();
    await retry.press('Enter');
    await expect(retry).toBeHidden();
    await expect(cast.getByRole('alert')).toContainText('This Cast original changed');
    expect(authored(await exportStudio(page))).toEqual(updated);
    await place.press('Enter');
    await expect(
      page.getByRole('button', { name: `Select sprite ${castName}`, exact: true }),
    ).toBeVisible();
    const placed = authored(await exportStudio(page));
    expect(placed.cast).toEqual(updated.cast);
    expect(placed.sprites).toEqual([
      ...updated.sprites,
      expect.objectContaining({ castId: newCastId }),
    ]);
    expect(placed.spans).toEqual(updated.spans);
  } finally {
    await sibling.close();
  }
});

test('copies animated Score sprites as one undoable paste while retaining shared Cast', async ({
  page,
}) => {
  const { envelope, primaryId, parallelId } = scoreFixture();
  const fixture = authored(envelope);
  const [primary, , concurrent] = fixture.spans;
  concurrent.firstFrame = 2;
  fixture.tracks = [
    {
      id: randomUUID(),
      spanId: primary.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 42, yPx: 34 }, easing: 'ease-in' },
        { id: randomUUID(), frame: 4, value: { xPx: 120, yPx: 52 } },
      ],
    },
    {
      id: randomUUID(),
      spanId: primary.id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 0, value: 0.4 },
        { id: randomUUID(), frame: 4, value: 0.7 },
      ],
    },
  ];
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');
  const channel = score.getByRole('button', { name: `Select channel ${parallel}`, exact: true });
  const command = process.platform === 'darwin' ? 'Meta' : 'Control';

  await spanButton(primary.id).press('Enter');
  await score.getByRole('button', { name: 'Select multiple spans', exact: true }).press('Enter');
  await spanButton(concurrent.id).press('Enter');
  await expect(spanButton(primary.id)).toHaveAttribute('aria-pressed', 'true');
  await expect(spanButton(concurrent.id)).toHaveAttribute('aria-pressed', 'true');
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  await edit.press('Enter');
  const menu = page.getByRole('menu', { name: 'Score edit actions', exact: true });
  await expect(menu.getByRole('menuitem', { name: 'Copy Sprites', exact: true })).toBeEnabled();
  await expect(menu.getByRole('menuitem', { name: 'Paste Sprites', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(edit).toBeFocused();
  await spanButton(concurrent.id).press(`${command}+c`);
  await expect(
    score.getByRole('status').filter({ hasText: /^Copied 2 sprite spans\.$/ }),
  ).toBeVisible();

  await channel.press('Enter');
  await expect(channel).toHaveAttribute('aria-pressed', 'true');
  await ruler.press('Home');
  await ruler.press('PageUp');
  await ruler.press('PageUp');
  await ruler.press('ArrowLeft');
  await ruler.press('ArrowLeft');
  await expect(ruler).toHaveAttribute('aria-valuenow', '18');
  await ruler.press(`${command}+v`);
  // The first span fits its lane. The later span overlaps the concurrent drawing.
  await expect(score.getByRole('alert')).toContainText(parallel);
  await expect(ruler).toBeFocused();
  expect(authored(await exportStudio(page))).toEqual(initial);

  await ruler.press('Home');
  for (let frame = 0; frame < 30; frame += 10) await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '30');
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await ruler.press(`${command}+v`);
  await expectChannelWriteAborted(page);
  const retryPaste = score.getByRole('button', { name: 'Retry sprite paste', exact: true });
  await expect(retryPaste).toBeVisible({ timeout: 3500 });
  expect(authored(await exportStudio(page))).toEqual(initial);
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '40');
  await retryPaste.press('Enter');
  await expect(
    score.getByRole('status').filter({ hasText: /^Pasted 2 sprite spans\.$/ }),
  ).toBeVisible();
  await expect(ruler).toHaveAttribute('aria-valuenow', '30');
  const focusedSpan = score.locator('[data-span-id] > button:focus');
  await expect(focusedSpan).toHaveAttribute('aria-pressed', 'true');
  const focusedId = await focusedSpan.evaluate(
    (button) => button.closest<HTMLElement>('[data-span-id]')?.dataset.spanId,
  );
  const copied = authored(await exportStudio(page));
  expect(copied.cast).toEqual(initial.cast);
  expect(copied.channels).toEqual(initial.channels);
  expect(copied.sprites).toHaveLength(initial.sprites.length + 2);
  expect(copied.spans).toHaveLength(initial.spans.length + 2);

  const clones = copied.sprites.filter(
    ({ id }) => !initial.sprites.some((sprite) => sprite.id === id),
  );
  const sameCast = (sourceId: string) => {
    const original = initial.sprites.find(({ id }) => id === sourceId)!;
    return clones.find(({ castId }) => castId === original.castId)!;
  };
  const primaryCopy = sameCast(primaryId);
  const concurrentCopy = sameCast(parallelId);
  const spanOf = (spriteId: string) => copied.spans.find((span) => span.spriteId === spriteId)!;
  const primarySpan = spanOf(primaryCopy.id);
  const concurrentSpan = spanOf(concurrentCopy.id);
  expect([primarySpan.id, concurrentSpan.id]).toContain(focusedId);
  for (const [source, pasted] of [
    [primary, primarySpan],
    [concurrent, concurrentSpan],
  ]) {
    expect(initial.spans.some(({ id }) => id === pasted.id)).toBe(false);
    expect(pasted).toMatchObject({
      channelId: source.channelId,
      firstFrame: source.firstFrame + 30,
      endFrame: source.endFrame + 30,
    });
    await expect(spanButton(pasted.id)).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(spanButton(primary.id)).toHaveAttribute('aria-pressed', 'false');
  await expect(spanButton(concurrent.id)).toHaveAttribute('aria-pressed', 'false');

  const tracks = copied.tracks?.filter(({ spanId }) => spanId === primarySpan.id);
  expect(copied.tracks).toHaveLength(4);
  expect(tracks).toHaveLength(2);
  for (const source of initial.tracks!) {
    const copy = tracks?.find(({ property }) => property === source.property)!;
    expect(copy.id).not.toBe(source.id);
    expect(copy.keyframes.map(({ id, ...keyframe }) => keyframe)).toEqual(
      source.keyframes.map(({ id, ...keyframe }) => keyframe),
    );
    for (const { id } of copy.keyframes)
      expect(source.keyframes.some((keyframe) => keyframe.id === id)).toBe(false);
  }

  const timeline = score.getByRole('region', { name: 'Score channels and frames', exact: true });
  await expect
    .poll(() =>
      timeline.evaluate((port) => {
        const ruler = port.querySelector('.studio-score-ruler')!.getBoundingClientRect();
        const rows = [...port.querySelectorAll('.studio-score-row:has([data-channel-id])')];
        const channelHeight = rows.reduce(
          (height, row) => height + row.getBoundingClientRect().height,
          0,
        );
        return port.clientHeight - Math.ceil(ruler.height + channelHeight);
      }),
    )
    .toBeGreaterThanOrEqual(0);

  const artwork = stageArtwork(page, primaryCopy.id);
  await expect(artwork).toHaveCSS('left', '42px');
  await expect(artwork).toHaveCSS('opacity', '0.4');
  for (let frame = 30; frame < 34; frame++) await ruler.press('ArrowRight');
  await expect(ruler).toHaveAttribute('aria-valuenow', '34');
  await expect(artwork).toHaveCSS('left', '120px');
  await expect(artwork).toHaveCSS('top', '52px');
  await expect(artwork).toHaveCSS('opacity', '0.7');
  await expect(stageArtwork(page, concurrentCopy.id)).toBeVisible();

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(spanButton(primarySpan.id)).toHaveCount(0);
  await expect(spanButton(concurrentSpan.id)).toHaveCount(0);
  await expect(artwork).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(initial);

  const lane = score.locator(`[data-channel-id="${concurrent.channelId}"]`);
  const rightClickFrame = async (frame: number) => {
    const position = await lane.evaluate(
      (track, { frame, frameCount }) => {
        const scrollport = track.closest<HTMLElement>('.studio-score-scroll')!;
        const bounds = track.getBoundingClientRect();
        const viewport = scrollport.getBoundingClientRect();
        const rulerHeight = scrollport
          .querySelector('.studio-score-ruler')!
          .getBoundingClientRect().height;
        const x = ((frame + 0.5) * bounds.width) / frameCount;
        const y = bounds.height / 2;
        // Reveal the actual cell below the sticky ruler before sending the pointer input.
        scrollport.scrollBy(
          bounds.left + x - (viewport.left + scrollport.clientWidth / 2),
          bounds.top + y - (viewport.top + (scrollport.clientHeight + rulerHeight) / 2),
        );
        return { x, y };
      },
      { frame, frameCount: initial.scenes[0].frameCount },
    );
    await lane.click({ button: 'right', position });
  };
  await rightClickFrame(40);
  await page
    .getByRole('menu', { name: 'Score cell actions', exact: true })
    .getByRole('menuitem', { name: 'Paste Sprites', exact: true })
    .click();
  await expect(ruler).toHaveAttribute('aria-valuenow', '40');
  for (const [name, lane, start, end] of [
    ['Scheduled drawing', editing, 40, 45],
    ['Concurrent drawing', parallel, 42, 63],
  ]) {
    const pasted = score.getByRole('button', {
      name: `${name}, ${lane}, frames ${start} through ${end}`,
      exact: true,
    });
    await expect(pasted).toHaveAttribute('aria-pressed', 'true');
  }

  const source = spanButton(primary.id);
  await source.click({ button: 'right' });
  const sourceMenu = page.getByRole('menu', { name: 'Score span actions', exact: true });
  await expect(sourceMenu.getByRole('menuitem', { name: 'Script', exact: true })).toBeFocused();
  await page.keyboard.press(`${command}+c`);
  await expect(sourceMenu).toBeHidden();
  await expect(source).toBeFocused();
  await expect(
    score.getByRole('status').filter({ hasText: /^Copied one sprite span\.$/ }),
  ).toBeVisible();

  await rightClickFrame(66);
  const targetMenu = page.getByRole('menu', { name: 'Score cell actions', exact: true });
  await expect(targetMenu).toBeVisible();
  await page.keyboard.press(`${command}+v`);
  await expect(targetMenu).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', '66');
  await expect(
    score.getByRole('button', {
      name: `Scheduled drawing, ${parallel}, frames 66 through 71`,
      exact: true,
    }),
  ).toBeFocused();
});

test('reverses a pasted Score sequence and preserves the source and copied identities', async ({
  page,
}) => {
  const { envelope, primaryId } = scoreFixture();
  const fixture = authored(envelope);
  const [originalSpan] = fixture.spans;
  fixture.tracks = [
    {
      id: randomUUID(),
      spanId: originalSpan.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 1, value: { xPx: 40, yPx: 32 }, easing: 'ease-in' },
        { id: randomUUID(), frame: 4, value: { xPx: 130, yPx: 77 } },
      ],
    },
    {
      id: randomUUID(),
      spanId: originalSpan.id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 1, value: 0.2, easing: 'ease-out' },
        { id: randomUUID(), frame: 4, value: 0.56 },
      ],
    },
  ];
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const edit = score.getByRole('button', { name: 'Edit Score', exact: true });
  const editMenu = page.getByRole('menu', { name: 'Score edit actions', exact: true });
  const spanButton = (id: string) => score.locator(`[data-span-id="${id}"]`).getByRole('button');
  const editAction = async (name: string) => {
    await edit.press('Enter');
    await editMenu.getByRole('menuitem', { name, exact: true }).press('Enter');
  };
  const seek = async (frame: number) => {
    await ruler.press('Home');
    for (let next = 10; next <= frame; next += 10) await ruler.press('PageUp');
    for (let remainder = frame % 10; remainder > 0; remainder--) await ruler.press('ArrowRight');
    await expect(ruler).toHaveAttribute('aria-valuenow', String(frame));
  };
  const expectSample = async (id: string, x: number, y: number, opacity: number) => {
    const artwork = stageArtwork(page, id);
    await expect(artwork).toHaveCSS('left', `${x}px`);
    await expect(artwork).toHaveCSS('top', `${y}px`);
    await expect(artwork).toHaveCSS('opacity', String(opacity));
  };

  await spanButton(originalSpan.id).press('Enter');
  await editAction('Copy Sprites');
  await expect(
    score.getByRole('status').filter({ hasText: 'Copied one sprite span.' }),
  ).toBeVisible();
  await seek(30);
  await editAction('Paste Sprites');
  await expect(
    score.getByRole('status').filter({ hasText: 'Pasted one sprite span.' }),
  ).toBeVisible();
  const pasted = authored(await exportStudio(page));
  const copiedSpan = pasted.spans.find(({ id }) => !initial.spans.some((span) => span.id === id))!;
  expect(copiedSpan.spriteId).not.toBe(primaryId);
  expect(copiedSpan).toMatchObject({
    channelId: originalSpan.channelId,
    firstFrame: 30,
    endFrame: 36,
  });
  const copiedTracks = pasted.tracks!.filter(({ spanId }) => spanId === copiedSpan.id);
  expect(copiedTracks).toHaveLength(2);
  for (const track of copiedTracks) {
    const source = initial.tracks!.find(({ property }) => property === track.property)!;
    expect(track.id).not.toBe(source.id);
    for (const { id } of track.keyframes)
      expect(source.keyframes.some((keyframe) => keyframe.id === id)).toBe(false);
  }

  await expectSample(copiedSpan.spriteId, 20, 20, 1);
  await seek(32);
  await expectSample(copiedSpan.spriteId, 50, 37, 0.4);
  await seek(35);
  await expectSample(copiedSpan.spriteId, 130, 77, 0.56);

  const pastedButton = spanButton(copiedSpan.id);
  await pastedButton.press('Shift+F10');
  const spanMenu = page.getByRole('menu', { name: 'Score span actions', exact: true });
  await expect(
    spanMenu.getByRole('menuitem', { name: 'Reverse Sequence', exact: true }),
  ).toBeEnabled();
  await page.keyboard.press('Escape');
  await expect(pastedButton).toBeFocused();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await editAction('Reverse Sequence');
  await expectChannelWriteAborted(page);
  const retryReverse = score.getByRole('button', { name: 'Retry sequence reversal', exact: true });
  await expect(retryReverse).toBeVisible({ timeout: 3500 });
  expect(authored(await exportStudio(page))).toEqual(pasted);
  await expect(pastedButton).toHaveAttribute('aria-pressed', 'true');
  await retryReverse.press('Enter');
  await expect(
    score.getByRole('status').filter({ hasText: 'Reversed the Score sequence.' }),
  ).toBeVisible();
  await expect(pastedButton).toHaveAttribute('aria-pressed', 'true');

  await expectSample(copiedSpan.spriteId, 20, 20, 1);
  await seek(33);
  await expectSample(copiedSpan.spriteId, 50, 37, 0.4);
  await seek(30);
  await expectSample(copiedSpan.spriteId, 130, 77, 0.56);
  await seek(2);
  await expectSample(primaryId, 50, 37, 0.4);

  const reversed = authored(await exportStudio(page));
  expect(reversed.cast).toEqual(pasted.cast);
  expect(reversed.sprites).toEqual(pasted.sprites);
  expect(reversed.spans).toEqual(pasted.spans);
  expect(reversed.tracks!.filter(({ spanId }) => spanId === originalSpan.id)).toEqual(
    initial.tracks,
  );
  for (const track of copiedTracks) {
    const next = reversed.tracks!.find(({ id }) => id === track.id)!;
    expect(next).toMatchObject({ spanId: copiedSpan.id, reversedSampling: true });
    expect(next.keyframes.map(({ id, frame }) => [id, frame])).toEqual(
      track.keyframes.map(({ id, frame }) => [
        id,
        copiedSpan.endFrame - copiedSpan.firstFrame - 1 - frame,
      ]),
    );
  }

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(pasted);
  await seek(30);
  await expectSample(copiedSpan.spriteId, 20, 20, 1);
  await seek(35);
  await expectSample(copiedSpan.spriteId, 130, 77, 0.56);
});

async function frameEditor(page: Page, kind: string) {
  const score = page.getByRole('region', { name: 'Score', exact: true });
  await score.getByRole('button', { name: 'Edit Score', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Edit Frames…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Edit Score frames', exact: true });
  await dialog.getByRole('combobox', { name: 'Frame action', exact: true }).selectOption(kind);
  return dialog;
}

test('copies a frame interval including effects, splices it into a tween and undoes the entire paste after a failed save', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  const project = authored(envelope);
  const sceneId = project.scenes[0].id;
  const marker = randomUUID();
  project.markers = [{ id: marker, sceneId, name: 'Dawn', frame: 2 }];
  project.cues!.push({
    id: randomUUID(),
    sceneId,
    frame: 3,
    action: { kind: 'goto', markerId: marker },
  });
  project.tempoPoints = [{ id: randomUUID(), sceneId, frame: 1, rate: 2 }];
  project.transitionPoints = [
    { id: randomUUID(), sceneId, frame: 2, durationFrames: 2, kind: 'fadeIn' },
  ];
  project.tracks = [
    {
      id: randomUUID(),
      spanId: project.spans[2].id,
      property: 'opacity',
      keyframes: [
        { id: randomUUID(), frame: 0, value: 0 },
        { id: randomUUID(), frame: 20, value: 1 },
      ],
    },
  ];
  const password = await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const copy = await frameEditor(page, 'copy');
  await copy.getByLabel('First frame', { exact: true }).fill('1');
  await copy.getByLabel('Last frame', { exact: true }).fill('4');
  await copy.getByRole('button', { name: 'Copy Frames', exact: true }).click();
  await expect(copy).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(initial);
  const paste = await frameEditor(page, 'paste');
  await paste.getByLabel('Paste at frame', { exact: true }).fill('10');
  const save = paste.getByRole('button', { name: 'Paste Frames', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await save.click();
  await expectChannelWriteAborted(page);
  await expect(paste.getByRole('alert')).toBeVisible();
  await expect(paste.getByLabel('Paste at frame', { exact: true })).toHaveValue('10');
  await save.click();
  await expect(paste).toBeHidden();
  const result = authored(await exportStudio(page));
  expect(result.scenes[0].frameCount).toBe(904);
  expect(
    result.spans
      .filter((s) => s.spriteId === initial.spans[2].spriteId)
      .map((s) => [s.firstFrame, s.endFrame]),
  ).toEqual([
    [0, 10],
    [14, 28],
  ]);
  expect(result.spans).toHaveLength(6);
  expect(result.tracks).toHaveLength(3);
  expect(result.markers![1]).toMatchObject({ name: 'Dawn (2)', frame: 11 });
  expect(result.cues!.at(-1)).toMatchObject({
    frame: 12,
    action: { markerId: result.markers![1].id },
  });
  expect(result.tempoPoints![1].frame).toBe(10);
  expect(result.transitionPoints![1].frame).toBe(11);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(result);
});

test('inserts whole Score frames, cuts a row without closing the gap and pastes it onto another channel', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const insert = await frameEditor(page, 'insert');
  await insert.getByLabel('After frame', { exact: true }).fill('2');
  await insert.getByLabel('Number of frames', { exact: true }).fill('3');
  await insert.getByRole('button', { name: 'Insert Frames', exact: true }).click();
  await expect(insert).toBeHidden();
  const inserted = authored(await exportStudio(page));
  expect(inserted.scenes[0].frameCount).toBe(903);
  expect(inserted.spans.map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [0, 9],
    [15, 21],
    [0, 27],
  ]);
  const cut = await frameEditor(page, 'cut');
  await cut.getByRole('combobox', { name: 'Frame scope', exact: true }).selectOption('rows');
  await cut
    .getByRole('combobox', { name: 'First row', exact: true })
    .selectOption({ label: editing });
  await cut
    .getByRole('combobox', { name: 'Last row', exact: true })
    .selectOption({ label: editing });
  await cut.getByLabel('First frame', { exact: true }).fill('0');
  await cut.getByLabel('Last frame', { exact: true }).fill('8');
  await cut.getByLabel('Shift later frames', { exact: true }).uncheck();
  await cut.getByRole('button', { name: 'Cut Frames', exact: true }).click();
  await expect(cut).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual({
    ...inserted,
    spans: inserted.spans.slice(1),
  });
  const paste = await frameEditor(page, 'paste');
  await paste
    .getByRole('combobox', { name: 'First destination channel', exact: true })
    .selectOption({ label: parallel });
  await paste.getByLabel('Paste at frame', { exact: true }).fill('30');
  await paste.getByLabel('Shift later frames', { exact: true }).uncheck();
  await paste.getByRole('button', { name: 'Paste Frames', exact: true }).click();
  await expect(paste).toBeHidden();
  const pasted = authored(await exportStudio(page));
  expect(pasted.spans[2]).toMatchObject({
    channelId: initial.channels[0].id,
    firstFrame: 30,
    endFrame: 39,
  });
  expect(pasted.cues).toEqual(initial.cues);
  const remove = await frameEditor(page, 'delete');
  await remove.getByLabel('First frame', { exact: true }).fill('30');
  await remove.getByLabel('Last frame', { exact: true }).fill('38');
  await remove.getByRole('button', { name: 'Delete Frames', exact: true }).click();
  await expect(remove).toBeHidden();
  const deleted = authored(await exportStudio(page));
  expect(deleted.scenes[0].frameCount).toBe(894);
  expect(deleted.spans).toEqual(inserted.spans.slice(1));
  expect(deleted.sprites).toEqual(initial.sprites);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(pasted);
});

test('fits a pasted Score selection into the gap and refuses to overwrite an occupied start', async ({
  page,
}) => {
  const { envelope, channelId } = scoreFixture();
  await openScore(page, envelope);
  const initial = authored(await exportStudio(page));
  const copy = await frameEditor(page, 'copy');
  const box = (name: string) => copy.getByRole('combobox', { name, exact: true });
  await box('Frame scope').selectOption('rows');
  await box('First row').selectOption({ label: parallel });
  await box('Last row').selectOption({ label: parallel });
  await copy.getByLabel('First frame', { exact: true }).fill('0');
  await copy.getByLabel('Last frame', { exact: true }).fill('11');
  await copy.getByRole('button', { name: 'Copy Frames', exact: true }).click();
  await expect(copy).toBeHidden();
  const paste = await frameEditor(page, 'paste');
  await box('First destination channel').selectOption({ label: editing });
  const first = paste.getByLabel('Paste at frame', { exact: true });
  await first.fill('3');
  await paste.getByLabel('Shift later frames', { exact: true }).uncheck();
  await paste.getByLabel('Fit empty frames only', { exact: true }).check();
  const submit = paste.getByRole('button', { name: 'Paste Frames', exact: true });
  await submit.click();
  await expect(paste.getByRole('alert')).toContainText('empty start frame');
  await first.fill('7');
  await submit.click();
  await expect(paste).toBeHidden();
  await expect(page.getByText('Pasted 5 frames.', { exact: true })).toBeVisible();
  const result = authored(await exportStudio(page));
  expect(result.scenes).toEqual(initial.scenes);
  expect(result.spans.slice(0, -1)).toEqual(initial.spans);
  expect(result.spans.at(-1)).toMatchObject({ channelId, firstFrame: 7, endFrame: 12 });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(initial);
});

test('selects whole frames on a scrolled Score ruler and a rectangle across sprite channels', async ({
  page,
}) => {
  const { envelope } = scoreFixture();
  await openScore(page, envelope);
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  const port = score.getByRole('region', { name: 'Score channels and frames', exact: true });
  const rows = port.locator('[data-channel-id]');
  await expect(rows).toHaveCount(2);
  const getRange = async () => {
    const r = (await ruler.boundingBox())!;
    const step = r.width / 900;
    const rect = (await port.boundingBox())!;
    const first = Math.floor((rect.x + rect.width * 0.49 - r.x) / step);
    const x = r.x + (first + 0.5) * step;
    return { first, x, lastX: x + 4 * step, y: r.y + r.height / 2 };
  };
  await port.scrollIntoViewIfNeeded();
  await port.evaluate((el) => {
    el.scrollLeft = el.scrollWidth / 2;
  });
  const range = await getRange();
  expect(range.first).toBeGreaterThan(300);
  await page.mouse.click(range.x, range.y);
  await page.mouse.down({ clickCount: 2 });
  await page.mouse.move(range.lastX, range.y, { steps: 4 });
  await page.mouse.up({ clickCount: 2 });
  const dialog = page.getByRole('dialog', { name: 'Edit Score frames', exact: true });
  await expect(dialog.getByRole('combobox', { name: 'Frame scope', exact: true })).toHaveValue(
    'whole',
  );
  await expect(dialog.getByLabel('First frame', { exact: true })).toHaveValue(String(range.first));
  await expect(dialog.getByLabel('Last frame', { exact: true })).toHaveValue(
    String(range.first + 4),
  );
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await port.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  const area = await getRange();
  const a = (await rows.first().boundingBox())!;
  const b = (await rows.last().boundingBox())!;
  await page.keyboard.down('Shift');
  await page.mouse.move(area.lastX, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(area.x, a.y + a.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(dialog.getByRole('combobox', { name: 'Frame scope', exact: true })).toHaveValue(
    'rows',
  );
  await expect(
    dialog.getByRole('combobox', { name: 'First row', exact: true }).locator('option:checked'),
  ).toHaveText(parallel);
  await expect(
    dialog.getByRole('combobox', { name: 'Last row', exact: true }).locator('option:checked'),
  ).toHaveText(editing);
  await expect(dialog.getByLabel('First frame', { exact: true })).toHaveValue(String(area.first));
  await expect(dialog.getByLabel('Last frame', { exact: true })).toHaveValue(
    String(area.first + 4),
  );
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await ruler.press('Enter');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ruler).toBeFocused();
});

test.describe('Two Score windows', () => {
  test.use({ hasTouch: false, viewport: { width: 1680, height: 1100 } });

  async function windows(page: Page) {
    const input = scoreFixture();
    const project = authored(input.envelope);
    project.markers = [
      { id: randomUUID(), name: 'Destination', frame: 73, sceneId: project.scenes[0].id },
    ];
    await openScore(page, input.envelope);
    const first = page.getByRole('region', { name: 'Score panel', exact: true });
    const second = page.getByRole('region', { name: 'Score 2 panel', exact: true });
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'New Score Window', exact: true }).click();
    await expect(second).toBeVisible();
    const left = first.locator('.studio-score-scroll');
    const right = second.locator('.studio-score-scroll');
    const source = first.getByRole('combobox', { name: 'Score zoom', exact: true });
    await second.getByRole('combobox', { name: 'Score zoom', exact: true }).selectOption('200');
    await expect(source).toHaveValue('100');
    await right.evaluate((el) => {
      el.scrollLeft = 64 * 36;
    });
    return { ...input, first, second, left, right };
  }

  test('moves a sprite between independently scrolled Score windows at different zoom levels and undoes both views', async ({
    page,
  }) => {
    const { envelope, first, second, left, right, parallelChannelId } = await windows(page);
    const initial = authored(envelope);
    const original = initial.spans[0];
    const query = `[data-span-id="${original.id}"] > button`;
    const from = left.locator(query);
    const to = right.locator(query);
    await from.press('Enter');
    await expect(to).toHaveAttribute('aria-pressed', 'true');
    const target = right.locator(`[data-channel-id="${parallelChannelId}"]`);
    await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    await from.scrollIntoViewIfNeeded();
    const mark = async () => {
      const row = (await target.boundingBox())!;
      return { x: row.x + (70.5 * row.width) / 900, y: row.y + row.height / 2 };
    };
    const position = async () => [
      await left.evaluate((el) => el.scrollLeft),
      await right.evaluate((el) => el.scrollLeft),
    ];
    expect(await position()).toEqual([0, 64 * 36]);
    const start = async () => {
      const origin = (await from.boundingBox())!;
      await page.mouse.move(origin.x + 2.5 * 18, origin.y + origin.height / 2);
      await page.mouse.down();
      const p = await mark();
      await page.mouse.move(p.x, p.y, { steps: 10 });
      await expect(right.locator('.studio-score-span-preview')).toBeVisible();
    };
    await start();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(right.locator('.studio-score-span-preview')).toHaveCount(0);
    expect(authored(await exportStudio(page))).toEqual(initial);
    await start();
    await page.mouse.up();
    for (const entry of [from, to]) {
      await expect(entry).toHaveAccessibleName(/frames 68 through 73$/);
      await expect(entry).toHaveAttribute('aria-pressed', 'true');
    }
    await expect(second.locator('.studio-score-span-preview')).toHaveCount(0);
    expect(await position()).toEqual([0, 64 * 36]);
    const moved = authored(await exportStudio(page));
    expect(moved).toEqual({
      ...initial,
      spans: [
        { ...original, channelId: parallelChannelId, firstFrame: 68, endFrame: 74 },
        ...initial.spans.slice(1),
      ],
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    for (const entry of [from, to]) await expect(entry).toHaveAccessibleName(/frames 0 through 5$/);
    expect(authored(await exportStudio(page))).toEqual(initial);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(first.locator(query)).toHaveAccessibleName(/frames 68 through 73$/);
    await expect(second.locator(query)).toHaveAccessibleName(/frames 68 through 73$/);
    expect(authored(await exportStudio(page))).toEqual(moved);
  });

  test('opens a Cast usage in the last active Score and keeps the remaining window usable on its own', async ({
    page,
  }) => {
    const { envelope, first, second, left, right } = await windows(page);
    const project = authored(envelope);
    const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
    const region = second.getByRole('region', { name: 'Score 2 editing', exact: true });
    const target = right.locator(`[data-span-id="${project.spans[1].id}"] > button`);
    const marker = project.markers![0].id;
    await first.getByRole('combobox', { name: 'Score marker', exact: true }).selectOption(marker);
    await second.getByRole('slider', { name: 'Score playhead', exact: true }).focus();
    await cast.getByRole('button', { name: 'Scheduled drawing', exact: true }).press('Enter');
    await cast.getByText('Used by 1 sprite', { exact: true }).press('Enter');
    const usage = cast.getByRole('button', {
      name: /Show Scheduled drawing in Score.*frames 12 through 17/,
    });
    await usage.press('Enter');
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
    await expect(first.getByRole('slider', { name: 'Score playhead' })).toHaveAttribute(
      'aria-valuenow',
      '12',
    );
    expect(await left.evaluate((el) => el.scrollLeft)).toBe(0);
    // Closing a view must not replay its old Cast request when it returns.
    await second.getByRole('button', { name: 'Close Score 2 panel', exact: true }).press('Enter');
    const channel = first.getByRole('button', { name: 'Select channel ' + parallel, exact: true });
    await channel.press('Enter');
    await expect(channel).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'New Score Window', exact: true }).click();
    await expect(region).toBeVisible();
    await expect(channel).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Close Score', exact: true }).click();
    await expect(first).toBeHidden();
    await expect(second.getByRole('combobox', { name: 'Score marker', exact: true })).toHaveValue(
      marker,
    );
    await usage.press('Enter');
    await expect(target).toBeFocused();
    await expect(first).toBeHidden();
    await target.press('ArrowRight');
    await expect(target).toHaveAccessibleName(/frames 13 through 18$/);
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(target).toHaveAccessibleName(/frames 12 through 17$/);
    await expect(region).toBeVisible();
    await expect(first).toBeHidden();
    expect(authored(await exportStudio(page))).toEqual(project);
  });

  test('shares the playhead, clipboard and channel selection between Score windows without scrolling the other view', async ({
    page,
  }) => {
    const { envelope, first, second, left, right, parallelChannelId } = await windows(page);
    const initial = authored(envelope);
    const source = left.locator(`[data-span-id="${initial.spans[0].id}"] > button`);
    await expect(page.getByRole('combobox', { name: 'Score marker', exact: true })).toHaveCount(1);
    await expect(second.locator('.studio-score-setup')).toBeHidden();
    await second.getByRole('button', { name: 'Channels · Hide Effects Lanes' }).click();
    await expect(
      second.getByRole('button', { name: 'Channels · Show Effects Lanes' }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(
      first.getByRole('button', { name: 'Channels · Hide Effects Lanes' }),
    ).toHaveAttribute('aria-expanded', 'true');
    await source.press('Enter');
    await source.press('ControlOrMeta+c');
    const target = right.locator(`[data-channel-id="${parallelChannelId}"]`);
    await target.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    const box = (await target.boundingBox())!;
    await page.mouse.click(box.x + (73.5 * box.width) / 900, box.y + box.height / 2);
    for (const panel of [first, second]) {
      await expect(
        panel.getByRole('slider', { name: 'Score playhead', exact: true }),
      ).toHaveAttribute('aria-valuenow', '73');
      await expect(
        panel.getByRole('button', { name: 'Select channel ' + parallel, exact: true }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    await target.press('ControlOrMeta+v');
    const pasted = second.getByRole('button', { name: /frames 73 through 78$/ });
    await expect(pasted).toBeFocused();
    await expect(first.getByRole('button', { name: /frames 73 through 78$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await left.evaluate((el) => el.scrollLeft)).toBe(0);
    const result = authored(await exportStudio(page));
    expect(result.spans).toHaveLength(4);
    expect(result.spans.at(-1)).toMatchObject({
      channelId: parallelChannelId,
      firstFrame: 73,
      endFrame: 79,
    });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(initial);
    const ruler = left.getByRole('slider', { name: 'Score playhead' });
    await ruler.press('ArrowRight');
    await expect(right.getByRole('slider', { name: 'Score playhead' })).toHaveAttribute(
      'aria-valuenow',
      '74',
    );
    await right.getByRole('slider', { name: 'Score playhead' }).press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Edit Score frames' });
    await expect(dialog.getByLabel('First frame', { exact: true })).toHaveValue('74');
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  });
});
