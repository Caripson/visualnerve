import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { blankGraph, newNode } from '../../src/model/types';
import { emptyStudioProject, type StudioEnvelope } from '../../src/studio/document';
import {
  authored,
  downloadEncryptedWorkspaceBackup,
  dragCastMemberToStage,
  dragStudioItem,
  exportStudio,
  openWorkspace,
  replaceEncryptedWorkspaceBackup,
  unlockStudioWorkspace,
  whiteboard,
} from './fixtures';
import { swatchVideo, toneWav } from './media-clip-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

test('opens the exact timed, untimed and audio Cast uses from the compact workspace', async ({
  page,
}) => {
  await openWorkspace(page);
  const graph = blankGraph('Cast placement references');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const [opening, closing] = ['Opening', 'Closing'].map((name) => ({
    id: randomUUID(),
    name,
    frameCount: 160,
  }));
  project.scenes = [opening, closing];
  const artwork = { id: randomUUID(), sceneId: opening.id, name: 'Artwork' };
  const foreground = { id: randomUUID(), sceneId: closing.id, name: 'Foreground' };
  const echo = { id: randomUUID(), sceneId: closing.id, name: 'Echo' };
  project.channels = [artwork, foreground, echo];
  const source = randomUUID();
  project.cast.push({
    id: source,
    name: 'Rectangle source',
    content: { kind: 'shape', shape: 'rectangle' },
  });
  const [repeated, other, untimed] = [10, 50, 88].map((xPx) => ({
    id: randomUUID(),
    castId: source,
    name: 'Shared rectangle',
    opacity: 1,
    transform: { xPx, yPx: 20, widthPx: 20, heightPx: 20, rotationRad: 0 },
  }));
  project.sprites = [repeated, other, untimed];
  const first = {
    id: randomUUID(),
    spriteId: repeated.id,
    channelId: artwork.id,
    firstFrame: 2,
    endFrame: 7,
  };
  const later = {
    id: randomUUID(),
    spriteId: repeated.id,
    channelId: foreground.id,
    firstFrame: 140,
    endFrame: 145,
  };
  const otherSpan = {
    id: randomUUID(),
    spriteId: other.id,
    channelId: echo.id,
    firstFrame: 10,
    endFrame: 15,
  };
  project.spans = [first, later, otherSpan];

  const audioId = randomUUID();
  const wav = toneWav().buffer;
  const assetId = randomUUID();
  project.cast.push({ id: audioId, name: 'Sound source', content: { kind: 'media', assetId } });
  project.mediaAssets = [
    {
      id: assetId,
      formatVersion: 1,
      kind: 'audio',
      mime: 'audio/wav',
      encoding: 'base64',
      data: wav.toString('base64'),
      durationMs: 1000,
      byteLength: wav.length,
      sha256: createHash('sha256').update(wav).digest('hex'),
    },
  ];
  project.audioClips = [opening, closing].map((scene, index) => ({
    id: randomUUID(),
    sceneId: scene.id,
    castId: audioId,
    name: 'Shared sound',
    firstFrame: 2 + index * 80,
    endFrame: 9 + index * 80,
    volume: 0.6,
  }));
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'cast-placement-references.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const saved = authored(await exportStudio(page));
  await page.setViewportSize({ width: 650, height: 850 });

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const openCast = async () => {
    if (!(await cast.isVisible())) {
      await page.getByRole('button', { name: 'Window', exact: true }).click();
      await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
    }
    await expect(cast).toBeVisible();
  };
  await openCast();
  await cast.getByRole('button', { name: 'Rectangle source', exact: true }).press('Enter');
  const usages = cast.getByRole('list', { name: 'Sprites using this Cast member' });
  await cast.getByText('Used by 3 sprites', { exact: true }).press('Enter');
  await expect(usages.getByRole('listitem')).toHaveCount(4);
  await expect(cast.getByRole('button', { name: 'Delete', exact: true })).toBeDisabled();
  await expect(
    cast.getByText('Remove these sprites in Inspector before deleting this Cast member.'),
  ).toBeVisible();

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  for (const [label, span] of [
    ['Closing, Foreground, frames 140 through 144', later],
    ['Opening, Artwork, frames 2 through 6', first],
    ['Closing, Echo, frames 10 through 14', otherSpan],
  ] as const) {
    await openCast();
    await usages
      .getByRole('button', { name: `Show Shared rectangle in Score, ${label}`, exact: true })
      .press('Enter');
    const target = score.locator(`[data-span-id="${span.id}"] > button`).first();
    await expect(target).toHaveAttribute('aria-pressed', 'true');
    await expect(target).toBeFocused();
    await expect(target).toBeInViewport();
    await expect(playhead).toHaveAttribute('aria-valuenow', String(span.firstFrame));
  }

  await openCast();
  await usages
    .getByRole('button', {
      name: 'Show Shared rectangle in Inspector, Untimed, X 88, Y 20',
      exact: true,
    })
    .click();
  const inspector = page.getByRole('complementary', { name: 'Sprite Inspector', exact: true });
  await expect(inspector.getByRole('spinbutton', { name: 'X (px)', exact: true })).toHaveValue(
    '88',
  );

  await openCast();
  await cast.getByRole('button', { name: 'Sound source', exact: true }).click();
  await cast.getByText('Used by 2 Score clips', { exact: true }).press('Enter');
  const clipUsages = cast.getByRole('list', { name: 'Score clips using this Cast member' });
  await expect(clipUsages.getByRole('listitem')).toHaveCount(2);
  await clipUsages
    .getByRole('button', {
      name: 'Show Shared sound in Score, Closing, frames 82 through 88',
      exact: true,
    })
    .press('Enter');
  const clip = score.getByRole('button', {
    name: 'Audio clip Shared sound, frames 82 to 89',
    exact: true,
  });
  await expect(clip).toHaveAttribute('aria-pressed', 'true');
  await expect(clip).toBeFocused();
  await expect(playhead).toHaveAttribute('aria-valuenow', '82');

  await page.setViewportSize({ width: 1440, height: 900 });
  expect(authored(await exportStudio(page))).toEqual(saved);
});

async function dropStageImage(
  stage: Locator,
  { name, mimeType, buffer }: { name: string; mimeType: string; buffer: Buffer },
) {
  const transfer = await stage.page().evaluateHandle(
    ({ name, mimeType, bytes }) => {
      const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
      const files = new DataTransfer();
      files.items.add(new File([data], name, { type: mimeType }));
      return files;
    },
    { name, mimeType, bytes: buffer.toString('base64') },
  );
  try {
    const { clientX, clientY, position } = await stage.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const flow = element.querySelector('.studio-stage-viewport')!;
      const origin = flow.getBoundingClientRect();
      const viewport = flow.querySelector('.react-flow__viewport')!;
      const camera = new DOMMatrixReadOnly(getComputedStyle(viewport).transform);
      const clientX = Math.round(bounds.x + bounds.width / 2);
      const clientY = Math.round(bounds.y + bounds.height / 2);
      return {
        clientX,
        clientY,
        position: {
          xPx: Math.round((clientX - origin.x - camera.e) / camera.a),
          yPx: Math.round((clientY - origin.y - camera.f) / camera.d),
        },
      };
    });
    await stage.dispatchEvent('drop', { dataTransfer: transfer, clientX, clientY });
    return position;
  } finally {
    await transfer.dispose();
  }
}

