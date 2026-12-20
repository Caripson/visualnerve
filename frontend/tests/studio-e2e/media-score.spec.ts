import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import {
  authored,
  dragStudioItem,
  exportStudio,
  openWorkspace,
  unlockStudioWorkspace,
} from './fixtures';
import {
  authorScoreMedia,
  endMediaFrame,
  firstMediaFrame,
  mediaScoreFixture,
  sampleSwatchVideo,
  toneWav,
} from './media-clip-fixtures';
import { injectStudioWriteFault, type StudioWriteTestWindow } from './studio-write-fault-fixtures';

async function openAudioProject(page: Page) {
  const { envelope, title } = await mediaScoreFixture();
  const password = await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-audio-recovery.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const tone = toneWav();
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(tone);
  const member = cast.getByRole('button', { name: tone.name, exact: true });
  await member.click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  return { password, score, cast, member, tone };
}

async function expectAudioWriteAborted(page: Page) {
  await expect
    .poll(() => page.evaluate(() => (window as StudioWriteTestWindow).studioWriteProbe))
    .toMatchObject({ aborted: true, committed: false });
}

test('preserves audio clip edits and removal until the encrypted save succeeds', async ({
  page,
}) => {
  const { cast, password, score } = await openAudioProject(page);
  await cast.getByRole('button', { name: 'Place audio at Score frame', exact: true }).click();
  const before = authored(await exportStudio(page));
  const [original] = before.audioClips!;
  const point = score.getByRole('button', {
    name: `Audio clip ${original.name}, frames ${original.firstFrame} to ${original.endFrame}`,
    exact: true,
  });
  await point.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Score audio clip', exact: true });
  const name = dialog.getByLabel('Audio track name', { exact: true });
  const first = dialog.getByLabel('Audio first frame', { exact: true });
  const end = dialog.getByLabel('Audio end frame (exclusive)', { exact: true });
  const volume = dialog.getByLabel('Audio volume (%)', { exact: true });
  const save = dialog.getByRole('button', { name: 'Save audio clip', exact: true });
  await name.fill('Voice over');
  await first.fill('9');
  await end.fill('21');
  await volume.fill('30');
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await save.click();
  await expectAudioWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 3500 });
  await expect(name).toHaveValue('Voice over');
  await expect(first).toHaveValue('9');
  await expect(end).toHaveValue('21');
  await expect(volume).toHaveValue('30');
  await expect(point).toHaveCount(1);

  await save.press('Enter');
  await expect(dialog).toBeHidden();
  const edited = score.getByRole('button', {
    name: 'Audio clip Voice over, frames 9 to 21',
    exact: true,
  });
  await expect(edited).toBeFocused();
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...before,
    audioClips: [{ ...original, name: 'Voice over', firstFrame: 9, endFrame: 21, volume: 0.3 }],
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(edited).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(saved);

  await edited.press('Enter');
  const remove = dialog.getByRole('button', { name: 'Remove audio clip', exact: true });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await remove.click();
  await expectAudioWriteAborted(page);
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(edited).toHaveCount(1);
  await remove.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(edited).toHaveCount(0);
  await expect(score.getByRole('button', { name: 'Edit Score', exact: true })).toBeFocused();
  const { audioClips, ...rest } = authored(await exportStudio(page));
  expect(audioClips ?? []).toEqual([]);
  const { audioClips: _, ...originalProject } = before;
  expect(rest).toEqual(originalProject);
});

