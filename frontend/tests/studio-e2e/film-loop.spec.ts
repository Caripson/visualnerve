import { createHash, randomUUID as uuid } from 'node:crypto';
import { expect, test, type Page, type Locator } from '@playwright/test';
import { blankGraph } from '../../src/model/types';
import { emptyStudioProject } from '../../src/studio/document';
import {
  authored,
  exportFrame,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import { button } from './player-preview-fixtures';
import { toneWav } from './media-clip-fixtures';
import { offlinePlayback } from './offline-playback';
import { holdStudioVaultLeaseCheck, injectStudioWriteFault } from './studio-write-fault-fixtures';

test.use({ viewport: { width: 1660, height: 1090 }, actionTimeout: 10000 });
function setup() {
  const p = emptyStudioProject();
  const sceneId = uuid();
  p.stageFrame = { background: '#fffadf', widthPx: 640, heightPx: 360 };
  p.scenes = [{ id: sceneId, name: 'Flight', frameCount: 30 }];
  const wav = toneWav().buffer;
  p.mediaAssets = [
    {
      id: uuid(),
      formatVersion: 1,
      kind: 'audio',
      mime: 'audio/wav',
      encoding: 'base64',
      durationMs: 1000,
      sha256: createHash('sha256').update(wav).digest('hex'),
      data: wav.toString('base64'),
      byteLength: wav.length,
    },
  ];
  const tone = uuid();
  p.cast = [{ id: tone, name: 'Sound', content: { kind: 'media', assetId: p.mediaAssets[0].id } }];
  p.audioClips = [
    { id: uuid(), name: 'Chirp', castId: tone, sceneId, firstFrame: 0, endFrame: 12, volume: 0.1 },
  ];
  p.channels = ['Wing', 'Empty', 'Shadow'].map((name) => ({ id: uuid(), sceneId, name }));
  for (const [index, name] of ['Blue wing', 'Shadow', 'Red wing'].entries()) {
    const castId = uuid();
    p.cast.push({
      id: castId,
      name,
      content: {
        kind: 'shape',
        shape: index === 1 ? 'ellipse' : 'rectangle',
        style: { fill: ['#0055ee', '#35535b', '#ee2200'][index] },
      },
    });
    if (index === 2) break;
    const spriteId = uuid();
    p.sprites.push({
      id: spriteId,
      castId,
      name,
      opacity: 1,
      transform: {
        xPx: 40,
        yPx: 60 + index * 100,
        widthPx: 82,
        heightPx: index ? 15 : 54,
        rotationRad: 0,
      },
    });
    p.spans.push({
      id: uuid(),
      spriteId,
      channelId: p.channels[2 * index].id,
      firstFrame: 0,
      endFrame: 12,
    });
  }
  p.spans[0].castFrames = [
    { frame: 0, castId: p.cast[1].id },
    { frame: 6, castId: p.cast[3].id },
  ];
  p.tracks = [
    {
      id: uuid(),
      property: 'position',
      spanId: p.spans[0].id,
      keyframes: [
        { id: uuid(), frame: 0, value: { xPx: 40, yPx: 60 } },
        { id: uuid(), frame: 11, value: { xPx: 120, yPx: 60 } },
      ],
    },
  ];
  const graph = blankGraph('Wingbeat');
  graph.diagram.settings.studio = p;
  return { p, graph };
}

async function open(page: Page) {
  const { p, graph } = setup();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'wingbeat.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph })),
  });
  const title = page.getByRole('heading', { name: graph.diagram.name, level: 1, exact: true });
  await expect(title).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await button(stage, 'Select sprite Blue wing').press('Enter');
  await button(stage, 'Select sprite Shadow').press('Shift+Enter');
  const dialog = (name: string) => page.getByRole('dialog', { name, exact: true });
  const create = dialog('Create Film Loop');
  const edit = dialog('Edit Film Loop');
  const sample = dialog('Film Loop playback');
  return { p, password, title, stage, score, cast, create, edit, sample, controls, dialog };
}

