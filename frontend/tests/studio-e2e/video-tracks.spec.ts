import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { getStudioProject } from '../../src/studio/document';
import { test, expect, type Locator } from '@playwright/test';
import { exportStudio, openWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';
import { checkImportedMovie } from './movie-example';
import { mediaTransport } from './media-transport-fixtures';
import { crossingMovie } from './video-track-movie';
import { stageMouse } from './stage-mouse';

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });
test('switches captions and soundtrack and freezes only the picture in Studio and the offline Player', async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(120000);
  const source = await browser.newPage({ baseURL });
  await openWorkspace(source);
  const { envelope } = await mediaTransport(source);
  await source.close();
  const demo = crossingMovie(getStudioProject(envelope.graph)!.mediaAssets!);
  async function exercise(stage: Locator, controls: Locator) {
    const page = stage.page();
    const video = stage.locator('video[data-audio-track]');
    const music = stage.locator('audio[data-video-audio-track="3"]');
    const cc = stage.locator('[data-video-caption]');
    const audio = page.getByLabel('Audio · Kvällstur', { exact: true });
    const text = page.getByLabel('Captions · Kvällstur', { exact: true });
    await button(controls, 'Play').click();
    await expect(audio).toHaveValue('3');
    await expect(text).toHaveValue('4');
    await expect(cc).toHaveAttribute('aria-label', /Färjan|Solen|Nästa/);
    await expect
      .poll(() =>
        music.evaluate(
          (a: HTMLAudioElement) =>
            !a.paused && a.readyState >= 2 && a.currentTime > 0 && !a.muted && a.volume > 0,
        ),
      )
      .toBe(true);
    await expect(video).toHaveJSProperty('muted', true);
    const move = await stageMouse(page, stage, 624, 410);
    async function press(x: number) {
      await move(x, 365);
      await page.mouse.down();
      await page.mouse.up();
    }
    await press(295);
    await expect(cc).toHaveAttribute('aria-label', 'Färjan lämnar hamnen.');
    await press(95);
    await expect(video).toHaveAttribute('data-frozen-time-ms', /\d+/);
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.paused && !v.seeking))
      .toBe(true);
    const still = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
    await expect(cc).toHaveAttribute('aria-label', 'Solen går ner över sundet.');
    expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(still, 2);
    await press(95);
    await expect(video).not.toHaveAttribute('data-frozen-time-ms', /\d+/);
    await press(501);
    await expect(text).toHaveValue('5');
    await expect(cc).toHaveAttribute('aria-label', /ferry|Sunset|Next/);
    await expect(music).toHaveCount(0);
    await text.selectOption({ label: 'Off' });
    await expect(cc).toHaveCount(0);
    await audio.selectOption({ label: 'Kvällsvals' });
    await expect(music).toHaveCount(1);
    await expect
      .poll(() =>
        stage.evaluate((el) => {
          const v = el.querySelector<HTMLVideoElement>('video[data-audio-track]')!;
          const a = el.querySelector<HTMLAudioElement>('audio[data-video-audio-track="3"]')!;
          return (
            !a.paused &&
            !v.paused &&
            a.readyState >= 2 &&
            Math.abs(a.currentTime - v.currentTime) < 0.2
          );
        }),
      )
      .toBe(true);
    await text.selectOption({ label: 'Svenska' });
    await expect(cc).toHaveAttribute('data-video-caption', '4');
    await button(controls, 'Pause').click();
    await button(controls, 'Verify replay').click();
    await expect(controls.getByText(/^Replay verified at /)).toBeVisible();
  }
  await checkImportedMovie(page, browser, demo, exercise);
});