test('retries failed Cast audio placement at the original Score frame', async ({ page }) => {
  const { cast, member, tone, score } = await openAudioProject(page);
  const before = authored(await exportStudio(page));
  const [scene] = before.scenes;
  const frame = 11;
  const placement = score.getByRole('group', { name: 'Score audio placement', exact: true });
  const end = Math.min(scene.frameCount, frame + 30);
  const point = score.getByRole('button', {
    name: `Audio clip ${tone.name}, frames ${frame} to ${end}`,
    exact: true,
  });
  await injectStudioWriteFault(page, 'quota', 'diagrams');
  await dragStudioItem(page, member, placement, { x: (frame + 0.5) / scene.frameCount, y: 0.5 });
  await expectAudioWriteAborted(page);
  const retry = page.getByRole('button', { name: 'Retry audio placement', exact: true });
  await expect(retry).toBeVisible({ timeout: 3500 });
  await expect(point).toHaveCount(0);

  const ruler = score.getByRole('slider', { name: 'Score playhead', exact: true });
  await ruler.press('End');
  await expect(ruler).toHaveAttribute('aria-valuenow', String(scene.frameCount - 1));
  await retry.press('Enter');
  await expect(retry).toBeHidden();
  await expect(point).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved.audioClips).toMatchObject([{ sceneId: scene.id, firstFrame: frame }]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);

  await ruler.press('Home');
  const place = cast.getByRole('button', { name: 'Place audio at Score frame', exact: true });
  await page.evaluate(() => delete (window as StudioWriteTestWindow).studioWriteProbe);
  await injectStudioWriteFault(page, 'abort', 'diagrams');
  await place.press('Enter');
  await expectAudioWriteAborted(page);
  await expect(retry).toBeVisible();
  await page.getByRole('button', { name: 'Cancel audio placement', exact: true }).click();
  await expect(retry).toBeHidden();
  expect(authored(await exportStudio(page))).toEqual(before);
  await place.press('Enter');
  await expect(
    score.getByRole('button', {
      name: `Audio clip ${tone.name}, frames 0 to ${Math.min(scene.frameCount, 30)}`,
      exact: true,
    }),
  ).toBeVisible();
});