test('capture nonadjacent Score spans with audio, reuse twice and edit the shared original, undo and restore', async ({
  page,
}) => {
  test.setTimeout(100000);
  const { p, password, title, stage, score, cast, create, edit, sample, dialog } = await open(page);
  const original = authored(await exportStudio(page));
  await button(score, 'Edit Score').press('Enter');
  await page.getByRole('menuitem', { name: 'Film Loop…', exact: true }).press('Enter');
  await create.getByLabel('Film Loop name').fill('Flap');
  await create.getByLabel(/Chirp/).check();
  await create.getByLabel('Replace selection on Score').check();
  await create.getByLabel('Film Loop frame', { exact: true }).fill('8');
  await expect(create.locator('[data-film-layer]')).toHaveCount(2);
  await button(create, 'Play Film Loop').click();
  await expect(create.getByLabel('Local frame')).not.toHaveText('Frame 8 / 11');
  await button(create, 'Pause Film Loop').click();
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await button(create, 'Create Film Loop').click();
  await expect(create.getByRole('alert')).toContainText('aborted');
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  await button(create, 'Create Film Loop').click();
  await expect(create).toBeHidden();
  const one = authored(await exportStudio(page));
  expect(one.sprites).toHaveLength(1);
  expect(one.spans).toHaveLength(1);
  expect(one.audioClips ?? []).toHaveLength(0);
  expect(one.cast.at(-1)!.content).toMatchObject({
    kind: 'filmLoop',
    loop: true,
    audio: true,
    source: { spans: p.spans, audioClips: p.audioClips, tracks: p.tracks },
  });
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(original);
  await button(page, 'Redo').click();
  expect(authored(await exportStudio(page))).toEqual(one);
  await button(cast, 'Flap').press('Enter');
  await button(cast, 'Place at Score frame').press('Enter');
  await expect(stage.locator('[data-film-frame]')).toHaveCount(2);
  await button(page, 'Film Loop playback').click();
  await sample.getByLabel('Starting frame').fill('6');
  await sample.getByRole('combobox', { name: 'Playback', exact: true }).selectOption('once');
  await sample.getByRole('combobox', { name: 'Audio', exact: true }).selectOption('mute');
  await button(sample, 'Save playback').click();
  await expect(sample).toBeHidden();
  await expect(stage.locator('[data-film-frame="6"]')).toHaveCount(1);
  const two = authored(await exportStudio(page));
  expect(two.sprites.find((s) => s.id !== one.sprites[0].id)!.filmLoop).toEqual({
    startFrame: 6,
    loop: false,
    audio: false,
  });
  await button(cast, 'Flap').dblclick();
  await edit.getByRole('combobox', { name: 'Framing', exact: true }).selectOption('center');
  await edit.getByLabel('Layer opacity (%)').fill('57');
  await edit.getByLabel('Volume for Chirp').fill('25');
  await button(edit, 'Save Film Loop').click();
  await expect(edit).toBeHidden();
  const wings = stage.locator('[data-film-layer="' + p.sprites[0].id + '"]');
  await expect(wings).toHaveCount(2);
  for (const item of await wings.all()) await expect(item).toHaveCSS('opacity', '0.57');
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(title).toBeVisible();
  await expect(wings).toHaveCount(2);
  const changed = authored(await exportStudio(page));
  expect(changed.cast.at(-1)!.content).toMatchObject({
    framing: 'center',
    source: { audioClips: [{ volume: 0.25 }] },
  });
  await button(cast, 'Flap').dblclick();
  await button(edit, 'Restore to Score…').click();
  const restore = dialog('Restore Film Loop to Score');
  await restore.getByLabel('First frame', { exact: true }).fill('25');
  await button(restore, 'Restore to Score').click();
  await expect(restore).toBeHidden();
  const result = authored(await exportStudio(page));
  expect(result.scenes[0].frameCount).toBe(37);
  expect(result.spans.filter((s) => s.firstFrame === 25)).toHaveLength(2);
  expect(result.audioClips).toMatchObject([{ firstFrame: 25, endFrame: 37, volume: 0.25 }]);
  expect(result.tracks![0].keyframes.map((k) => k.value)).toEqual(
    p.tracks![0].keyframes.map((k) => k.value),
  );
  expect(result.cast).toEqual(changed.cast);
  // Re-capture the restored selection. A short replacement may invalidate
  // a placement's saved starting frame and must leave the working copy open.
  await button(score, 'Create Film Loop').click();
  await create
    .getByRole('combobox', { name: 'Save to', exact: true })
    .selectOption(changed.cast.at(-1)!.id);
  await create.getByLabel(/Chirp/).check();
  await create.getByLabel('Last frame (inclusive)').fill('29');
  await button(create, 'Update Film Loop').click();
  await expect(create.getByRole('alert')).toContainText('start frame');
  await create.getByLabel('Last frame (inclusive)').fill('32');
  await button(create, 'Update Film Loop').click();
  await expect(create).toBeHidden();
  const updated = authored(await exportStudio(page));
  expect(updated.cast).toHaveLength(result.cast.length);
  expect(updated.cast.at(-1)).toMatchObject({
    id: result.cast.at(-1)!.id,
    content: { source: { scene: { frameCount: 8 }, audioClips: [{ endFrame: 8 }] } },
  });
  expect(updated.sprites).toEqual(result.sprites);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(result);
  await button(page, 'Undo').click();
  expect(authored(await exportStudio(page))).toEqual(changed);
});