test('attaches local Cast audio and timed captions and saves the video defaults', async ({
  page,
}) => {
  test.setTimeout(100000);
  await openWorkspace(page);
  const { envelope } = await mediaTransport(page);
  const demo = crossingMovie(getStudioProject(envelope.graph)!.mediaAssets!, false);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'film.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(demo)),
  });
  await expect(page.getByRole('heading', { name: 'Över sundet', exact: true })).toBeVisible();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  await button(cast, 'Kvällstur').click();
  await cast.getByText('Preview media', { exact: true }).click();
  await cast.getByText('Audio & captions', { exact: true }).click();
  await button(cast, 'Audio').click();
  await cast
    .getByRole('combobox', { name: 'Cast audio', exact: true })
    .selectOption({ label: 'Kvällsvals' });
  await button(cast, 'Save track').click();
  await expect(button(cast, 'Edit track Kvällsvals')).toBeVisible();
  await button(cast, 'Captions').click();
  const file = cast.getByLabel('Import WebVTT or SRT');
  await file.setInputFiles({
    name: 'Fel.srt',
    mimeType: 'text/plain',
    buffer: Buffer.from('1\n00:00:00,000 --> 00:00:09,000\nHej'),
  });
  await expect(cast.getByText(/ends after the video/)).toBeVisible();
  await file.setInputFiles({
    name: 'Svenska.vtt',
    mimeType: 'text/vtt',
    buffer: Buffer.from('WEBVTT\n\n00:00.000 --> 00:06.000\nÖver havet'),
  });
  await expect(cast.getByLabel('Track name', { exact: true })).toHaveValue('Svenska');
  await button(cast, 'Save track').click();
  await expect(button(cast, 'Edit track Svenska')).toBeVisible();
  await cast.getByLabel('Preview audio', { exact: true }).selectOption({ label: 'Kvällsvals' });
  await cast.getByLabel('Preview captions', { exact: true }).selectOption({ label: 'Svenska' });
  await expect(cast.locator('[data-video-caption]')).toHaveAttribute('aria-label', 'Över havet');
  await button(cast, 'Save as defaults').click();
  await expect(button(cast, 'Save as defaults')).toHaveCount(0);
  await button(cast, 'Remove track Kvällsvals').click();
  const confirm = cast.getByRole('group', { name: 'Confirm track removal' });
  await expect(confirm.getByText(/will be renumbered/)).toBeVisible();
  await button(confirm, 'Cancel').click();
  const saved = getStudioProject((await exportStudio(page)).graph)!;
  expect(saved.cast.find((m) => m.name === 'Kvällstur')?.content).toMatchObject({
    audioTrack: 3,
    textTrack: 4,
    tracks: [
      { kind: 'audio', name: 'Kvällsvals' },
      { kind: 'text', name: 'Svenska', cues: [{ startMs: 0, endMs: 6000, text: 'Över havet' }] },
    ],
  });
  await button(cast, 'Remove track Kvällsvals').click();
  await button(confirm, 'Remove track').click();
  await expect(cast.getByLabel('Preview audio', { exact: true })).toHaveValue('2');
  await expect(cast.getByLabel('Preview captions', { exact: true })).toHaveValue('3');
  await expect(cast.locator('[data-video-caption="3"]')).toHaveAttribute(
    'aria-label',
    'Över havet',
  );
});