test('preserves a newer saved audio clip when another tab submits an old edit', async ({
  context,
  page,
}) => {
  const { cast, password } = await openAudioProject(page);
  await cast.getByRole('button', { name: 'Place audio at Score frame', exact: true }).click();
  const [original] = authored(await exportStudio(page)).audioClips!;
  const pointName = `Audio clip ${original.name}, frames ${original.firstFrame} to ${original.endFrame}`;
  await page.getByRole('button', { name: pointName, exact: true }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Score audio clip', exact: true });
  const volume = dialog.getByLabel('Audio volume (%)', { exact: true });
  await volume.fill('30');

  const sibling = await context.newPage();
  try {
    await sibling.goto(page.url());
    await unlockStudioWorkspace(sibling, password);
    await sibling.getByRole('button', { name: pointName, exact: true }).press('Enter');
    await sibling.getByLabel('Audio track name', { exact: true }).fill('Newer mix');
    await sibling.getByRole('button', { name: 'Save audio clip', exact: true }).click();
    await expect(
      sibling.getByRole('dialog', { name: 'Edit Score audio clip', exact: true }),
    ).toBeHidden();
    const saved = authored(await exportStudio(sibling));

    await page.bringToFront();
    const updated = page.getByRole('button', {
      name: `Audio clip Newer mix, frames ${original.firstFrame} to ${original.endFrame}`,
      exact: true,
    });
    await expect(updated).toHaveCount(1);
    await expect(volume).toHaveValue('30');
    await dialog.getByRole('button', { name: 'Save audio clip', exact: true }).click();
    await expect(dialog.getByRole('alert')).toContainText('This audio clip changed');
    await expect(volume).toHaveValue('30');
    await volume.press('Escape');
    expect(authored(await exportStudio(page))).toEqual(saved);
    await updated.press('Enter');
    await expect(dialog.getByLabel('Audio track name', { exact: true })).toHaveValue('Newer mix');
    await expect(volume).toHaveValue('100');
  } finally {
    await sibling.close();
  }
});

test('keeps new Cast video placements at the original size after resizing and reopening', async ({
  page,
}) => {
  const password = await openWorkspace(page);
  const project = fileURLToPath(new URL('../fixtures/studio/project.json', import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(project);
  await expect(
    page.getByRole('heading', { name: 'Studio · Shared Cast and two sprites', level: 1 }),
  ).toBeVisible();

  // The checked-in sample is one second of synthetic 160×96 VP8 from FFmpeg's color source.
  const video = fileURLToPath(new URL('../fixtures/studio/cast-original.webm', import.meta.url));
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const member = cast.getByRole('button', { name: 'cast-original.webm', exact: true });
  const place = cast.getByRole('button', { name: 'Place untimed on Stage', exact: true });
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(video);
  await member.click();
  await place.click();
  const first = authored(await exportStudio(page));
  const { id: castId } = first.cast.find(({ name }) => name === 'cast-original.webm')!;
  const firstVideo = first.sprites.find((sprite) => sprite.castId === castId)!;
  expect(first.mediaAssets).toMatchObject([{ widthPx: 160, heightPx: 96 }]);
  expect(firstVideo.transform).toMatchObject({ widthPx: 160, heightPx: 96 });

  const stage = page.locator('.studio-stage');
  const width = stage.getByRole('button', {
    name: 'Resize width of cast-original.webm',
    exact: true,
  });
  await width.press('Shift+ArrowRight');
  await width.press('Shift+ArrowRight');
  const resized = authored(await exportStudio(page)).sprites.find(({ id }) => id === firstVideo.id);
  expect(resized?.transform).toMatchObject({ widthPx: 180, heightPx: 96 });

  await page.reload();
  await page.getByLabel('Workspace password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Unlock', exact: true }).click();
  await member.click();
  await place.click();
  const reused = authored(await exportStudio(page));
  expect(reused.mediaAssets).toEqual(first.mediaAssets);
  expect(reused.cast).toEqual(first.cast);
  const videos = reused.sprites.filter((sprite) => sprite.castId === castId);
  expect(videos).toHaveLength(2);
  expect(videos[0]).toEqual(resized);
  expect(videos[1].transform).toMatchObject({ widthPx: 160, heightPx: 96 });
});

test('drags Cast audio to an exact Score frame without creating a Stage sprite', async ({
  page,
}) => {
  const { envelope, title } = await mediaScoreFixture();
  const scene = { id: randomUUID(), name: 'Audio scene', frameCount: 28 };
  authored(envelope).scenes.push(scene);
  await openWorkspace(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'score-audio-drop.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(envelope)),
  });
  await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  await score.getByRole('combobox', { name: 'Scene to edit', exact: true }).selectOption(scene.id);
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const tone = toneWav();
  await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(tone);
  const member = cast.getByRole('button', { name: tone.name, exact: true });
  await expect(member).toBeEnabled();
  await expect(member).toHaveAttribute('draggable', 'true');
  const before = authored(await exportStudio(page));
  const addedCast = before.cast.find(({ name }) => name === tone.name)!;
  const placement = score.getByRole('group', { name: 'Score audio placement', exact: true });
  const preview = page.getByRole('button', { name: 'Preview Stage', exact: true });
  await preview.click();
  await expect(placement).toHaveCount(0);
  await expect(member).toHaveAttribute('draggable', 'false');
  await preview.click();

  const frame = 11;
  await dragStudioItem(page, member, placement, { x: (frame + 0.5) / scene.frameCount, y: 0.5 });
  const dropped = score.getByRole('button', {
    name: `Audio clip ${tone.name}, frames ${frame} to ${scene.frameCount}`,
    exact: true,
  });
  await expect(dropped).toBeVisible();
  const saved = authored(await exportStudio(page));
  expect(saved).toEqual({
    ...before,
    audioClips: [
      {
        id: expect.any(String),
        sceneId: scene.id,
        castId: addedCast.id,
        name: tone.name,
        firstFrame: frame,
        endFrame: scene.frameCount,
        volume: 1,
      },
    ],
  });

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(dropped).toHaveCount(0);
  expect(authored(await exportStudio(page))).toEqual(before);
  await member.press('Enter');
  await cast
    .getByRole('button', { name: 'Place audio at Score frame', exact: true })
    .press('Enter');
  await expect(
    score.getByRole('button', {
      name: `Audio clip ${tone.name}, frames 0 to ${scene.frameCount}`,
      exact: true,
    }),
  ).toBeVisible();
});

test.describe('Score audio editing', () => {
  test.use({ hasTouch: true });

  test('edits an audio clip directly from Score without changing the paused run', async ({
    page,
  }) => {
    const { envelope, title } = await mediaScoreFixture(true);
    await openWorkspace(page);
    await page.getByLabel('Import file', { exact: true }).setInputFiles({
      name: 'edit-score-audio.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(envelope)),
    });
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
    const tone = toneWav();
    await cast.getByLabel('Import audio or video to Cast', { exact: true }).setInputFiles(tone);
    await cast.getByRole('button', { name: tone.name, exact: true }).click();
    await cast.getByRole('button', { name: 'Place audio at Score frame', exact: true }).click();
    const before = authored(await exportStudio(page));
    const [original] = before.audioClips!;

    const score = page.getByRole('region', { name: 'Score panel', exact: true });
    const controls = score.getByRole('region', { name: 'Score controls', exact: true });
    await controls.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(controls.getByText('Waiting for first-media', { exact: true })).toBeVisible();
    await controls.getByRole('button', { name: 'Pause', exact: true }).click();
    await expect(controls.getByText('Paused', { exact: true })).toBeVisible();
    const liveFrame = controls.getByText(/^Live frame /);
    const clock = controls.getByText(/^Simulation /);
    const savedFrame = await liveFrame.innerText();
    const savedClock = await clock.innerText();

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.studio-dock')).toHaveAttribute('data-studio-compact', 'true');
    if (!(await score.isVisible())) {
      await page.getByRole('button', { name: 'Window', exact: true }).tap();
      await page.getByRole('button', { name: 'Open Score', exact: true }).tap();
    }
    const audio = (name: string, start: number, end: number) =>
      score.getByRole('button', {
        name: `Audio clip ${name}, frames ${start} to ${end}`,
        exact: true,
      });
    const clip = audio(original.name, original.firstFrame, original.endFrame);
    const editor = page.getByRole('dialog', { name: 'Edit Score audio clip', exact: true });
    await clip.tap();
    await expect(editor).toBeVisible();
    const first = editor.getByRole('spinbutton', { name: 'Audio first frame', exact: true });
    const end = editor.getByRole('spinbutton', {
      name: 'Audio end frame (exclusive)',
      exact: true,
    });
    const save = editor.getByRole('button', { name: 'Save audio clip', exact: true });
    await expect(first).toHaveValue(String(original.firstFrame));
    await expect(first).toBeFocused();
    await first.fill('18');
    await end.fill('14');
    await save.tap();
    await expect(editor.getByRole('alert')).toContainText(
      'An audio clip must end after it starts.',
    );
    await first.press('Escape');
    await expect(editor).toBeHidden();
    await expect(clip).toBeFocused();

    await clip.press('Enter');
    await expect(first).toHaveValue(String(original.firstFrame));
    await expect(end).toHaveValue(String(original.endFrame));
    const renamed = 'Voice over';
    await editor.getByRole('textbox', { name: 'Audio track name', exact: true }).fill(renamed);
    await first.fill('9');
    await end.fill('21');
    await editor.getByRole('spinbutton', { name: 'Audio volume (%)', exact: true }).fill('30');
    await save.press('Enter');
    const edited = audio(renamed, 9, 21);
    await expect(editor).toBeHidden();
    await expect(edited).toBeFocused();
    await expect(liveFrame).toHaveText(savedFrame);
    await expect(clock).toHaveText(savedClock);

    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator('.studio-dock')).not.toHaveAttribute('data-studio-compact', 'true');
    expect(authored(await exportStudio(page))).toEqual({
      ...before,
      audioClips: [{ ...original, name: renamed, firstFrame: 9, endFrame: 21, volume: 0.3 }],
    });

    await edited.press('Enter');
    const remove = editor.getByRole('button', { name: 'Remove audio clip', exact: true });
    await expect(remove.locator('svg[aria-hidden="true"]')).toBeVisible();
    await remove.tap();
    await expect(editor).toBeHidden();
    await expect(edited).toHaveCount(0);
    await expect(score.getByRole('button', { name: 'Edit Score', exact: true })).toBeFocused();
    await expect(liveFrame).toHaveText(savedFrame);
    await expect(clock).toHaveText(savedClock);
    expect(authored(await exportStudio(page)).audioClips ?? []).toEqual([]);
  });
});