test('drag Score selection to Cast, trim the source and keep the original safe on cancel', async ({
  page,
}) => {
  const { score, cast, create } = await open(page);
  const original = authored(await exportStudio(page));
  await button(score, 'Create Film Loop').dragTo(cast);
  await expect(create).toBeVisible();
  await create.getByLabel('First frame', { exact: true }).fill('3');
  await create.getByLabel('Last frame (inclusive)').fill('9');
  await create.getByLabel(/Chirp/).check();
  await expect(create.getByText('7 frames · 2 channels · 1 audio')).toBeVisible();
  await button(create, 'Cancel').click();
  expect(authored(await exportStudio(page))).toEqual(original);
});

test('the inner Score holds during scrubbing, repeats inside an extended span and matches the standalone Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(110000);
  const { p, score, cast, create, controls, stage, sample } = await open(page);
  await button(score, 'Create Film Loop').click();
  await create.getByLabel('Film Loop name').fill('Flap');
  await create.getByLabel('Replace selection on Score').check();
  await create.getByLabel(/Chirp/).check();
  await button(create, 'Create Film Loop').click();
  await expect(create).toBeHidden();
  const range = score.getByRole('form', { name: 'Selected Score span', exact: true });
  async function extend() {
    await range.getByLabel('End frame (exclusive)').fill('30');
    await button(range, 'Apply range').press('Enter');
    await expect(button(range, 'Apply range')).toBeDisabled();
    await expect(range).not.toHaveAttribute('aria-busy', 'true');
  }
  await extend();
  await button(cast, 'Flap').press('Enter');
  await button(cast, 'Place at Score frame').press('Enter');
  await expect(stage.locator('[data-film-frame]')).toHaveCount(2);
  const playback = button(page, 'Film Loop playback');
  await range.getByLabel('End frame (exclusive)').fill('30');
  const gate = await holdStudioVaultLeaseCheck(page);
  try {
    await button(range, 'Apply range').evaluate((element, probe) => {
      probe.arm();
      (element as HTMLButtonElement).click();
    }, gate);
    await expect.poll(() => gate.evaluate((probe) => probe.held())).toBe(true);
    await expect(playback).toBeDisabled();
  } finally {
    await gate.evaluate((probe) => probe.release());
    await gate.dispose();
  }
  await playback.click();
  await sample.getByLabel('Starting frame').fill('6');
  await sample.getByRole('combobox', { name: 'Playback', exact: true }).selectOption('once');
  await sample.getByRole('combobox', { name: 'Audio', exact: true }).selectOption('mute');
  await button(sample, 'Save playback').click();
  await expect(sample).toBeHidden();
  const saved = authored(await exportStudio(page));
  expect(saved.spans.map((s) => s.endFrame)).toEqual([30, 30]);
  const actors = (view: Locator) =>
    [false, true].map((override) =>
      view.locator(
        '[data-sprite-id="' + saved.sprites.find((s) => !!s.filmLoop === override)!.id + '"]',
      ),
    );
  const [repeating, once] = actors(stage);
  await controls.getByLabel('Preview frame', { exact: true }).fill('8');
  await button(controls, 'Preview').click();
  await expect(repeating).toHaveAttribute('data-film-frame', '0');
  await expect(once).toHaveAttribute('data-film-frame', '6');
  const svg = (await exportFrame(page, 'svg')).toString('utf8').toLowerCase();
  expect(svg).toContain('#0055ee');
  expect(svg).toContain('#ee2200');
  const png = await exportFrame(page, 'png');
  const actual = await page.evaluate(async (data) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const c = canvas.getContext('2d')!;
    c.drawImage(img, 0, 0);
    return Array.from(c.getImageData(56, 83, 1, 1).data);
  }, png.toString('base64'));
  expect(actual).toEqual([0, 85, 238, 255]);
  await button(controls, 'Return to live Score').click();
  await button(stage, 'Preview Stage').click();
  await button(controls, 'Play').click();
  await expect(controls.getByText('Completed', { exact: true })).toBeVisible({ timeout: 18000 });
  async function finalFrame(view: Locator) {
    const [repeated, held] = actors(view);
    await expect(repeated).toHaveAttribute('data-film-frame', '5');
    await expect(held).toHaveAttribute('data-film-frame', '11');
    const wing = (actor: Locator) =>
      actor.locator('[data-film-layer="' + p.sprites[0].id + '"] .studio-stage-shape');
    await expect(wing(repeated)).toHaveCSS('background-color', 'rgb(0, 85, 238)');
    await expect(wing(held)).toHaveCSS('background-color', 'rgb(238, 34, 0)');
  }
  await finalFrame(stage);
  await button(controls, 'Verify replay').click();
  await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  await button(controls, 'Stop run').click();
  await offlinePlayback(page, browser, finalFrame);
});