test('reads embedded MP4 and WebM tracks and saves only the selected audio and captions', async ({
  page,
}) => {
  test.setTimeout(110000);
  await openWorkspace(page);
  const fixture = (name: string) =>
    fileURLToPath(new URL('../fixtures/studio/' + name, import.meta.url));
  await page.getByLabel('Import file', { exact: true }).setInputFiles(fixture('project.json'));
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  // FFmpeg generated 96×54, 1.6 s solid teal clips with 250 Hz original sound,
  // a 640 Hz tone delayed 300 ms, and two Swedish captions with an empty interval.
  for (const name of ['tracks.webm', 'tracks.mp4']) {
    const videoFile = fixture(name);
    await cast
      .getByLabel('Import audio or video to Cast', { exact: true })
      .setInputFiles(videoFile);
    await button(cast, name).click();
    await cast.getByText('Preview media', { exact: true }).click();
    await cast.getByText('Audio & captions', { exact: true }).click();
    const read = button(cast, 'Read embedded tracks');
    await read.click();
    const options = cast.getByRole('group', { name: 'Embedded tracks' });
    const choices = options.getByRole('checkbox');
    await expect(choices).toHaveCount(3);
    const add = button(options, 'Add selected tracks');
    await expect(add).toBeDisabled();
    await expect(choices.nth(1)).toHaveAccessibleName(/Audio/);
    await expect(choices.nth(2)).toHaveAccessibleName(/2 captions/);
    await choices.nth(1).check();
    await choices.nth(2).check();
    await add.click();
    await expect(options).toHaveCount(0);
    await expect(button(cast, 'Edit track Ship')).toBeVisible();
    await button(page, 'Undo').click();
    await expect(cast.getByText('Audio & captions', { exact: true })).toBeVisible();
    await expect(button(cast, 'Edit track Ship')).toHaveCount(0);
    await button(page, 'Redo').click();
    await expect(button(cast, 'Edit track Ship')).toBeVisible();
    const audio = cast.getByLabel('Preview audio', { exact: true });
    const captions = cast.getByLabel('Preview captions', { exact: true });
    await expect(audio).toHaveValue('2');
    await expect(captions).toHaveValue('0');
    await audio.selectOption('3');
    await captions.selectOption('4');
    const video = cast.getByLabel('Cast video preview', { exact: true });
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.36;
    });
    await expect(cast.locator('[data-video-caption]')).toHaveAttribute('aria-label', 'En färja');
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.72;
    });
    await expect(cast.locator('[data-video-caption]')).toHaveCount(0);
    await video.evaluate((v: HTMLVideoElement) => {
      v.currentTime = 0.95;
    });
    await expect(cast.locator('[data-video-caption]')).toHaveAttribute('aria-label', 'Över sundet');
    await button(cast, 'Save as defaults').click();
    await expect(button(cast, 'Save as defaults')).toHaveCount(0);
    await read.click();
    await expect(choices).toHaveCount(3);
    await expect(choices.first()).toBeEnabled();
    await expect(choices.nth(1)).toHaveAccessibleName(/Ship\s*Already attached/);
    await expect(choices.nth(2)).toHaveAccessibleName(/Svenska\s*Already attached/);
    await expect(choices.nth(1)).toBeDisabled();
    await expect(choices.nth(2)).toBeDisabled();
    await button(options, 'Close embedded tracks').click();

    const saved = getStudioProject((await exportStudio(page)).graph)!;
    const content = saved.cast.find((m) => m.name === name)!.content;
    expect(content).toMatchObject({
      kind: 'media',
      audioTrack: 3,
      textTrack: 4,
      tracks: [
        { kind: 'audio' },
        {
          kind: 'text',
          cues: [
            { startMs: 160, endMs: 610, text: 'En färja' },
            { startMs: 830, endMs: 1400, text: 'Över sundet' },
          ],
        },
      ],
    });
    if (content.kind !== 'media' || content.tracks?.[0]?.kind !== 'audio')
      throw new Error('Missing video tracks');
    const id = content.tracks[0].assetId;
    const sound = saved.mediaAssets!.find((a) => a.id === id)!;
    expect(sound.mime).toBe('audio/wav');
    const bytes = Buffer.from(sound.data, 'base64');
    const rate = bytes.readUInt32LE(24);
    const peak = (from: number, to: number) => {
      let high = 0;
      for (let i = Math.round(from * rate); i < Math.round(to * rate); i++)
        high = Math.max(high, Math.abs(bytes.readInt16LE(44 + 2 * i)));
      return high;
    };
    expect(peak(0, 0.24)).toBe(0);
    expect(peak(0.35, 0.55)).toBeGreaterThan(500);
    expect(saved.mediaAssets!.find((a) => a.id === content.assetId)!.data).toBe(
      (await readFile(videoFile)).toString('base64'),
    );
    await cast.getByText('Preview media', { exact: true }).click();
  }
});