test('authors WAV and video, and follows held, previewed, and reset Score positions', async ({
  page,
}) => {
  const fixture = await mediaScoreFixture(true);
  const { wav, video, saved } = await authorScoreMedia(page, fixture, { dragVideoToStage: true });
  const project = authored(saved);
  const tone = project.cast.find(({ name }) => name === wav.name)!;
  const swatches = project.cast.find(({ name }) => name === video.name)!;
  const sprite = project.sprites.find(({ castId }) => castId === swatches.id)!;
  expect(project.mediaAssets).toMatchObject([
    { mime: wav.mimeType, durationMs: 1000, data: wav.buffer.toString('base64') },
    {
      mime: video.mimeType,
      durationMs: 1000,
      widthPx: 48,
      heightPx: 32,
      data: video.buffer.toString('base64'),
    },
  ]);
  expect(project.audioClips).toMatchObject([
    { castId: tone.id, firstFrame: firstMediaFrame, endFrame: endMediaFrame, volume: 0.45 },
  ]);
  expect(project.spans).toContainEqual(
    expect.objectContaining({
      spriteId: sprite.id,
      channelId: fixture.channelId,
      firstFrame: firstMediaFrame,
      endFrame: endMediaFrame,
      mediaVolume: 0.4,
    }),
  );

  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await cast.getByRole('button', { name: wav.name, exact: true }).click();
  await cast.getByText('Preview media', { exact: true }).click();
  const castAudio = cast.locator('audio[aria-label="Cast audio preview"]');
  await expect(castAudio).toHaveAttribute('src', /^blob:/);
  const waveform = await castAudio.evaluate(async (element: HTMLAudioElement) => {
    const bytes = await (await fetch(element.src)).arrayBuffer();
    const clip = await new OfflineAudioContext(1, 1, 16_000).decodeAudioData(bytes);
    const pcm = clip.getChannelData(0);
    const crossings = (firstSample: number) => {
      let total = 0;
      for (let i = firstSample + 1; i < firstSample + 1600; i++) {
        if (pcm[i - 1] <= 0 && pcm[i] > 0) total++;
      }
      return total;
    };
    return { seconds: clip.duration, frequencies: [crossings(1600), crossings(9600)] };
  });
  expect(waveform).toEqual({ seconds: 1, frequencies: [44, 88] });
  await cast.getByText('Preview media', { exact: true }).click();

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  const stageVideo = studio.locator(`[data-sprite-id="${sprite.id}"] video`);
  const scoreAudio = studio.locator(':scope > audio');
  const seek = async (frame: number) => {
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await controls.getByRole('button', { name: 'Preview', exact: true }).click();
    await expect(
      controls.getByText(`Previewing Checkout, frame ${frame}`, { exact: true }),
    ).toBeVisible();
  };
  const leave = controls.getByRole('button', { name: 'Return to live Score', exact: true });
  const videoAt = async (seconds: number, color: 'red' | 'green' | 'blue') => {
    await expect
      .poll(() => sampleSwatchVideo(stageVideo))
      .toMatchObject({
        width: 48,
        height: 32,
        duration: 1,
        paused: true,
        volume: 0.4,
        color,
      });
    await expect
      .poll(async () => (await sampleSwatchVideo(stageVideo)).time)
      .toBeCloseTo(seconds, 2);
  };
  const audioAt = async (seconds: number) => {
    await expect(scoreAudio).toHaveCount(1);
    await expect
      .poll(() =>
        scoreAudio.evaluate((audio: HTMLAudioElement) => ({
          paused: audio.paused,
          volume: audio.volume,
          duration: audio.duration,
        })),
      )
      .toEqual({ paused: true, volume: 0.45, duration: 1 });
    await expect
      .poll(() => scoreAudio.evaluate((audio: HTMLAudioElement) => audio.currentTime))
      .toBeCloseTo(seconds, 2);
  };
  await seek(17);
  await videoAt(11 / 30, 'green');
  await expect(scoreAudio).toHaveCount(0);
  await seek(9);
  await videoAt(0.1, 'red');
  await seek(endMediaFrame);
  await expect(stageVideo).toHaveCount(0);
  await leave.click();

  const clock = controls.getByText(/^Simulation /);
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for first-media', { exact: true })).toBeVisible();
  await expect(controls.getByText('Live frame 12', { exact: true })).toBeVisible();
  await videoAt(0.2, 'red');
  await audioAt(0.2);
  const whileWaiting = Number((await clock.textContent())?.split(' ')[1]);
  await expect
    .poll(async () => Number((await clock.textContent())?.split(' ')[1]))
    .toBeGreaterThan(whileWaiting);
  await videoAt(0.2, 'red');
  await audioAt(0.2);
  await controls.getByRole('button', { name: 'Hold Score', exact: true }).click();
  await expect(controls.getByText(/Score held/)).toBeVisible();

  await controls.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect(controls.getByRole('status').filter({ hasText: /^Paused/ })).toBeVisible();
  const pausedTime = await clock.textContent();
  await seek(17);
  await videoAt(11 / 30, 'green');
  await expect(scoreAudio).toHaveCount(0);
  await expect(clock).toHaveText(pausedTime!);
  await leave.click();
  await expect(controls.getByText('Live frame 12', { exact: true })).toBeVisible();
  await videoAt(0.2, 'red');
  await audioAt(0.2);
  await expect(clock).toHaveText(pausedTime!);

  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for first-media', { exact: true })).toBeVisible();
  await controls
    .getByRole('combobox', { name: 'Score marker', exact: true })
    .selectOption(fixture.blueMarker.id);
  await controls.getByRole('button', { name: 'Go to marker', exact: true }).click();
  await expect(controls.getByText('Live frame 24', { exact: true })).toBeVisible();
  await expect(controls.getByText(/^Waiting for /)).toHaveCount(0);
  await expect(controls.getByText(/Score held/)).toBeVisible();
  await videoAt(0.6, 'blue');
  await audioAt(0.6);
  const whileHeld = Number((await clock.textContent())?.split(' ')[1]);
  await expect
    .poll(async () => Number((await clock.textContent())?.split(' ')[1]))
    .toBeGreaterThan(whileHeld);
  await expect(controls.getByText('Live frame 24', { exact: true })).toBeVisible();
  await videoAt(0.6, 'blue');
  await audioAt(0.6);

  await controls.getByRole('button', { name: 'Resume Score', exact: true }).click();
  await expect(controls.getByText('Waiting for last-media', { exact: true })).toBeVisible();
  await expect(
    controls.getByText(`Live frame ${fixture.secondWaitFrame}`, { exact: true }),
  ).toBeVisible();
  await videoAt(0.7, 'blue');
  await audioAt(0.7);

  await controls.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(controls.getByText('Ready', { exact: true })).toBeVisible();
  await expect(clock).toHaveText('Simulation 0.000 s');
  await expect(stageVideo).toHaveCount(0);
  await expect(scoreAudio).toHaveCount(0);
  expect(await exportStudio(page)).toEqual(saved);
});

