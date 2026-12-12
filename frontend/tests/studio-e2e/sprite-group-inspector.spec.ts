import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import {
  emptyStudioProject,
  type StudioEnvelope,
  type StudioProjectV1,
} from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Inspect a group of sprites';

function groupFixture() {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  const sceneId = randomUUID();
  project.scenes = [{ id: sceneId, name: 'Group editing', frameCount: 48 }];
  project.stageFrame = { widthPx: 560, heightPx: 320, background: '#ffffff' };
  const sprites = ['Timed card', 'Untimed card', 'Later card', 'Animated card'].map(
    (name, index) => {
      const castId = randomUUID();
      const id = randomUUID();
      project.cast.push({ id: castId, name, content: { kind: 'shape', shape: 'rectangle' } });
      project.sprites.push({
        id,
        castId,
        name,
        opacity: [0.35, 0.8, 0.7, 0.6][index],
        ...(index === 1 ? { locked: true } : {}),
        transform: { xPx: 45 + index * 120, yPx: 60, widthPx: 90, heightPx: 70, rotationRad: 0 },
      });
      return { id, name };
    },
  );
  const placements = [
    { sprite: sprites[0], firstFrame: 0, endFrame: 10 },
    { sprite: sprites[0], firstFrame: 24, endFrame: 32 },
    { sprite: sprites[2], firstFrame: 18, endFrame: 26 },
    { sprite: sprites[3], firstFrame: 32, endFrame: 40 },
  ].map(({ sprite, firstFrame, endFrame }, index) => {
    const channelId = randomUUID();
    const id = randomUUID();
    project.channels.push({ id: channelId, sceneId, name: `Layer ${index + 1}` });
    project.spans.push({ id, spriteId: sprite.id, channelId, firstFrame, endFrame });
    return id;
  });
  project.tracks = [
    {
      id: randomUUID(),
      spanId: placements[3],
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 0, value: 0.7 }],
    },
  ];
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, sprites, placements };
}

async function openGroupProject(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'sprite-group.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return { original: authored(envelope), password };
}

const groupInspector = (page: Page) =>
  page.getByRole('complementary', { name: 'Sprite group Inspector', exact: true });

function groupChanges(
  project: StudioProjectV1,
  ids: string[],
  changes: { opacity?: number; locked?: boolean },
): StudioProjectV1 {
  return {
    ...project,
    sprites: project.sprites.map((sprite) =>
      ids.includes(sprite.id) ? { ...sprite, ...changes } : sprite,
    ),
  };
}

test('edits a timed and an untimed Stage sprite together, including zero opacity and Undo', async ({
  page,
}) => {
  const { envelope, sprites } = groupFixture();
  const { original } = await openGroupProject(page, envelope);
  const group = groupInspector(page);
  const opacity = group.getByRole('spinbutton', { name: 'Opacity', exact: true });
  const lock = group.getByRole('checkbox', { name: 'Lock geometry', exact: true });
  const stageSprite = (name: string) =>
    page.getByRole('button', { name: `Select sprite ${name}`, exact: true });
  await stageSprite(sprites[0].name).click();
  await stageSprite(sprites[1].name).press('Shift+Enter');
  await expect(group.getByText('2 sprites selected', { exact: true })).toBeVisible();
  await expect(opacity).toHaveValue('');
  await expect(opacity).toHaveAttribute('placeholder', 'Mixed');
  await expect(lock).toHaveAttribute('aria-checked', 'mixed');
  await expect(group.getByRole('spinbutton', { name: 'X (px)', exact: true })).toHaveCount(0);

  const ids = sprites.slice(0, 2).map(({ id }) => id);
  await opacity.fill('0');
  await opacity.press('Enter');
  const transparent = groupChanges(original, ids, { opacity: 0 });
  expect(authored(await exportStudio(page))).toEqual(transparent);
  await expect(opacity).toHaveValue('0');
  await opacity.fill('0.45');
  await opacity.press('Enter');
  const visible = groupChanges(original, ids, { opacity: 0.45 });
  expect(authored(await exportStudio(page))).toEqual(visible);

  await lock.press('Space');
  await expect(lock).toBeChecked();
  const locked = groupChanges(visible, ids, { locked: true });
  expect(authored(await exportStudio(page))).toEqual(locked);
  await lock.press('Space');
  await expect(lock).not.toBeChecked();
  expect(authored(await exportStudio(page))).toEqual(groupChanges(visible, ids, { locked: false }));
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  for (const prior of [locked, visible, transparent, original]) {
    await undo.click();
    expect(authored(await exportStudio(page))).toEqual(prior);
  }
  await expect(lock).toHaveAttribute('aria-checked', 'mixed');
  await expect(opacity).toHaveAttribute('placeholder', 'Mixed');
});

