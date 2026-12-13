import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

const title = 'Review Stage layers';

function layerFixture(timed = false) {
  const graph = blankGraph(title);
  const project = emptyStudioProject();
  delete project.stageLayerOrder;
  const sceneId = randomUUID();
  project.scenes.push({ id: sceneId, name: 'Opening', frameCount: 48 });
  project.stageFrame = { widthPx: 320, heightPx: 180, background: '#ffffff' };
  const sprites = ['Red', 'Green', 'Blue', 'Gold'].map((name, index) => {
    const id = randomUUID();
    const castId = randomUUID();
    project.cast.push({
      id: castId,
      name,
      content: { kind: 'shape', shape: 'rectangle' },
    });
    const sprite = {
      id,
      castId,
      name,
      opacity: 1,
      transform: { xPx: 24 + index * 24, yPx: 32, widthPx: 120, heightPx: 80, rotationRad: 0 },
    };
    project.sprites.push(sprite);
    return sprite;
  });
  if (timed) {
    for (const sprite of [sprites[1], sprites[0]]) {
      const channelId = randomUUID();
      project.channels.push({ id: channelId, sceneId, name: `${sprite.name} channel` });
      project.spans.push({
        id: randomUUID(),
        channelId,
        spriteId: sprite.id,
        firstFrame: 0,
        endFrame: 48,
      });
    }
  }
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  return { envelope, sprites };
}

async function openLayers(page: Page, envelope: StudioEnvelope) {
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-layers.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  return password;
}

const stageOrder = (page: Page) =>
  page
    .locator('.studio-dock-stage [data-sprite-id]')
    .evaluateAll((sprites) => sprites.map((sprite) => sprite.getAttribute('data-sprite-id')));
const layerMode = (page: Page) =>
  page.getByRole('combobox', { name: 'Stage layer order mode', exact: true });
const retry = (page: Page) =>
  page.getByRole('button', { name: 'Retry Stage layer order', exact: true });
const spriteOrder = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Stage layer order', exact: true }).getByRole('button', {
    name,
    exact: true,
  });
const selectSprite = (page: Page, name: string) =>
  page
    .locator('.studio-dock-stage')
    .getByRole('button', { name: `Select sprite ${name}`, exact: true })
    .press('Enter');

test('keeps the previous Stage layer mode after a failed save and retries it in one step', async ({
  page,
  context,
}) => {
  const { envelope, sprites } = layerFixture(true);
  const password = await openLayers(page, envelope);
  const baseline = await exportStudio(page);
  const [red, green, blue, gold] = sprites.map(({ id }) => id);
  const stageSettings = page.getByRole('button', { name: 'Stage settings', exact: true });
  await stageSettings.click();
  await expect(layerMode(page)).toHaveValue('sprite');
  await expect.poll(() => stageOrder(page)).toEqual([red, green, blue, gold]);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await layerMode(page).selectOption('score');
  await expect(retry(page)).toBeVisible();
  await expect(retry(page).locator('svg[aria-hidden="true"]')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, recordSucceeded: true, committed: false });
  await expect(layerMode(page)).toHaveValue('sprite');
  await expect.poll(() => stageOrder(page)).toEqual([red, green, blue, gold]);
  const failed = await exportStudio(page);
  expect(failed.graph.diagram.version).toBe(baseline.graph.diagram.version);
  expect(authored(failed)).toEqual(authored(baseline));

  await retry(page).press('Enter');
  await expect(layerMode(page)).toHaveValue('score');
  await expect.poll(() => stageOrder(page)).toEqual([green, red, blue, gold]);
  const saved = await exportStudio(page);
  expect(saved.graph.diagram.version).toBe(baseline.graph.diagram.version + 1);
  expect(authored(saved)).toEqual({ ...authored(baseline), stageLayerOrder: 'score' });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(authored(baseline));
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await stageSettings.click();
  expect(authored(await exportStudio(page))).toEqual(authored(saved));
  await expect(layerMode(page)).toHaveValue('score');
  await expect.poll(() => stageOrder(page)).toEqual([green, red, blue, gold]);

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await layerMode(page).selectOption('sprite');
  await expect(retry(page)).toBeVisible();
  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: 'Stage settings', exact: true }).click();
    await layerMode(sibling).selectOption('sprite');
    await expect(layerMode(page)).toHaveValue('sprite');
    const alreadySaved = await exportStudio(sibling);

    await retry(page).click();
    await expect(retry(page)).toBeHidden();
    await expect(
      page.getByRole('status').filter({ hasText: 'Saving Stage layer order…' }),
    ).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect((await exportStudio(page)).graph.diagram.version).toBe(
      alreadySaved.graph.diagram.version,
    );
    await expect.poll(() => stageOrder(page)).toEqual([red, green, blue, gold]);
  } finally {
    await sibling.close();
  }
});

test('retries a Stage layer move around unrelated changes and protects a newer neighbor', async ({
  page,
  context,
}) => {
  const { envelope, sprites } = layerFixture();
  const password = await openLayers(page, envelope);
  const baseline = await exportStudio(page);
  const [red, green, blue, gold] = sprites;
  const forward = spriteOrder(page, 'Bring forward');
  await selectSprite(page, red.name);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await forward.press('Enter');
  await expect(retry(page)).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(baseline));

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await selectSprite(sibling, gold.name);
    await spriteOrder(sibling, 'Send backward').click();
    await expect.poll(() => stageOrder(page)).toEqual([red.id, green.id, gold.id, blue.id]);

    await retry(page).click();
    await expect.poll(() => stageOrder(page)).toEqual([green.id, red.id, gold.id, blue.id]);
    const merged = await exportStudio(page);
    expect(merged.graph.diagram.version).toBe(baseline.graph.diagram.version + 2);
    expect(authored(merged)).toEqual({ ...authored(baseline), sprites: [green, red, gold, blue] });
    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => stageOrder(page)).toEqual([red.id, green.id, gold.id, blue.id]);
    expect(authored(await exportStudio(page)).sprites).toEqual([red, green, gold, blue]);

    await injectStudioWriteFault(page, 'abort', 'diagrams');
    await forward.click();
    await expect(retry(page)).toBeVisible();
    await selectSprite(sibling, red.name);
    await spriteOrder(sibling, 'Bring forward').click();
    await expect.poll(() => stageOrder(page)).toEqual([green.id, red.id, gold.id, blue.id]);
    const newer = await exportStudio(sibling);

    await retry(page).click();
    await expect(page.getByRole('alert')).toContainText('The saved layers around “Red” changed');
    await expect(retry(page)).toBeHidden();
    const protectedOrder = await exportStudio(page);
    expect(protectedOrder.graph.diagram.version).toBe(newer.graph.diagram.version);
    expect(authored(protectedOrder)).toEqual(authored(newer));

    await forward.click();
    await expect.poll(() => stageOrder(page)).toEqual([green.id, gold.id, red.id, blue.id]);
    expect(authored(await exportStudio(page)).sprites).toEqual([green, gold, red, blue]);
  } finally {
    await sibling.close();
  }
});