test('shows rejected image drops on compact Stage and recovers on the next import', async ({
  page,
}) => {
  await openWorkspace(page);
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await expect(cast).toBeVisible();
  const before = authored(await exportStudio(page));

  await page.setViewportSize({ width: 650, height: 850 });
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  const stageTab = studio
    .getByRole('navigation', { name: 'Studio panels', exact: true })
    .getByRole('button', { name: 'Stage', exact: true });
  const stage = studio.locator('.studio-stage');
  await stageTab.click();
  await expect(stage).toBeVisible();
  await expect(cast).toBeHidden();

  const wideImage = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 4200;
    canvas.height = 128;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#336688';
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const oversized = {
    name: 'Wide photograph.png',
    mimeType: 'image/png',
    buffer: Buffer.from(wideImage, 'base64'),
  };
  const diagnostic = 'Studio images support at most 4096 pixels per side and 16 million pixels.';
  const alert = page.getByRole('alert').filter({ hasText: diagnostic });
  await dropStageImage(stage, oversized);
  await expect(alert).toHaveCount(1);
  await expect(alert).toBeVisible();
  await expect(cast).toBeHidden();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(cast.getByRole('alert')).toHaveCount(0);
  await expect(alert).toHaveCount(1);
  expect(authored(await exportStudio(page))).toEqual(before);

  await page.setViewportSize({ width: 650, height: 850 });
  await stageTab.click();
  const valid = await whiteboard(page, 'Recovered Stage import.png', '#214c6d');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  const dropPosition = await dropStageImage(stage, valid);
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  await expect(alert).toHaveCount(0);
  const retry = page.getByRole('button', { name: 'Retry Stage image import', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  const artwork = stage.getByRole('button', { name: 'Select sprite Recovered Stage import.png' });
  await expect(artwork).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  expect(authored(await exportStudio(page))).toEqual(before);
  const ruler = page.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('Home');
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(ruler).toHaveAttribute('aria-valuenow', '0');
  await expect(artwork).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved.assets).toMatchObject([
    ...before.assets,
    { widthPx: 520, heightPx: 320, data: valid.buffer.toString('base64') },
  ]);
  expect(saved.cast).toMatchObject([
    ...before.cast,
    { name: valid.name, content: { kind: 'asset', assetId: saved.assets.at(-1)?.id } },
  ]);
  const sprite = saved.sprites.find(({ name }) => name === valid.name);
  expect(saved.sprites).toHaveLength(before.sprites.length + 1);
  expect(sprite?.castId).toBe(saved.cast.at(-1)?.id);
  expect(sprite?.transform).toMatchObject(dropPosition);
  expect(saved.spans).toHaveLength(before.spans.length + 1);
  expect(saved.spans).toContainEqual(
    expect.objectContaining({ spriteId: sprite?.id, firstFrame: 0 }),
  );

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(artwork).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(artwork).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(saved);

  await expect(cast).toBeVisible();
  await expect(cast.getByRole('alert')).toHaveCount(0);
  await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles(oversized);
  await expect(cast.getByRole('alert')).toHaveText(diagnostic);
  await expect(alert).toHaveCount(1);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('discards a failed Stage image import after another tab restores the same project', async ({
  context,
  page,
}) => {
  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const baseline = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  const stage = page.getByRole('region', { name: 'Studio', exact: true }).locator('.studio-stage');
  const stageArt = (name: string) =>
    stage.getByRole('button', { name: `Select sprite ${name}`, exact: true });
  const added = await whiteboard(page, 'Image added after backup.png', '#225577');
  const failed = await whiteboard(page, 'Image awaiting a retry.png', '#562a81');
  await dropStageImage(stage, added);
  await expect(stageArt(added.name)).toBeVisible();
  const before = authored(await exportStudio(page));

  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await dropStageImage(stage, failed);
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
  const retry = page.getByRole('button', { name: 'Retry Stage image import', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(stageArt(failed.name)).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(before);

  const sibling = await context.newPage();
  try {
    await sibling.goto(workspaceUrl);
    await unlockStudioWorkspace(sibling, password);
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await page.bringToFront();
    await expect(retry).toBeHidden();
    await expect(stageArt(added.name)).toHaveCount(0);
    const restored = await exportStudio(page);
    expect(restored.graph.diagram.id).toBe(baseline.graph.diagram.id);
    expect(authored(restored)).toEqual(authored(baseline));

    await dropStageImage(stage, failed);
    await expect(stageArt(failed.name)).toBeVisible();
    const saved = authored(await exportStudio(page));
    const original = authored(restored);
    expect(saved.cast).toHaveLength(original.cast.length + 1);
    expect(saved.sprites).toHaveLength(original.sprites.length + 1);
    expect(saved.spans).toHaveLength(original.spans.length + 1);
    expect(saved.assets.at(-1)?.data).toBe(failed.buffer.toString('base64'));
  } finally {
    await sibling.close();
  }
});

test('pauses Cast audio when compact Score opens and resumes only on request', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openWorkspace(page);
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();

  const windowMenu = page.getByRole('button', { name: 'Window', exact: true });
  const reveal = async (panel: 'Cast' | 'Score') => {
    await windowMenu.press('Enter');
    await page.getByRole('button', { name: `Open ${panel}`, exact: true }).press('Enter');
  };
  await reveal('Score');
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', '10');

  await reveal('Cast');
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const tone = toneWav();
  const samples = tone.buffer.subarray(44);
  const wav = Buffer.concat([tone.buffer, ...Array.from({ length: 7 }, () => samples)]);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.writeUInt32LE(wav.length - 44, 40);
  await cast
    .getByLabel('Import audio or video to Cast', { exact: true })
    .setInputFiles({ ...tone, buffer: wav });
  await cast.getByRole('button', { name: tone.name, exact: true }).press('Enter');
  await cast.getByText('Preview media', { exact: true }).press('Enter');
  const preview = page.locator('audio[aria-label="Cast audio preview"]');
  const place = cast.getByRole('button', { name: 'Place audio at Score frame', exact: true });
  await expect(preview).toHaveAttribute('src', /^blob:/);
  await expect(place).toBeEnabled();
  await preview.evaluate(async (audio: HTMLAudioElement) => {
    audio.currentTime = 2;
    await audio.play();
  });
  await expect(preview).toHaveJSProperty('paused', false);

  await place.focus();
  await expect(place).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cast).toBeHidden();
  await expect(
    score.getByRole('button', { name: `Audio clip ${tone.name}, frames 10 to 60`, exact: true }),
  ).toBeVisible();
  await expect(preview).toHaveJSProperty('paused', true, { timeout: 1_000 });
  const pausedAt = await preview.evaluate((audio: HTMLAudioElement) => audio.currentTime);
  expect(pausedAt).toBeGreaterThanOrEqual(2);
  expect(pausedAt).toBeLessThan(8);

  await reveal('Cast');
  await expect(preview).toBeVisible();
  await expect(preview).toHaveJSProperty('paused', true);
  const reopenedAt = await preview.evaluate((audio: HTMLAudioElement) => audio.currentTime);
  expect(reopenedAt).toBeCloseTo(pausedAt, 1);
  await preview.evaluate((audio: HTMLAudioElement) => audio.play());
  await expect(preview).toHaveJSProperty('paused', false);
});

test('changes one animated sprite’s Cast member and preserves its authored placements', async ({
  page,
}) => {
  const graph = blankGraph('Independent Stage artwork');
  const project = emptyStudioProject();
  const scene = { id: randomUUID(), name: 'Opening', frameCount: 48 };
  const original = {
    id: randomUUID(),
    name: 'Shared title',
    content: { kind: 'text', text: 'Original artwork' },
  } as const;
  const replacement = {
    id: randomUUID(),
    name: 'Alternative title',
    content: {
      kind: 'text',
      text: 'Alternative artwork',
      intrinsicSize: { widthPx: 210, heightPx: 66 },
    },
  } as const;
  project.scenes.push(scene);
  project.stageFrame = { widthPx: 420, heightPx: 200, background: '#ffffff' };
  project.cast.push(original, replacement, {
    id: randomUUID(),
    name: 'Incompatible Chart source',
    content: { kind: 'chartNode' },
  });
  for (const [index, name] of ['First animation', 'Second animation'].entries()) {
    const channelId = randomUUID();
    const spriteId = randomUUID();
    project.channels.push({ id: channelId, sceneId: scene.id, name });
    project.sprites.push({
      id: spriteId,
      castId: original.id,
      name,
      opacity: 1,
      transform: { xPx: 15 + index * 190, yPx: 45, widthPx: 160, heightPx: 56, rotationRad: 0 },
    });
    project.spans.push({ id: randomUUID(), channelId, spriteId, firstFrame: 0, endFrame: 30 });
  }
  const [first, second] = project.sprites;
  const [firstSpan] = project.spans;
  project.spans.push({ ...firstSpan, id: randomUUID(), firstFrame: 32, endFrame: 45 });
  project.tracks = [
    {
      id: randomUUID(),
      spanId: firstSpan.id,
      property: 'position',
      keyframes: [
        { id: randomUUID(), frame: 0, value: { xPx: 15, yPx: 45 }, easing: 'ease-out' },
        { id: randomUUID(), frame: 15, value: { xPx: 15, yPx: 90 } },
      ],
    },
  ];
  const definition = {
    id: randomUUID(),
    name: 'Set title opacity',
    version: 4,
    source:
      'parameter amount as number\non spriteActivated\n  set opacity of sprite to amount\nend',
  };
  const library = { definitions: [definition], bindings: [] };
  project.behaviorInstances = project.sprites.map(({ id }, index) => ({
    id: randomUUID(),
    spriteId: id,
    definitionId: definition.id,
    enabled: false,
    parameters: { amount: 65 + index * 10 },
  }));
  graph.diagram.settings.behaviors = library;
  graph.diagram.settings.studio = project;
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };

  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'stage-cast-member-change.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('ArrowRight');
  await expect(playhead).toHaveAttribute('aria-valuenow', '1');
  const stage = page.locator('.studio-dock-stage');
  const firstArtwork = stage.locator(`[data-sprite-id="${first.id}"]`);
  const secondArtwork = stage.locator(`[data-sprite-id="${second.id}"]`);
  await expect(firstArtwork).toHaveAttribute('data-span-id', firstSpan.id);
  await firstArtwork
    .getByRole('button', { name: 'Select sprite First animation', exact: true })
    .click();
  const inspectorPanel = page.getByRole('region', { name: 'Inspector panel', exact: true });
  if (!(await inspectorPanel.isVisible())) {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
  }
  const inspector = inspectorPanel.getByRole('complementary', {
    name: 'Sprite Inspector',
    exact: true,
  });
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const replacementTile = cast.getByRole('button', { name: replacement.name, exact: true });
  const source = inspector.getByRole('combobox', { name: 'Cast member', exact: true });
  await expect(source).toHaveValue(original.id);
  await expect(source.getByRole('option')).toHaveText([replacement.name, original.name]);
  const before = authored(await exportStudio(page));

  await source.selectOption(replacement.id);
  await expect(source).toHaveValue(replacement.id);
  await expect(replacementTile).toHaveAttribute('aria-pressed', 'true');
  await expect(firstArtwork.getByText(replacement.content.text, { exact: true })).toBeVisible();
  await expect(firstArtwork).toHaveAttribute('data-selected', 'true');
  await expect(firstArtwork).toHaveAttribute('data-span-id', firstSpan.id);
  await expect(playhead).toHaveAttribute('aria-valuenow', '1');
  await expect(secondArtwork.getByText(original.content.text, { exact: true })).toBeVisible();
  const changed = await exportStudio(page);
  expect(authored(changed)).toEqual({
    ...before,
    sprites: [{ ...before.sprites[0], castId: replacement.id }, before.sprites[1]],
  });
  expect(changed.graph.diagram.settings.behaviors).toEqual(library);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(source).toHaveValue(original.id);
  await expect(firstArtwork.getByText(original.content.text, { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(before);

  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(source).toHaveValue(replacement.id);
  await expect(firstArtwork.getByText(replacement.content.text, { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(changed));

  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(firstArtwork.getByText(replacement.content.text, { exact: true })).toBeVisible();
  await expect(secondArtwork.getByText(original.content.text, { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(changed));
});

test('relinks one timed Stage sprite and rejects a retry against a newer Chart link', async ({
  context,
  page,
}) => {
  const file = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(file, 'utf8')) as StudioEnvelope;
  const { graph } = envelope;
  const project = authored(envelope);
  const [intake, review] = graph.nodes;
  const other = newNode(graph.diagram.id, { title: 'Archive' });
  graph.nodes.push(other);
  const [first, second] = project.sprites;
  const [span] = project.spans;
  project.tracks = [
    {
      id: randomUUID(),
      spanId: span.id,
      property: 'opacity',
      keyframes: [{ id: randomUUID(), frame: 3, value: 0.6 }],
    },
  ];
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'relink-stage-chart.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const artwork = (tab: Page) => tab.locator(`.studio-dock-stage [data-sprite-id="${first.id}"]`);
  const inspector = (tab: Page) =>
    tab.getByRole('complementary', { name: 'Sprite Inspector', exact: true });
  const link = (tab: Page) =>
    inspector(tab).getByRole('combobox', { name: 'Linked Chart node', exact: true });
  const selectSprite = async (tab: Page) => {
    const playhead = tab.getByRole('slider', { name: 'Score playhead', exact: true });
    await playhead.press('ArrowRight');
    await expect(playhead).toHaveAttribute('aria-valuenow', '1');
    await expect(artwork(tab)).toHaveAttribute('data-span-id', span.id);
    await artwork(tab)
      .getByRole('button', { name: `Select sprite ${first.name}`, exact: true })
      .click();
    await expect(link(tab)).toBeVisible();
  };
  await selectSprite(page);
  await expect(link(page)).toHaveValue(intake.id);
  await expect(link(page).getByRole('option', { name: 'No linked Chart node' })).toHaveCount(0);
  const before = authored(await exportStudio(page));

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await link(page).selectOption(review.id);
  const localInspector = inspector(page);
  const retry = localInspector.getByRole('button', {
    name: 'Retry Linked Chart node save',
    exact: true,
  });
  const discard = localInspector.getByRole('button', {
    name: 'Discard Linked Chart node draft',
    exact: true,
  });
  await expect(retry).toBeVisible();
  await expect(localInspector.getByRole('alert')).toContainText('Linked Chart node (Review)');
  await expect(artwork(page).getByText(intake.title, { exact: true })).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(before);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await selectSprite(sibling);
    await link(sibling).selectOption(other.id);
    await expect(link(sibling)).toHaveValue(other.id);
    const updated = authored(await exportStudio(sibling));
    expect(updated).toEqual({ ...before, sprites: [{ ...first, nodeId: other.id }, second] });

    await page.bringToFront();
    await expect(link(page)).toHaveValue(other.id);
    await retry.press('Enter');
    await expect(localInspector.getByRole('alert')).toContainText(
      'The saved sprite property changed',
    );
    await expect(artwork(page).getByText(other.title, { exact: true })).toBeVisible();
    expect(authored(await exportStudio(page))).toEqual(updated);
    await discard.press('Enter');
    await link(page).selectOption(review.id);
    await expect(link(page)).toHaveValue(review.id);
    await expect(artwork(page).getByText(review.title, { exact: true })).toBeVisible();
    await expect(artwork(page)).toHaveAttribute('data-selected', 'true');
    await expect(artwork(page)).toHaveAttribute('data-span-id', span.id);
    const relinked = authored(await exportStudio(page));
    expect(relinked).toEqual({ ...before, sprites: [{ ...first, nodeId: review.id }, second] });

    await page.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(link(page)).toHaveValue(other.id);
    expect(authored(await exportStudio(page))).toEqual(updated);
    await page.getByRole('button', { name: 'Redo', exact: true }).click();
    await expect(link(page)).toHaveValue(review.id);
    expect(authored(await exportStudio(page))).toEqual(relinked);
    await page.reload();
    await unlockStudioWorkspace(page, password);
    await expect(artwork(page).getByText(review.title, { exact: true })).toBeVisible();
    expect(authored(await exportStudio(page))).toEqual(relinked);
  } finally {
    await sibling.close();
  }
});

test('centers a reused Cast rectangle when placing it directly in Score', async ({ page }) => {
  await openWorkspace(page);
  const graph = blankGraph('Centered Score artwork');
  const project = emptyStudioProject();
  graph.diagram.settings.studio = project;
  const sceneId = randomUUID();
  const channelId = randomUUID();
  const castId = randomUUID();
  const original = {
    id: randomUUID(),
    castId,
    name: 'Existing rectangle',
    opacity: 1,
    transform: { xPx: 20, yPx: 10, widthPx: 100, heightPx: 40, rotationRad: 0.2 },
  };
  project.stageFrame = { widthPx: 361, heightPx: 201, background: '#ffffff' };
  project.scenes.push({ id: sceneId, name: 'Artwork', frameCount: 32 });
  project.channels.push({ id: channelId, sceneId, name: 'Foreground' });
  project.cast.push({
    id: castId,
    name: 'Reusable rectangle',
    content: { kind: 'shape', shape: 'rectangle' },
  });
  project.sprites.push(original);
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'centered-score-artwork.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(
    page.getByRole('heading', { name: graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const stage = page.locator('.studio-dock-stage');
  const closeStage = async () => {
    await page.getByRole('button', { name: 'Window', exact: true }).click();
    await page.getByRole('button', { name: 'Close Stage', exact: true }).click();
    await expect(stage).toBeHidden();
  };
  await closeStage();

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Reusable rectangle', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const lane = score.locator(`[data-channel-id="${channelId}"]`);
  await dragStudioItem(page, member, lane, { x: 0.35, y: 0.5 });
  await expect(lane.getByRole('button', { name: /^Reusable rectangle, Foreground/ })).toBeVisible();

  const dragged = authored(await exportStudio(page));
  const [unmoved, placed] = dragged.sprites;
  const centered = { xPx: 130.5, yPx: 80.5, widthPx: 100, heightPx: 40, rotationRad: 0 };
  expect(unmoved).toEqual(original);
  expect(placed.transform).toEqual(centered);
  expect(dragged.spans).toMatchObject([{ channelId, spriteId: placed.id }]);

  await member.press('Enter');
  await cast.getByRole('button', { name: 'Place at Score frame', exact: true }).press('Enter');
  await expect(stage).toBeVisible();
  const automatic = authored(await exportStudio(page));
  const keyboardSprite = automatic.sprites.find(
    ({ id }) => id !== original.id && id !== placed.id,
  )!;
  expect(keyboardSprite.transform).toEqual(centered);
  expect(automatic.spans).toContainEqual(expect.objectContaining({ spriteId: keyboardSprite.id }));
});

test('places a Chart Cast member after its last sprite was removed', async ({ page }) => {
  await openWorkspace(page);
  const projectFile = new URL('../fixtures/studio/project.json', import.meta.url);
  const source = JSON.parse(await readFile(projectFile, 'utf8')) as StudioEnvelope;
  const project = authored(source);
  project.sprites = [];
  project.spans = [];
  project.behaviorInstances = [];
  project.channels.push({
    id: randomUUID(),
    sceneId: project.scenes[0].id,
    name: 'Details',
  });
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'chart-cast-without-placements.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(source)),
  });
  await expect(
    page.getByRole('heading', { name: source.graph.diagram.name, level: 1 }),
  ).toBeVisible();
  const saved = await exportStudio(page);
  const [intake, review] = saved.graph.nodes;
  const [, detailsChannel] = authored(saved).channels;
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Intake card', exact: true });
  await member.press('Enter');
  const chartNode = cast.getByRole('combobox', { name: 'Chart node', exact: true });
  const untimed = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  const timed = cast.getByRole('button', { name: 'Place at Score frame', exact: true });
  await expect(chartNode).toBeVisible();
  await expect(chartNode).toHaveValue('');
  await expect(untimed).toBeDisabled();
  await expect(timed).toBeDisabled();
  await expect(member).toHaveAttribute('draggable', 'false');

  await chartNode.selectOption(review.id);
  await untimed.press('Enter');
  const unplaced = authored(await exportStudio(page));
  expect(unplaced.sprites).toMatchObject([{ nodeId: review.id }]);
  expect(unplaced.spans).toHaveLength(0);

  await chartNode.selectOption(intake.id);
  await dragCastMemberToStage(page, member);
  const stagePlaced = authored(await exportStudio(page));
  expect(stagePlaced.sprites.at(-1)).toMatchObject({ nodeId: intake.id });
  expect(stagePlaced.spans).toMatchObject([
    { spriteId: stagePlaced.sprites.at(-1)?.id, firstFrame: 0 },
  ]);

  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const lane = score.locator(`[data-channel-id="${detailsChannel.id}"]`);
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await member.dispatchEvent('dragstart', { dataTransfer: transfer });
  const clientX = await lane.evaluate((element) => element.getBoundingClientRect().left + 36);
  await lane.dispatchEvent('drop', { dataTransfer: transfer, clientX });
  await transfer.dispose();
  await expect(lane.getByRole('button', { name: /^Intake card, Details/ })).toBeVisible();
  const scorePlaced = authored(await exportStudio(page));
  expect(scorePlaced.spans.at(-1)).toMatchObject({
    channelId: detailsChannel.id,
    spriteId: scorePlaced.sprites.at(-1)?.id,
  });
  expect(scorePlaced.sprites.at(-1)).toMatchObject({ nodeId: intake.id });

  const playhead = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await playhead.press('Home');
  for (let step = 0; step < 3; step++) await playhead.press('PageUp');
  await expect(playhead).toHaveAttribute('aria-valuenow', '30');
  await chartNode.selectOption(review.id);
  await timed.press('Enter');
  const result = await exportStudio(page);
  const finalProject = authored(result);
  expect(finalProject.cast).toEqual(authored(saved).cast);
  expect(result.graph.nodes).toEqual(saved.graph.nodes);
  expect(finalProject.sprites.map(({ nodeId }) => nodeId)).toEqual([
    review.id,
    intake.id,
    intake.id,
    review.id,
  ]);
  expect(finalProject.spans.at(-1)).toMatchObject({
    spriteId: finalProject.sprites.at(-1)?.id,
    firstFrame: 30,
  });
});

test('imports, places, replaces, locks and reopens a shared Cast original', async ({ page }) => {
  const password = await openWorkspace(page);
  await page
    .getByRole('button', { name: /New diagram/ })
    .first()
    .click();
  await page.getByLabel('New diagram name').fill('Studio whiteboard');
  await page
    .getByRole('region', { name: 'General diagrams', exact: true })
    .getByRole('button', { name: /^Blank\b/ })
    .click();
  await page.getByRole('button', { name: 'Create diagram', exact: true }).click();
  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Cast', exact: true }).click();
  const first = await whiteboard(page, 'Queue sketch.png', '#214c6d');
  await page.getByLabel('Import image to Cast').setInputFiles(first);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'Queue sketch.png', exact: true });
  await expect(member).toBeVisible();
  await expect(cast.getByText('image/png · 0 uses')).toBeVisible();
  const remove = cast.getByRole('button', { name: 'Delete', exact: true });
  await expect(remove).toBeEnabled();
  await expect(remove).toHaveAttribute('title', 'Delete');
  await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();

  const stage = page.locator('.studio-stage');
  await cast.getByRole('button', { name: 'Place untimed on Stage' }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(1);
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await member.dispatchEvent('dragstart', { dataTransfer: transfer });
  const stageBounds = (await stage.boundingBox())!;
  await stage.dispatchEvent('drop', {
    dataTransfer: transfer,
    clientX: stageBounds.x + 65,
    clientY: stageBounds.y + 48,
  });
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  await expect(remove).toBeDisabled();

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Inspector', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Lock geometry', exact: true }).click();
  await expect(stage.locator('[data-locked="true"]')).toHaveCount(1);
  const original = authored(await exportStudio(page));
  expect(original.assets).toHaveLength(1);
  expect(original.sprites.map(({ castId }) => castId)).toEqual([
    original.cast[0].id,
    original.cast[0].id,
  ]);
  expect(original.sprites[0].transform).not.toEqual(original.sprites[1].transform);
  expect(original.spans).toMatchObject([{ spriteId: original.sprites[1].id, firstFrame: 0 }]);

  const replacement = await whiteboard(page, 'Revision.png', '#95671c');
  await cast.getByRole('button', { name: 'Replace', exact: true }).click();
  await page.getByLabel('Replacement Cast image').setInputFiles(replacement);
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${replacement.buffer.toString('base64')}`,
  );
  const replaced = authored(await exportStudio(page));
  expect(replaced.sprites).toEqual(original.sprites);
  expect(replaced.cast[0].id).toBe(original.cast[0].id);
  expect(replaced.assets).toHaveLength(1);
  expect(replaced.assets[0].id).not.toBe(original.assets[0].id);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
    'src',
    `data:image/png;base64,${first.buffer.toString('base64')}`,
  );

  await page.getByRole('button', { name: 'Window', exact: true }).click();
  await page.getByRole('button', { name: 'Open Score', exact: true }).click();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('PageUp');
  await expect(ruler).toHaveAttribute('aria-valuenow', '10');

  const fileDrop = await page.evaluateHandle((bytes) => {
    const data = Uint8Array.from(atob(bytes), (char) => char.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([data], 'Stage sketch.png', { type: 'image/png' }));
    return transfer;
  }, first.buffer.toString('base64'));
  await stage.dispatchEvent('drop', {
    dataTransfer: fileDrop,
    clientX: stageBounds.x + 120,
    clientY: stageBounds.y + 95,
  });
  await expect(cast.getByRole('button', { name: 'Stage sketch.png', exact: true })).toBeVisible();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(3);
  const direct = authored(await exportStudio(page));
  expect(direct.assets).toEqual(original.assets);
  expect(direct.cast).toHaveLength(2);
  expect(direct.cast.map(({ content }) => content)).toEqual([
    original.cast[0].content,
    original.cast[0].content,
  ]);
  const dropped = direct.sprites.find(({ castId }) => castId === direct.cast[1].id)!;
  expect(direct.spans).toMatchObject([
    ...original.spans,
    { spriteId: dropped.id, channelId: direct.channels[1].id, firstFrame: 10, endFrame: 120 },
  ]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  await page.getByLabel('Import image to Cast').setInputFiles({
    name: 'Invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not an image'),
  });
  await expect(cast.getByRole('alert')).toContainText(/image|PNG/);
  await expect(stage.locator('[data-sprite-id]')).toHaveCount(2);

  const addNode = page.getByRole('button', { name: 'Add node', exact: true });
  await addNode.click();
  await addNode.click();
  await expect(page.locator('.studio-charts .react-flow__node')).toHaveCount(2);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  const final = await exportStudio(page);
  expect(authored(final)).toEqual(original);
  expect(final.graph.nodes).toHaveLength(2);

  const invalid = structuredClone(final);
  invalid.graph.diagram.name = 'Corrupt Studio transfer';
  authored(invalid).assets[0].widthPx = 1;
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'corrupt-studio.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(invalid)),
  });
  await expect(
    page.getByText('Import failed: A Studio image does not match its saved original.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Studio whiteboard', level: 1 })).toBeVisible();
  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await expect(cast.getByText('image/png · 2 uses')).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(original);
});

for (const picker of ['Replace', 'Add image', 'Add media'] as const) {
  test(`rejects late Cast file selections after a workspace restore through ${picker}`, async ({
    context,
    page,
  }) => {
    const password = await openWorkspace(page);
    const workspaceUrl = page.url();
    const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
    await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
    await expect(
      page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
    ).toBeVisible();
    const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
    const original = await whiteboard(page, 'Backup sketch.png', '#214c6d');
    const selectedFile =
      picker === 'Add media' ? toneWav() : await whiteboard(page, 'New sketch.png', '#95671c');
    await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles(original);
    const originalMember = cast.getByRole('button', { name: original.name, exact: true });
    await originalMember.click();
    await cast.getByRole('button', { name: 'Place untimed on Stage', exact: true }).click();
    const originalFile = await exportStudio(page);
    const baseline = authored(originalFile);
    const backup = await downloadEncryptedWorkspaceBackup(page);
    await cast.getByRole('button', { name: 'Rename', exact: true }).click();
    await cast.getByLabel('Cast member name', { exact: true }).fill('Before restore');
    await cast.getByRole('button', { name: 'Save name', exact: true }).click();
    await expect(cast.getByRole('button', { name: 'Before restore', exact: true })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

    const openPicker = async () => {
      const chooser = page.waitForEvent('filechooser');
      await cast.getByRole('button', { name: picker, exact: true }).click();
      return chooser;
    };
    const pending = await openPicker();
    const sibling = await context.newPage();
    try {
      await sibling.goto(workspaceUrl);
      await unlockStudioWorkspace(sibling, password);
      await expect(
        sibling.getByRole('button', { name: 'Before restore', exact: true }),
      ).toBeVisible();
      await replaceEncryptedWorkspaceBackup(sibling, backup, password);
      await expect(originalMember).toBeVisible();

      // Supply the file to the native chooser that was opened before the restore.
      await pending.setFiles(selectedFile);
      const alert = cast.getByRole('alert');
      await expect(alert).toHaveText('The workspace changed. Select the asset file again.');
      await sibling.reload();
      await unlockStudioWorkspace(sibling, password);
      const restored = await exportStudio(sibling);
      expect(restored.graph.diagram.id).toBe(originalFile.graph.diagram.id);
      expect(authored(restored)).toEqual(baseline);

      await originalMember.click();
      const retry = await openPicker();
      await retry.setFiles(selectedFile);
      await expect(alert).toHaveCount(0);
      const name = picker === 'Replace' ? original.name : selectedFile.name;
      await expect(cast.getByRole('button', { name, exact: true })).toBeEnabled();
      const data = selectedFile.buffer.toString('base64');
      if (picker === 'Replace')
        await expect
          .poll(async () =>
            (await cast.locator('.studio-cast-image').getAttribute('src'))?.endsWith(data),
          )
          .toBe(true);
      const recovered = authored(await exportStudio(page));
      const member = recovered.cast.find((member) => member.name === name)!;
      const originals = picker === 'Add media' ? recovered.mediaAssets : recovered.assets;
      const saved = originals?.find((asset) => asset.data === data);
      expect(saved).toBeDefined();
      expect(member.content).toEqual({
        kind: picker === 'Add media' ? 'media' : 'asset',
        assetId: saved?.id,
      });
      if (picker === 'Replace') expect(member.id).toBe(baseline.cast.at(-1)?.id);
      expect(recovered.cast).toHaveLength(baseline.cast.length + (picker === 'Replace' ? 0 : 1));
      expect(recovered.sprites).toEqual(baseline.sprites);
      expect(recovered.spans).toEqual(baseline.spans);
    } finally {
      await sibling.close();
    }
  });
}

for (const kind of ['image', 'media'] as const) {
  test(`keeps a newer Cast original when a slower replacement finishes (${kind})`, async ({
    page,
    context,
  }) => {
    const name = `Replace shared Cast ${kind}`;
    const graph = blankGraph(name);
    graph.diagram.settings.studio = emptyStudioProject();
    const password = await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'concurrent-cast-original.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({ format: 'visual-nerve-studio', formatVersion: 1, graph }),
      ),
    });
    const title = page.locator('.document-title h1');
    await expect(title).toHaveText(name);
    const [original, older, newer] =
      kind === 'media'
        ? [0, 100, 220].map((offset) => ({
            ...toneWav(offset),
            name: `Shared tone ${offset}.wav`,
          }))
        : await Promise.all([
            whiteboard(page, 'Shared artwork.png', '#214c6d'),
            whiteboard(page, 'Earlier replacement.png', '#95671c'),
            whiteboard(page, 'Latest saved replacement.png', '#418a38'),
          ]);
    const cast = (tab: Page) => tab.getByRole('complementary', { name: 'Cast', exact: true });
    const member = (tab: Page) =>
      cast(tab).getByRole('button', { name: original.name, exact: true });
    const saved = (tab: Page) => tab.getByRole('status').filter({ hasText: /^Saved$/ });
    const replaceButton = (tab: Page) =>
      cast(tab).getByRole('button', { name: 'Replace', exact: true });
    const pauseReplacement = async (tab: Page, file: typeof original) => {
      await tab.evaluate((fileName) => {
        delete document.documentElement.dataset.castReplacement;
        const read = File.prototype.arrayBuffer;
        const gate = new Promise<void>((release) =>
          document.addEventListener('release-cast-replacement', () => release(), { once: true }),
        );
        File.prototype.arrayBuffer = async function (this: File) {
          if (this.name === fileName) {
            File.prototype.arrayBuffer = read;
            document.documentElement.dataset.castReplacement = 'reading';
            await gate;
          }
          return read.call(this);
        };
      }, file.name);
      await member(tab).click();
      await replaceButton(tab).click();
      await cast(tab).getByLabel(`Replacement Cast ${kind}`, { exact: true }).setInputFiles(file);
      await expect(tab.locator('html')).toHaveAttribute('data-cast-replacement', 'reading');
    };
    const finishReplacement = (tab: Page) =>
      tab.evaluate(() => document.dispatchEvent(new Event('release-cast-replacement')));
    const renameProject = async (tab: Page, name: string) => {
      await tab.locator('.document-title h1').getByRole('button').click();
      const rename = tab.getByRole('textbox', { name: 'Project name', exact: true });
      await rename.fill(name);
      await rename.press('Enter');
      await expect(title).toHaveText(name);
    };
    const originals = (project: ReturnType<typeof authored>) =>
      kind === 'media' ? project.mediaAssets : project.assets;
    const hash = ({ buffer }: typeof original) => createHash('sha256').update(buffer).digest('hex');
    await cast(page)
      .getByLabel(kind === 'media' ? 'Import audio or video to Cast' : 'Import image to Cast', {
        exact: true,
      })
      .setInputFiles(original);
    await expect(member(page)).toBeVisible();
    await expect(saved(page)).toBeVisible();
    const initial = authored(await exportStudio(page));
    const sibling = await context.newPage();
    try {
      await sibling.goto(page.url());
      await unlockStudioWorkspace(sibling, password);
      await expect(member(sibling)).toBeVisible();
      await pauseReplacement(page, older);
      await pauseReplacement(sibling, newer);
      await finishReplacement(sibling);
      await expect(replaceButton(sibling)).toBeEnabled();
      await expect(saved(sibling)).toBeVisible();
      const current = authored(await exportStudio(sibling));
      expect(originals(current)?.map(({ sha256 }) => sha256)).toEqual([hash(newer)]);
      await renameProject(sibling, 'New Cast original is saved');

      await finishReplacement(page);
      await expect(page.getByRole('alert')).toHaveText(
        'This Cast original changed. Select the replacement file again.',
      );
      await expect(replaceButton(page)).toBeEnabled();
      await sibling.reload();
      await unlockStudioWorkspace(sibling, password);
      await expect(sibling.locator('.document-title h1')).toHaveText('New Cast original is saved');
      const reopened = await exportStudio(sibling);
      expect(reopened.graph.diagram.id).toBe(graph.diagram.id);
      expect(authored(reopened)).toEqual(current);
      expect(authored(reopened).cast[0].id).toBe(initial.cast[0].id);

      await pauseReplacement(page, older);
      await renameProject(sibling, 'Renamed without changing the Cast original');
      await finishReplacement(page);
      await expect(replaceButton(page)).toBeEnabled();
      await expect(saved(page)).toBeVisible();
      const updated = authored(await exportStudio(page));
      expect(originals(updated)?.map(({ sha256 }) => sha256)).toEqual([hash(older)]);
      expect(updated.cast[0].id).toBe(initial.cast[0].id);
      await page.getByRole('button', { name: 'Undo', exact: true }).click();
      expect(authored(await exportStudio(page))).toEqual(current);
    } finally {
      await finishReplacement(page);
      await finishReplacement(sibling);
      await sibling.close();
    }
  });
}

test('rejects an in-flight Cast image replacement after a sibling restores the same project', async ({
  context,
  page,
}) => {
  const password = await openWorkspace(page);
  const workspaceUrl = page.url();
  const name = 'Restore during an image replacement';
  const graph = blankGraph(name);
  graph.diagram.settings.studio = emptyStudioProject();
  const envelope: StudioEnvelope = { format: 'visual-nerve-studio', formatVersion: 1, graph };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'restore-cast-project.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const projectHeading = (tab: Page) => tab.getByRole('heading', { name, exact: true, level: 1 });
  await expect(projectHeading(page)).toBeVisible();

  const castPanel = (tab: Page) => tab.getByRole('complementary', { name: 'Cast', exact: true });
  const cast = castPanel(page);
  const saved = (tab: Page) => tab.getByRole('status').filter({ hasText: /^Saved$/ });
  const member = (tab: Page, name: string) =>
    castPanel(tab).getByRole('button', { name, exact: true });
  const rename = async (tab: Page, from: string, to: string) => {
    await member(tab, from).click();
    await castPanel(tab).getByRole('button', { name: 'Rename', exact: true }).click();
    await castPanel(tab).getByLabel('Cast member name', { exact: true }).fill(to);
    await castPanel(tab).getByRole('button', { name: 'Save name', exact: true }).click();
    await expect(member(tab, to)).toBeVisible();
    await expect(saved(tab)).toBeVisible();
  };
  const original = await whiteboard(page, 'Backup artwork.png', '#214c6d');
  const stale = await whiteboard(page, 'Pending replacement.png', '#95671c');
  const fresh = await whiteboard(page, 'New replacement.png', '#418a38');
  const bytes = (image: typeof original) => image.buffer.toString('base64');
  await cast.getByLabel('Import image to Cast', { exact: true }).setInputFiles(original);
  await expect(member(page, original.name)).toBeVisible();
  await expect(saved(page)).toBeVisible();
  const baseline = await exportStudio(page);
  const backup = await downloadEncryptedWorkspaceBackup(page);
  await rename(page, original.name, 'Before restore');

  const pauseReplacement = async (image: typeof original) => {
    await page.evaluate(() => {
      const decode = window.createImageBitmap;
      delete document.documentElement.dataset.pendingDecode;
      const gate = new Promise<void>((resolve) =>
        document.addEventListener('release-cast-decode', () => resolve(), { once: true }),
      );
      window.createImageBitmap = (async (...args: Parameters<typeof createImageBitmap>) => {
        window.createImageBitmap = decode;
        document.documentElement.dataset.pendingDecode = 'entered';
        await gate;
        return decode.apply(window, args);
      }) as typeof createImageBitmap;
    });
    await cast.getByRole('button', { name: 'Replace', exact: true }).click();
    await cast.getByLabel('Replacement Cast image', { exact: true }).setInputFiles(image);
    await expect(page.locator('html')).toHaveAttribute('data-pending-decode', 'entered');
  };
  const finishDecode = () =>
    page.evaluate(() => document.dispatchEvent(new Event('release-cast-decode')));
  const sibling = await context.newPage();
  try {
    await pauseReplacement(stale);
    await sibling.goto(workspaceUrl);
    await unlockStudioWorkspace(sibling, password);
    await expect(member(sibling, 'Before restore')).toBeVisible();
    await replaceEncryptedWorkspaceBackup(sibling, backup, password);
    await expect(member(page, original.name)).toBeVisible();
    const restored = await exportStudio(sibling);
    expect(restored.graph.diagram.id).toBe(baseline.graph.diagram.id);
    expect(authored(restored)).toEqual(authored(baseline));

    await finishDecode();
    await expect(page.getByRole('alert')).toHaveText(
      'The workspace changed. Select the asset file again.',
    );
    await sibling.reload();
    await unlockStudioWorkspace(sibling, password);
    await expect(projectHeading(sibling)).toBeVisible();
    expect(authored(await exportStudio(sibling))).toEqual(authored(baseline));

    await member(page, original.name).click();
    await pauseReplacement(fresh);
    await rename(sibling, original.name, 'Edit in restored workspace');
    await expect(member(page, 'Edit in restored workspace')).toBeVisible();
    await finishDecode();
    await expect(cast.locator('.studio-cast-image')).toHaveAttribute(
      'src',
      `data:image/png;base64,${bytes(fresh)}`,
    );
    await expect(saved(page)).toBeVisible();
    await sibling.reload();
    await unlockStudioWorkspace(sibling, password);
    await expect(projectHeading(sibling)).toBeVisible();
    const updated = authored(await exportStudio(sibling));
    expect(updated.assets).toMatchObject([{ data: bytes(fresh) }]);
    expect(updated.cast).toMatchObject([
      { id: authored(baseline).cast[0].id, name: 'Edit in restored workspace' },
    ]);
  } finally {
    await finishDecode();
    await sibling.close();
  }
});

test('preserves the saved project when a valid Studio file import aborts or runs out of storage', async ({
  page,
}) => {
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  const originalName = 'Studio · Shared Cast and two sprites';
  const copyName = 'Import Studio graph during transaction fault';
  const password = await openWorkspace(page);
  const file = page.getByLabel('Import file', { exact: true });
  const originalHeading = page.getByRole('heading', { name: originalName, exact: true, level: 1 });
  const copyInSidebar = page.getByRole('button', { name: copyName, exact: true });
  await file.setInputFiles(projectFile);
  await expect(originalHeading).toBeVisible();
  const artwork = await whiteboard(page, 'Quota retry artwork.png', '#99511a');
  await page.getByLabel('Import image to Cast', { exact: true }).setInputFiles(artwork);
  await expect(page.getByRole('button', { name: artwork.name, exact: true })).toBeVisible();
  const saved = await exportStudio(page);
  const original = authored(saved);
  const candidate = structuredClone(saved);
  candidate.graph.diagram.name = copyName;
  const duplicate = {
    name: 'faulted-studio-import.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(candidate)),
  };

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await test.step(`native ${fault} during colliding import`, async () => {
      await injectStudioWriteFault(page, fault);
      await file.setInputFiles(duplicate);
      await expect(page.getByText(`Import failed: ${diagnostic}`, { exact: true })).toBeVisible();
      const probe = await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe);
      expect(probe).toMatchObject({
        aborted: true,
        committed: false,
        recordSucceeded: fault === 'abort',
      });
      expect(probe?.queuedRecords).toBeGreaterThan(1);
      await expect(originalHeading).toBeVisible();
      await expect(copyInSidebar).toHaveCount(0);

      await page.reload();
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await expect(originalHeading).toBeVisible();
      const reopened = await exportStudio(page);
      expect(authored(reopened)).toEqual(original);
      expect(reopened.graph.nodes).toEqual(saved.graph.nodes);
      expect(reopened.graph.edges).toEqual(saved.graph.edges);
      expect(reopened.graph.diagram.settings.behaviors).toEqual(
        saved.graph.diagram.settings.behaviors,
      );
      await expect(copyInSidebar).toHaveCount(0);
    });
  }

  await file.setInputFiles(duplicate);
  await expect(page.getByRole('heading', { name: copyName, exact: true, level: 1 })).toBeVisible();
  const imported = await exportStudio(page);
  const copied = authored(imported);
  expect(imported.graph.diagram.id).not.toBe(saved.graph.diagram.id);
  expect(imported.graph.nodes.map(({ id }) => id)).not.toEqual(
    saved.graph.nodes.map(({ id }) => id),
  );
  expect(copied.assets).toEqual([{ ...original.assets[0], id: copied.assets[0].id }]);
  expect(copied.assets[0].id).not.toBe(original.assets[0].id);
  expect(copied.cast).toMatchObject([
    { name: original.cast[0].name, content: { kind: 'chartNode' } },
    { name: artwork.name, content: { kind: 'asset', assetId: copied.assets[0].id } },
  ]);
  expect(copied.cast.map(({ id }) => id)).not.toEqual(original.cast.map(({ id }) => id));
  expect(copied.sprites).toMatchObject(
    original.sprites.map(({ name, transform, opacity }) => ({
      name,
      transform,
      opacity,
      castId: copied.cast[0].id,
      nodeId: imported.graph.nodes[0].id,
    })),
  );
  expect(copied.channels).toMatchObject([{ sceneId: copied.scenes[0].id }]);
  expect(copied.spans).toMatchObject(
    original.spans.map(({ firstFrame, endFrame }, index) => ({
      firstFrame,
      endFrame,
      channelId: copied.channels[0].id,
      spriteId: copied.sprites[index].id,
    })),
  );
  expect(copied.behaviorInstances).toMatchObject([
    { spriteId: copied.sprites[0].id, parameters: { recipient: imported.graph.nodes[1].id } },
    { spriteId: copied.sprites[1].id, parameters: { recipient: imported.graph.nodes[0].id } },
  ]);
});

test('keeps a Cast content draft and both saved sprites after a failed write', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  const fixture = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(fixture, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const original = 'Saved shared caption';
  const revised = 'Reviewed shared caption';
  const member = project.cast[0];
  member.content = {
    kind: 'text',
    text: original,
    style: { fontSizePx: 18 },
    intrinsicSize: { widthPx: 200, heightPx: 80 },
  };
  const secondChannel = { ...project.channels[0], id: randomUUID(), name: 'Detail' };
  project.channels.push(secondChannel);
  project.spans[1] = { ...project.spans[1], channelId: secondChannel.id, firstFrame: 0 };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-cast-text.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const title = envelope.graph.diagram.name;
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const stage = page.locator('.studio-stage .studio-stage-text-content');
  await expect(stage).toHaveText([original, original]);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: member.name, exact: true }).click();
  await cast.getByRole('button', { name: 'Edit content', exact: true }).click();
  const form = page.getByRole('form', { name: 'Cast content', exact: true });
  const text = form.getByRole('textbox', { name: 'Text', exact: true });
  const save = form.getByRole('button', { name: 'Save content', exact: true });
  const before = await exportStudio(page);
  expect(authored(before).sprites.map(({ castId }) => castId)).toEqual([member.id, member.id]);
  await text.fill(revised);

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await injectStudioWriteFault(page, fault);
    await save.click();
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false, recordSucceeded: fault === 'abort' });
    await expect(form.getByRole('alert')).toHaveText(diagnostic);
    await expect(text).toHaveValue(revised);
    await expect(save).toBeEnabled();
    await expect(stage).toHaveText([original, original]);
  }

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await expect(
      sibling.getByRole('heading', { name: title, exact: true, level: 1 }),
    ).toBeVisible();
    expect(await exportStudio(sibling)).toEqual(before);
  } finally {
    await sibling.close();
  }

  await save.click();
  await expect(stage).toHaveText([revised, revised]);
  await expect(save).toBeDisabled();
  await expect(form.getByRole('alert')).toHaveCount(0);
  const after = await exportStudio(page);
  const saved = authored(after);
  expect(after.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  expect(saved).toEqual({
    ...authored(before),
    cast: [{ ...member, content: { ...member.content, text: revised } }],
  });
  expect(after.graph.diagram.settings.behaviors).toEqual(before.graph.diagram.settings.behaviors);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(stage).toHaveText([original, original]);
  expect(authored(await exportStudio(page))).toEqual(authored(before));
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(stage).toHaveText([revised, revised]);
  expect(authored(await exportStudio(page))).toEqual(saved);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(stage).toHaveText([revised, revised]);
  expect(authored(await exportStudio(page))).toEqual(saved);
});

test('keeps the Cast rename draft and saved name after a failed write', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page
    .getByLabel('Import file', { exact: true })
    .setInputFiles(fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url)));
  const before = await exportStudio(page);
  const original = authored(before).cast[0];
  const revised = 'Renamed shared Cast source';
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = (name: string) => cast.getByRole('button', { name, exact: true });
  await member(original.name).click();
  await member('Rename').click();
  const form = cast.getByRole('form', { name: 'Rename Cast member', exact: true });
  const field = form.getByRole('textbox', { name: 'Cast member name', exact: true });
  const save = form.getByRole('button', { name: 'Save name', exact: true });
  await field.fill(revised);

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await injectStudioWriteFault(page, fault);
    await save.press('Enter');
    await expect
      .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
      .toMatchObject({ aborted: true, committed: false, recordSucceeded: fault === 'abort' });
    await expect(member(original.name)).toBeVisible();
    await expect(member(revised)).toHaveCount(0);
    await expect(form.getByRole('alert')).toHaveText(diagnostic);
    await expect(field).toHaveValue(revised);
    await expect(save).toBeEnabled();
  }

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    expect(await exportStudio(sibling)).toEqual(before);
  } finally {
    await sibling.close();
  }

  await save.press('Enter');
  await expect(form).toBeHidden();
  await expect(member('Rename')).toBeFocused();
  await expect(member(revised)).toBeVisible();
  const after = await exportStudio(page);
  expect(after.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  expect(authored(after)).toEqual({
    ...authored(before),
    cast: authored(before).cast.map((item) =>
      item.id === original.id ? { ...item, name: revised } : item,
    ),
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(member(original.name)).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(member(revised)).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await expect(member(revised)).toBeVisible();
  expect(authored(await exportStudio(page))).toEqual(authored(after));
});

test('keeps an unused Cast member visible after its deletion fails to save', async ({ page }) => {
  const password = await openWorkspace(page);
  const envelope = JSON.parse(
    await readFile(new URL('../fixtures/studio/project.json', import.meta.url), 'utf8'),
  ) as StudioEnvelope;
  const original = {
    id: randomUUID(),
    name: 'Unused Cast rectangle',
    content: { kind: 'shape', shape: 'rectangle' },
  } as const;
  authored(envelope).cast.push(original);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'unused-cast.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const before = await exportStudio(page);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: original.name, exact: true });
  const remove = cast.getByRole('button', { name: 'Delete', exact: true });
  await member.click();
  await injectStudioWriteFault(page, 'abort');
  await remove.click();
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false, recordSucceeded: true });
  await expect(member).toBeVisible();
  await expect(member).toHaveAttribute('aria-pressed', 'true');
  await expect(cast.getByRole('alert')).toHaveText('Encrypted workspace transaction aborted.');
  await expect(remove).toBeEnabled();

  await remove.press('Enter');
  await expect(member).toHaveCount(0);
  const after = await exportStudio(page);
  expect(after.graph.diagram.version).toBe(before.graph.diagram.version + 1);
  expect(authored(after)).toEqual({
    ...authored(before),
    cast: authored(before).cast.filter(({ id }) => id !== original.id),
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(member).toBeVisible();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(member).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(authored(after));
});

test('preserves a newer saved Cast name when another tab submits an old draft', async ({
  page,
  context,
}) => {
  const password = await openWorkspace(page);
  await page
    .getByLabel('Import file', { exact: true })
    .setInputFiles(fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url)));
  const before = await exportStudio(page);
  const original = authored(before).cast[0];
  const cast = (tab: Page) => tab.getByRole('complementary', { name: 'Cast', exact: true });
  const action = (tab: Page, name: string) => cast(tab).getByRole('button', { name, exact: true });
  const draft = (tab: Page) => cast(tab).getByLabel('Cast member name', { exact: true });
  const rename = async (tab: Page, name: string) => {
    await action(tab, original.name).click();
    await action(tab, 'Rename').click();
    await draft(tab).fill(name);
  };
  const stale = 'Older unsaved Cast rename';
  const newer = 'Newer saved Cast name';
  await rename(page, stale);

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await rename(sibling, newer);
    await action(sibling, 'Save name').click();
    await expect(action(sibling, newer)).toBeVisible();
    await expect(action(page, newer)).toBeVisible();

    await action(page, 'Save name').click();
    const form = cast(page).getByRole('form', { name: 'Rename Cast member', exact: true });
    await expect(form.getByRole('alert')).toHaveText(
      'The saved Cast name changed. Reopen Rename to edit it.',
    );
    await expect(draft(page)).toHaveValue(stale);
    expect(await exportStudio(page)).toEqual(await exportStudio(sibling));
    expect((await exportStudio(page)).graph.diagram.version).toBe(before.graph.diagram.version + 1);
  } finally {
    await sibling.close();
  }
});

test('retries a Cast video import and cancels an audio replacement after encrypted save failures', async ({
  page,
}) => {
  await openWorkspace(page);
  const projectFile = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(projectFile);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const picker = cast.getByLabel('Import audio or video to Cast', { exact: true });
  const retryAsset = page.getByRole('button', { name: 'Retry Cast asset save', exact: true });
  const original = authored(await exportStudio(page));
  const video = await swatchVideo(page);
  const videoMember = cast.getByRole('button', { name: video.name, exact: true });

  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await picker.setInputFiles(video);
  await expect(retryAsset).toBeVisible({ timeout: 3500 });
  expect(
    await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe),
  ).toMatchObject({ aborted: true, committed: false, recordSucceeded: true });
  await expect(videoMember).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(original);
  await retryAsset.press('Enter');
  await expect(videoMember).toBeVisible();
  await expect(retryAsset).toBeHidden();
  const withVideo = authored(await exportStudio(page));
  expect(withVideo.mediaAssets).toMatchObject([
    { kind: 'video', data: video.buffer.toString('base64') },
  ]);
  expect(withVideo.sprites).toEqual(original.sprites);
  expect(withVideo.spans).toEqual(original.spans);

  const audio = toneWav();
  await picker.setInputFiles(audio);
  await cast.getByRole('button', { name: audio.name, exact: true }).click();
  await cast
    .getByRole('button', { name: 'Place audio at Score frame', exact: true })
    .press('Enter');
  await expect(
    page.getByRole('button', { name: /^Audio clip Checkout tone.wav, frames / }),
  ).toBeVisible();
  const beforeReplacement = authored(await exportStudio(page));
  const updatedAudio = { ...toneWav(200), name: 'Revision.wav' };
  const replace = cast.getByRole('button', { name: 'Replace', exact: true });
  const replacementPicker = cast.getByLabel('Replacement Cast media', { exact: true });
  await replace.click();
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await replacementPicker.setInputFiles(updatedAudio);
  await expect(retryAsset).toBeVisible({ timeout: 3500 });
  expect(
    await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe),
  ).toMatchObject({
    aborted: true,
    committed: false,
    recordSucceeded: false,
  });
  expect(authored(await exportStudio(page))).toEqual(beforeReplacement);
  await page.getByRole('button', { name: 'Cancel Cast asset save', exact: true }).press('Enter');
  await expect(retryAsset).toBeHidden();
  await expect(replace).toBeEnabled();
  expect(authored(await exportStudio(page))).toEqual(beforeReplacement);
});

test('keeps the encrypted shared Cast original after a replacement write aborts or runs out of storage', async ({
  baseURL,
  browserName,
  page,
}) => {
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : undefined;
  const origin = new URL(baseURL!).origin;
  const quotaSize = 1024 * 1024;
  await cdp?.send('Storage.overrideQuotaForOrigin', { origin, quotaSize });
  const password = await openWorkspace(page);
  const path = new URL('../fixtures/studio/project.json', import.meta.url);
  const envelope = JSON.parse(await readFile(path, 'utf8')) as StudioEnvelope;
  const project = authored(envelope);
  const original = await whiteboard(page, 'Shared original.png', '#214c6d');
  let replacement = await whiteboard(page, 'Shared revision.png', '#95671c');
  const asset = {
    id: randomUUID(),
    formatVersion: 1 as const,
    mime: 'image/png' as const,
    encoding: 'base64' as const,
    data: original.buffer.toString('base64'),
    byteLength: original.buffer.length,
    sha256: createHash('sha256').update(original.buffer).digest('hex'),
    widthPx: 520,
    heightPx: 320,
  };
  project.assets = [asset];
  const member = project.cast[0];
  member.content = { kind: 'asset', assetId: asset.id };
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'shared-cast-fault-fixture.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  const heading = page.getByRole('heading', {
    name: envelope.graph.diagram.name,
    exact: true,
    level: 1,
  });
  await expect(heading).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const chooseOriginal = cast.getByRole('button', { name: member.name, exact: true });
  const replace = cast.getByRole('button', { name: 'Replace', exact: true });
  const picker = page.getByLabel('Replacement Cast image', { exact: true });
  const preview = cast.locator('.studio-cast-image');
  const retryAsset = page.getByRole('button', { name: 'Retry Cast asset save', exact: true });
  const originalSrc = `data:image/png;base64,${asset.data}`;
  await chooseOriginal.click();
  await expect(preview).toHaveAttribute('src', originalSrc);
  const before = authored(await exportStudio(page));
  expect(before.sprites.map(({ castId }) => castId)).toEqual([member.id, member.id]);

  const ciphertext = () =>
    page.evaluate(async () => {
      const database = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('visual-nerve-studio-dev-vault');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise<unknown[]>((resolve, reject) => {
          const records = database
            .transaction('records', 'readonly')
            .objectStore('records')
            .getAll();
          records.onsuccess = () => resolve(records.result);
          records.onerror = () => reject(records.error);
        });
      } finally {
        database.close();
      }
    });

  for (const [fault, diagnostic] of [
    ['abort', 'Encrypted workspace transaction aborted.'],
    ['quota', 'Injected Studio write quota failure.'],
  ] as const) {
    await test.step(`native ${fault} during Cast replacement`, async () => {
      await chooseOriginal.click();
      await replace.click();
      const savedRecords = await ciphertext();
      await injectStudioWriteFault(page, fault);
      await picker.setInputFiles(replacement);
      await expect(page.getByRole('alert').filter({ hasText: diagnostic })).toBeVisible();
      const probe = await page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe);
      expect(probe).toMatchObject({
        aborted: true,
        committed: false,
        recordSucceeded: fault === 'abort',
      });
      expect(probe?.queuedRecords).toBeGreaterThan(0);
      expect(await ciphertext()).toEqual(savedRecords);
      await expect(preview).toHaveAttribute('src', originalSrc, { timeout: 3500 });
      await expect(retryAsset).toBeVisible();
      await expect(replace).toBeDisabled();
      expect(authored(await exportStudio(page))).toEqual(before);

      await page.reload();
      await page.getByLabel('Workspace password', { exact: true }).fill(password);
      await page.getByRole('button', { name: 'Unlock', exact: true }).click();
      await expect(heading).toBeVisible();
      await expect(preview).toHaveAttribute('src', originalSrc);
      expect(authored(await exportStudio(page))).toEqual(before);
    });
  }

  if (cdp) {
    await test.step('the browser reports its native quota error and preserves the encrypted original', async () => {
      // A valid but poorly compressible PNG exceeds the origin's test quota on its own.
      const payload = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 720;
        canvas.height = 600;
        const context = canvas.getContext('2d', { alpha: false })!;
        const pixels = context.createImageData(canvas.width, canvas.height);
        const rgb = new Uint32Array(pixels.data.buffer);
        let state = 0x9326abe;
        for (let index = 0; index < rgb.length; index++) {
          state ^= state << 13;
          state ^= state >>> 17;
          state ^= state << 5;
          rgb[index] = state | 0xff000000;
        }
        context.putImageData(pixels, 0, 0);
        return canvas.toDataURL('image/png').split(',')[1];
      });
      replacement = { ...replacement, buffer: Buffer.from(payload, 'base64') };
      expect(replacement.buffer.length).toBeGreaterThan(quotaSize);
      await chooseOriginal.click();
      await replace.click();
      const savedRecords = await ciphertext();
      try {
        await picker.setInputFiles(replacement);
        await expect(
          page.getByRole('alert').filter({
            hasText: 'Browser storage is full. Free up space and try again.',
          }),
        ).toBeVisible();
        await expect(preview).toHaveAttribute('src', originalSrc);
        expect(await ciphertext()).toEqual(savedRecords);
      } finally {
        await cdp.send('Storage.overrideQuotaForOrigin', { origin });
        await cdp.detach();
      }

      await retryAsset.click();
      await expect(preview).toHaveAttribute(
        'src',
        `data:image/png;base64,${replacement.buffer.toString('base64')}`,
      );
      await expect(retryAsset).toBeHidden();
      await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
      await expect(cast.getByRole('alert')).toHaveCount(0);
      await page.reload();
      await unlockStudioWorkspace(page, password);
      await expect(heading).toBeVisible();
    });
  } else {
    await chooseOriginal.click();
    await replace.click();
    await picker.setInputFiles(replacement);
  }

  const replacementData = replacement.buffer.toString('base64');
  await expect(preview).toHaveAttribute('src', `data:image/png;base64,${replacementData}`);
  const retried = authored(await exportStudio(page));
  expect(retried.assets).toHaveLength(1);
  expect(retried.assets[0]).toMatchObject({ data: replacementData });
  expect(retried.assets[0].id).not.toBe(asset.id);
  expect(retried.cast).toEqual([
    { ...member, content: { kind: 'asset', assetId: retried.assets[0].id } },
  ]);
  expect(retried.sprites).toEqual(before.sprites);
  expect(retried.spans).toEqual(before.spans);
  expect(retried.behaviorInstances).toEqual(before.behaviorInstances);
});