test('preserves both Stage sprites until a failed group opacity edit is retried', async ({
  page,
}) => {
  const { envelope, sprites } = groupFixture();
  const { original, password } = await openGroupProject(page, envelope);
  const initial = await exportStudio(page);
  const stage = page.locator('.studio-dock-stage');
  const tile = (index: number) => stage.locator(`[data-sprite-id="${sprites[index].id}"]`);
  const select = (index: number) => tile(index).getByRole('button', { name: /^Select sprite/ });
  await select(0).click();
  await select(1).press('Shift+Enter');

  const group = groupInspector(page);
  const opacity = group.getByRole('spinbutton', { name: 'Opacity', exact: true });
  const retry = group.getByRole('button', { name: 'Retry Opacity save', exact: true });
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await opacity.fill('0.46');
  await opacity.press('Enter');
  await expect(retry).toBeVisible();
  await expect(group.getByRole('alert')).toContainText('Opacity (0.46).');
  await expect(retry.locator('svg[aria-hidden="true"]')).toBeVisible();
  expect(
    await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe),
  ).toMatchObject({ aborted: true, recordSucceeded: true, committed: false });
  await expect(tile(0)).toHaveCSS('opacity', '0.35');
  await expect(tile(1)).toHaveCSS('opacity', '0.8');
  const failed = await exportStudio(page);
  expect(failed.graph.diagram.version).toBe(initial.graph.diagram.version);
  expect(authored(failed)).toEqual(original);

  await retry.press('Enter');
  await expect(tile(0)).toHaveCSS('opacity', '0.46');
  await expect(tile(1)).toHaveCSS('opacity', '0.46');
  await expect(group.getByRole('alert')).toHaveCount(0);
  const saved = await exportStudio(page);
  const changed = groupChanges(
    original,
    sprites.slice(0, 2).map(({ id }) => id),
    {
      opacity: 0.46,
    },
  );
  expect(saved.graph.diagram.version).toBe(initial.graph.diagram.version + 1);
  expect(authored(saved)).toEqual(changed);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(original);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(changed);
});

test('protects newer member properties while saving Score group drafts', async ({
  page,
  context,
}) => {
  const { envelope, sprites, placements } = groupFixture();
  const { original, password } = await openGroupProject(page, envelope);
  const firstTile = (tab: Page) =>
    tab.locator(`.studio-dock-stage [data-sprite-id="${sprites[0].id}"]`);
  const group = groupInspector(page);
  const opacity = group.getByRole('spinbutton', { name: 'Opacity', exact: true });
  const lock = group.getByRole('checkbox', { name: 'Lock geometry', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = (index: number) =>
    score.locator(`[data-span-id="${placements[index]}"] > button`).first();
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await firstTile(sibling)
      .getByRole('button', { name: /^Select sprite/ })
      .click();
    const siblingOpacity = sibling.getByRole('spinbutton', { name: 'Opacity', exact: true });
    const changeMemberOpacity = async (value: string) => {
      await siblingOpacity.fill(value);
      await siblingOpacity.press('Enter');
      await expect(firstTile(page)).toHaveCSS('opacity', value);
    };
    await span(0).press('Enter');
    await span(2).press('Shift+Enter');
    await expect(opacity).toHaveAttribute('placeholder', 'Mixed');

    await opacity.fill('0.54');
    await changeMemberOpacity('0.18');
    await expect(opacity).toHaveValue('0.54');
    await opacity.press('Enter');
    await expect(group.getByRole('alert')).toContainText(
      'The saved opacity of “Timed card” changed',
    );
    expect(authored(await exportStudio(page))).toEqual(
      groupChanges(original, [sprites[0].id], { opacity: 0.18 }),
    );
    await group.getByRole('button', { name: 'Discard Opacity draft', exact: true }).press('Enter');
    await expect(group.getByRole('alert')).toHaveCount(0);

    await injectStudioWriteFault(page, 'quota', 'diagrams');
    await lock.press('Space');
    const retry = group.getByRole('button', { name: 'Retry Lock geometry save', exact: true });
    await expect(retry).toBeVisible();
    await expect(lock).not.toBeChecked();
    expect(
      await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe),
    ).toMatchObject({ aborted: true, committed: false });
    await changeMemberOpacity('0.22');
    await retry.click();
    await expect(lock).toBeChecked();
    const changed = groupChanges(original, [sprites[0].id], { opacity: 0.22 });
    expect(authored(await exportStudio(page))).toEqual(
      groupChanges(changed, [sprites[0].id, sprites[2].id], { locked: true }),
    );
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    expect(authored(await exportStudio(page))).toEqual(changed);
  } finally {
    await sibling.close();
  }
});