test('edits source in and out on Score and plays the saved excerpts from the original Cast media', async ({
  page,
}) => {
  const fixture = await mediaScoreFixture(true);
  const { password, wav, saved } = await authorScoreMedia(page, fixture);
  const before = authored(saved);
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const selected = score.getByRole('form', { name: 'Selected Score span', exact: true });
  const sourceIn = selected.getByLabel('Source in (frames)', { exact: true });
  const sourceOut = selected.getByLabel('Source out (exclusive)', { exact: true });
  const end = selected.getByLabel('End frame (exclusive)', { exact: true });
  await expect(sourceIn).toHaveValue('0');
  await expect(sourceOut).toHaveValue('30');
  await sourceIn.fill('12');
  await expect(end).toHaveValue('36');
  await sourceOut.fill('24');
  await expect(end).toHaveValue('18');
  await selected.getByLabel('Video volume (%)').fill('32');
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: 1150, height: 800 });
  const apply = selected.getByRole('button', { name: 'Apply range', exact: true });
  await expect(apply).toBeInViewport({ ratio: 0.95 });
  await apply.click();
  await page.setViewportSize(viewport);
  await expect(selected.getByRole('button', { name: 'Apply range', exact: true })).toBeDisabled();
  const picture = authored(await exportStudio(page));
  const span = (project: typeof picture) =>
    project.spans.find(({ channelId }) => channelId === fixture.channelId);
  expect(span(picture)).toEqual({
    ...span(before),
    sourceOffsetFrames: 12,
    endFrame: 18,
    mediaVolume: 0.32,
  });
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(before);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect(authored(await exportStudio(page))).toEqual(picture);

  await score
    .getByRole('button', { name: `Audio clip ${wav.name}, frames 6 to 36`, exact: true })
    .press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit Score audio clip', exact: true });
  const first = dialog.getByLabel('Source in (frames)', { exact: true });
  const out = dialog.getByLabel('Source out (exclusive)', { exact: true });
  await first.fill('8');
  await expect(dialog.getByLabel('Audio end frame (exclusive)')).toHaveValue('36');
  await out.fill('20');
  await expect(dialog.getByLabel('Audio end frame (exclusive)')).toHaveValue('18');
  await dialog.getByLabel('Audio end frame (exclusive)').fill('19');
  await expect(out).toHaveValue('21');
  await dialog.getByRole('button', { name: 'Save audio clip', exact: true }).click();
  await expect(dialog).toBeHidden();
  const trimmed = authored(await exportStudio(page));
  expect(trimmed).toEqual({
    ...picture,
    audioClips: [{ ...picture.audioClips![0], offsetFrames: 8, endFrame: 19 }],
  });
  expect(trimmed.mediaAssets).toEqual(before.mediaAssets);
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(trimmed);

  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(controls.getByText('Waiting for first-media', { exact: true })).toBeVisible();
  const studio = page.getByRole('region', { name: 'Studio', exact: true });
  const video = studio.locator(`[data-sprite-id="${span(trimmed)!.spriteId}"] video`);
  await expect
    .poll(() => sampleSwatchVideo(video))
    .toMatchObject({
      color: 'blue',
      time: 0.6,
      paused: true,
      volume: 0.32,
    });
  const sound = studio.locator(':scope > audio');
  await expect
    .poll(() => sound.evaluate((element: HTMLAudioElement) => element.currentTime))
    .toBeCloseTo(14 / 30, 2);
  await expect(sound).toHaveJSProperty('paused', true);
});
test('authors Cast cue points at the playhead and preserves them across an encrypted reopen', async ({
  page,
}) => {
  const { cast, password, member, tone } = await openAudioProject(page);
  const preview = cast.getByText('Preview media', { exact: true });
  await preview.click();
  const cues = cast.getByRole('group', { name: 'Media cue points' });
  const playhead = cues.getByLabel('Cue playhead (ms)');
  const button = (name: string) => cues.getByRole('button', { name, exact: true });
  const time = cues.getByLabel('Cue time (ms)');
  const name = cues.getByLabel('Cue name');
  await playhead.press('Home');
  await playhead.press('ArrowRight');
  await button('Add cue at playhead').click();
  await expect(time).toHaveValue('1');
  await name.fill('Hamnen');
  await time.fill('500');
  await button('Save cue point').click();
  await expect(button('Go to cue 1')).toContainText('Hamnen');
  await button('Add cue at playhead').click();
  await time.fill('500');
  await expect(button('Save cue point')).toBeDisabled();
  await time.fill('100');
  await button('Save cue point').click();
  await expect(button('Go to cue 2')).toContainText('Hamnen');
  await button('Go to cue 1').click();
  await expect(playhead).toHaveValue('100');
  await button('Edit cue 2').click();
  await name.fill('Fyr');
  await button('Save cue point').click();
  await expect(button('Go to cue 2')).toContainText('Fyr');
  const content = async () =>
    authored(await exportStudio(page)).cast.find((item) => item.name === tone.name)?.content;
  await expect.poll(content).toMatchObject({
    cuePoints: [
      { timeMs: 100, name: '' },
      { timeMs: 500, name: 'Fyr' },
    ],
  });
  await page.reload();
  await unlockStudioWorkspace(page, password);
  await member.click();
  await preview.click();
  await button('Go to cue 2').click();
  await expect(playhead).toHaveValue('500');
  await button('Edit cue 1').click();
  await button('Delete cue point').click();
  await expect(button('Go to cue 1')).toContainText('Fyr');
  expect(await content()).toMatchObject({ cuePoints: [{ timeMs: 500, name: 'Fyr' }] });
});
