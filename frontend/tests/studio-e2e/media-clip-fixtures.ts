import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page } from '@playwright/test';
import { getStudioProject } from '../../src/studio/document';
import { dragCastMemberToStage, exportStudio, openWorkspace } from './fixtures';
import { tempoScoreFixture } from './tempo-score-fixture';

const fixtureMuxer = '/node_modules/mediabunny/dist/bundles/mediabunny.min.mjs';
const swatches = [
  { color: 'red', fill: '#ee201d', rgb: [238, 32, 29] },
  { color: 'green', fill: '#24cb27', rgb: [36, 203, 39] },
  { color: 'blue', fill: '#233de9', rgb: [35, 61, 233] },
  { color: 'yellow', fill: '#e4c127', rgb: [228, 193, 39] },
] as const;

export const videoChannelName = 'Video lane';
export const firstMediaFrame = 6;
export const endMediaFrame = 36;

export function toneWav(frequencyOffset = 0) {
  const sampleRate = 16_000;
  const wav = Buffer.alloc(44 + 2 * sampleRate);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(sampleRate, 24);
  wav.writeUInt32LE(2 * sampleRate, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(2 * sampleRate, 40);
  for (let frame = 0; frame < sampleRate; frame++) {
    const frequency = (frame < sampleRate / 2 ? 440 : 880) + frequencyOffset;
    const amplitude = Math.sin((2 * Math.PI * frequency * frame) / sampleRate);
    wav.writeInt16LE(Math.round(amplitude * 10_000), 44 + 2 * frame);
  }
  return { name: 'Checkout tone.wav', mimeType: 'audio/wav', buffer: wav };
}

/** Four quarter-second native keyframes, with no screen recording or clock sampling. */
export async function swatchVideo(page: Page) {
  if (process.env.VN_STUDIO_ALPHA_BUILD) {
    const muxer = fileURLToPath(new URL(`../..${fixtureMuxer}`, import.meta.url));
    await page.route(new URL(fixtureMuxer, page.url()).href, (route) =>
      route.fulfill({ path: muxer, contentType: 'text/javascript' }),
    );
  }
  const bytes = await page.evaluate(
    async ({ module, colors }) => {
      const { CanvasSource, BufferTarget, Output, WebMOutputFormat } = (await import(
        module
      )) as typeof import('mediabunny');
      const canvas = document.createElement('canvas');
      canvas.width = 48;
      canvas.height = 32;
      const paint = canvas.getContext('2d', { alpha: false })!;
      const target = new BufferTarget();
      const output = new Output({ format: new WebMOutputFormat(), target });
      const track = new CanvasSource(canvas, { codec: 'vp8', bitrate: 160_000 });
      output.addVideoTrack(track, { frameRate: 4 });
      await output.start();
      for (const [index, color] of colors.entries()) {
        paint.fillStyle = color;
        paint.fillRect(0, 0, canvas.width, canvas.height);
        await track.add(index / 4, 1 / 4, { keyFrame: true });
      }
      await output.finalize();
      return [...new Uint8Array(target.buffer!)];
    },
    { module: fixtureMuxer, colors: swatches.map(({ fill }) => fill) },
  );
  return { name: 'Checkout swatches.webm', mimeType: 'video/webm', buffer: Buffer.from(bytes) };
}

export async function sampleSwatchVideo(video: Locator) {
  return video.evaluate((element, colors) => {
    if (!(element instanceof HTMLVideoElement)) throw new Error('Expected the actual Stage video.');
    let color: (typeof colors)[number]['color'] | undefined;
    if (!element.seeking && element.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(
        element,
        Math.floor(element.videoWidth / 2),
        Math.floor(element.videoHeight / 2),
        1,
        1,
        0,
        0,
        1,
        1,
      );
      const rgb = context.getImageData(0, 0, 1, 1).data;
      color = colors.find((entry) =>
        entry.rgb.every((value, i) => Math.abs(rgb[i] - value) < 10),
      )?.color;
    }
    return {
      duration: element.duration,
      time: element.currentTime,
      paused: element.paused,
      width: element.videoWidth,
      height: element.videoHeight,
      volume: element.volume,
      color,
    };
  }, swatches);
}

export async function mediaScoreFixture(withWaits = false) {
  const { envelope, seed, durationSeconds, scenarioId, scenarioName, workId } =
    await tempoScoreFixture();
  const title = 'Studio · Checkout media';
  const { graph } = envelope;
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const channelId = randomUUID();
  const secondWaitFrame = 27;
  const blueMarker = { id: randomUUID(), sceneId, frame: 24, name: 'Blue media frame' };
  graph.diagram.name = title;
  project.stageFrame = { widthPx: 360, heightPx: 240, background: '#203040' };
  project.channels.push({ id: channelId, sceneId, name: videoChannelName });
  if (withWaits) {
    graph.simulation!.defaults.durationSeconds = 30;
    project.markers = [...(project.markers ?? []), blueMarker];
    project.cues = [
      { id: randomUUID(), sceneId, frame: 12, action: { kind: 'wait', signal: 'first-media' } },
      {
        id: randomUUID(),
        sceneId,
        frame: secondWaitFrame,
        action: { kind: 'wait', signal: 'last-media' },
      },
    ];
  }
  return {
    envelope,
    title,
    sceneId,
    channelId,
    seed,
    durationSeconds,
    scenarioId,
    scenarioName,
    workId,
    blueMarker,
    secondWaitFrame,
  };
}

export async function authorScoreMedia(
  page: Page,
  fixture: Awaited<ReturnType<typeof mediaScoreFixture>>,
  { dragVideoToStage = false } = {},
) {
  const password = await openWorkspace(page);
  const wav = toneWav();
  const video = await swatchVideo(page);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'checkout-media.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(fixture.envelope)),
  });
  await expect(
    page.getByRole('heading', { name: fixture.title, exact: true, level: 1 }),
  ).toBeVisible();
  const score = page.getByRole('region', { name: 'Score', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  await controls.getByLabel('Preview frame', { exact: true }).fill(String(firstMediaFrame));
  await controls.getByRole('button', { name: 'Preview', exact: true }).click();
  const cast = page.getByRole('complementary', { name: 'Cast', exact: true });
  const input = cast.getByLabel('Import audio or video to Cast', { exact: true });
  await input.setInputFiles(wav);
  await cast.getByRole('button', { name: wav.name, exact: true }).click();
  await cast.getByRole('button', { name: 'Place audio at Score frame', exact: true }).click();
  const audio = score.getByRole('button', {
    name: `Audio clip ${wav.name}, frames ${firstMediaFrame} to ${endMediaFrame}`,
    exact: true,
  });
  await audio.click();
  const audioSettings = page.getByRole('dialog', { name: 'Edit Score audio clip', exact: true });
  await audioSettings.getByRole('spinbutton', { name: 'Audio volume (%)', exact: true }).fill('45');
  await audioSettings.getByRole('button', { name: 'Save audio clip', exact: true }).click();
  await expect(audioSettings).toBeHidden();

  await expect(cast.getByRole('button', { name: 'Add media', exact: true })).toBeEnabled();
  await input.setInputFiles(video);
  const videoMember = cast.getByRole('button', { name: video.name, exact: true });
  if (dragVideoToStage) {
    await score
      .getByRole('button', { name: `Select channel ${videoChannelName}`, exact: true })
      .click();
    await dragCastMemberToStage(page, videoMember);
  } else {
    await videoMember.click();
    const placement = cast.getByRole('group', { name: 'Score placement', exact: true });
    await placement
      .getByRole('combobox', { name: 'Score channel', exact: true })
      .selectOption(fixture.channelId);
    await placement.getByRole('button', { name: 'Place at Score frame', exact: true }).click();
  }
  const span = score.getByRole('button', {
    name: `${video.name}, ${videoChannelName}, frames ${firstMediaFrame} through ${endMediaFrame - 1}`,
    exact: true,
  });
  await span.press('Enter');
  const videoSettings = score.getByRole('form', { name: 'Selected Score span', exact: true });
  await videoSettings.getByRole('spinbutton', { name: 'Video volume (%)', exact: true }).fill('40');
  const apply = videoSettings.getByRole('button', { name: 'Apply range', exact: true });
  await apply.click();
  await expect(videoSettings).not.toHaveAttribute('aria-busy', 'true');
  await expect(apply).toBeDisabled();
  const saved = await exportStudio(page);
  return { password, wav, video, saved };
}