test('deduplicates Score spans, includes inactive sprites and rejects a blocked group edit atomically', async ({
  page,
}) => {
  const { envelope, sprites, placements } = groupFixture();
  const { original } = await openGroupProject(page, envelope);
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const span = (index: number) =>
    score.locator(`[data-span-id="${placements[index]}"] > button`).first();
  const group = groupInspector(page);
  const opacity = group.getByRole('spinbutton', { name: 'Opacity', exact: true });
  const lock = group.getByRole('checkbox', { name: 'Lock geometry', exact: true });

  await score.getByRole('slider', { name: 'Score playhead', exact: true }).press('Home');
  await expect(
    page.getByRole('button', { name: 'Select sprite Later card', exact: true }),
  ).toHaveCount(0);
  await span(0).press('Enter');
  await span(1).press('Shift+Enter');
  await expect(group).toHaveCount(0);
  await span(2).press('Shift+Enter');
  await expect(group.getByText('2 sprites selected', { exact: true })).toBeVisible();
  await opacity.fill('0.55');
  await opacity.press('Enter');
  const changed = groupChanges(original, [sprites[0].id, sprites[2].id], { opacity: 0.55 });
  expect(authored(await exportStudio(page))).toEqual(changed);
  await expect(opacity).toHaveValue('0.55');

  await span(3).press('Shift+Enter');
  await expect(group.getByText('3 sprites selected', { exact: true })).toBeVisible();
  await opacity.fill('0.85');
  await opacity.press('Enter');
  await expect(group.getByRole('alert')).toContainText(
    '“Animated card” has opacity keyframes in Score.',
  );
  expect(authored(await exportStudio(page))).toEqual(changed);

  await lock.press('Space');
  await expect(lock).toBeChecked();
  await group.getByRole('button', { name: 'Discard Opacity draft', exact: true }).click();
  await expect(group.getByRole('alert')).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(
    groupChanges(changed, [sprites[0].id, sprites[2].id, sprites[3].id], { locked: true }),
  );
  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(changed);
  await undo.click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

test.describe('Stage touch selection', () => {
  test.use({ hasTouch: true });

  test('locks several sprites with the Stage touch selection tool', async ({ page }) => {
    const { envelope, sprites } = groupFixture();
    const { original } = await openGroupProject(page, envelope);
    await page.getByRole('button', { name: 'Window', exact: true }).tap();
    const multiple = page.getByRole('button', { name: 'Select multiple sprites', exact: true });
    if (!(await multiple.isVisible())) await page.getByText('Align', { exact: true }).tap();
    await multiple.tap();
    for (const { name } of sprites.slice(0, 2))
      await page.getByRole('button', { name: `Select sprite ${name}`, exact: true }).tap();

    const group = groupInspector(page);
    await expect(group.getByText('2 sprites selected', { exact: true })).toBeVisible();
    const lock = group.getByRole('checkbox', { name: 'Lock geometry', exact: true });
    await expect(lock).toHaveAttribute('aria-checked', 'mixed');
    await lock.tap();
    await expect(lock).toBeChecked();
    const ids = sprites.slice(0, 2).map(({ id }) => id);
    expect(authored(await exportStudio(page))).toEqual(
      groupChanges(original, ids, { locked: true }),
    );
  });
});
