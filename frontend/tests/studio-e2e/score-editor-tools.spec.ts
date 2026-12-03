import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import { authored, exportStudio, openWorkspace } from './fixtures';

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
  return password;
}

function stageArtwork(page: Page, id: string) {
  return page.locator(`.studio-stage-viewport [data-sprite-id="${id}"]`);
}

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
  await cast.getByRole('button', { name: 'Place on Stage', exact: true }).press('Enter');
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
  await expect(channel).toHaveValue(parallelChannelId);
  const place = placement.getByRole('button', { name: 'Place at Score frame', exact: true });
  await place.press('Enter');
  await expect(cast.getByRole('alert')).toContainText(`Score frame ${targetFrame} is occupied`);
  expect(authored(await exportStudio(page))).toEqual(plain);

  await channel.press('e');
  await expect(channel).toHaveValue(channelId);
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
  await place.tap();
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