test('edit the internal Score, exchange one frame, and keep the main Score independent', async ({
  page,
}) => {
  const { p, score, cast, create, edit, dialog } = await open(page);
  await button(score, 'Create Film Loop').click();
  await create.getByLabel('Film Loop name').fill('Flap');
  await button(create, 'Create Film Loop').click();
  await expect(create).toBeHidden();
  await button(cast, 'Flap').dblclick();
  const inner = edit.getByRole('region', { name: 'Film Loop Score', exact: true });
  await expect(inner.getByRole('checkbox', { name: 'Moveable' })).toHaveCount(0);
  const restore = button(edit, 'Restore to Score…');
  await edit.getByLabel('Loop', { exact: true }).uncheck();
  await expect(restore).toBeDisabled();
  await edit.getByLabel('Loop', { exact: true }).check();
  await expect(restore).toBeEnabled();
  await edit.getByLabel('Layer opacity (%)').fill('40');
  await expect(restore).toBeDisabled();
  await button(edit, 'Undo Score edit').click();
  await expect(restore).toBeEnabled();
  await expect(button(edit, 'Save Film Loop')).toBeDisabled();
  await button(inner, 'Exchange Cast Member').click();
  const exchange = dialog('Exchange Cast Member');
  await exchange.getByRole('spinbutton', { name: 'Score frame' }).fill('3');
  await exchange
    .getByRole('combobox', { name: 'Cast member', exact: true })
    .selectOption(p.cast[3].id);
  await exchange.getByLabel('This frame only').check();
  await button(exchange, 'Apply exchange').click();
  await expect(exchange).toBeHidden();
  await edit.getByLabel('Film Loop frame', { exact: true }).fill('3');
  await expect(
    edit.locator('[data-film-layer="' + p.sprites[0].id + '"] .studio-stage-shape'),
  ).toHaveCSS('background-color', 'rgb(238, 34, 0)');
  await button(inner, 'Add keyframe at frame 3').click();
  const key = dialog('Edit Score keyframe');
  await button(key, 'Add keyframe').click();
  await expect(key).toBeHidden();
  await button(edit, 'Save Film Loop').click();
  await expect(edit).toBeHidden();
  const saved = authored(await exportStudio(page));
  const content = saved.cast.at(-1)!.content;
  if (content.kind !== 'filmLoop') throw new Error('Film Loop missing');
  expect(content.source.spans[0].castFrames?.map((k) => k.frame)).toEqual([0, 3, 4, 6]);
  expect(content.source.tracks[0].keyframes).toHaveLength(3);
  expect(saved.tracks).toEqual(p.tracks);
  expect(saved.spans).toEqual(p.spans);
});
