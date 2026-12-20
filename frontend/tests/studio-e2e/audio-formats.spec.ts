import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, type Locator } from '@playwright/test';
import type { StudioEnvelope } from '../../src/studio/document';
import { interactiveExample } from '../../src/studio/interactive-example';
import { authored, exportStudio, openWorkspace, unlockStudioWorkspace } from './fixtures';
import { button } from './player-preview-fixtures';
import { observeAudio } from './audio-meter';
import { offlinePackage } from './offline-playback';

// Original A-major arpeggio. Generate in src/studio/template-fixtures with FFmpeg:
// chime() {
//   freq=$1; shift
//   ffmpeg -f lavfi -i "sine=f=${freq}:r=48000:d=2" -af 'afade=t=in:d=0.01,afade=t=out:st=0.1:d=1.9:curve=qua' -bitexact "$@"
// }
// chime 440 -c:a libmp3lame -b:a 48k chime.mp3
// chime 554 -ac 2 -c:a vorbis -strict experimental chime-vorbis.ogg
// chime 659 -c:a libopus -b:a 32k chime-opus.ogg
// chime 880 -c:a flac -metadata_header_padding 0 chime.flac
const notes = [
  { file: 'chime.mp3', mime: 'audio/mpeg', codec: 'MP3', pitch: 'A4', hz: 440, color: '#ff9676' },
  {
    file: 'chime-vorbis.ogg',
    mime: 'audio/ogg',
    codec: 'Vorbis',
    pitch: 'C♯5',
    hz: 554,
    color: '#ffd67b',
  },
  {
    file: 'chime-opus.ogg',
    mime: 'audio/ogg',
    codec: 'Opus',
    pitch: 'E5',
    hz: 659,
    color: '#6ddbc0',
  },
  { file: 'chime.flac', mime: 'audio/flac', codec: 'FLAC', pitch: 'A5', hz: 880, color: '#a8a2fc' },
];
const frames = 60;

// Only the artwork and marker destinations are supplied. The test authors all four
// clips and their waits in Studio so the saved Score uses the actual imported durations.
function chimeBoard(): StudioEnvelope {
  const { graph, studio, add, block } = interactiveExample('Fyra klanger', 'A-dur', {
    widthPx: 640,
    heightPx: 400,
    background: '#142032',
  });
  const sceneId = studio.scenes[0].id;
  const finish = frames * notes.length;
  studio.markers = [...notes.map((n) => n.pitch), 'Slutackord'].map((name, i) => ({
    id: randomUUID(),
    sceneId,
    frame: i * frames,
    name,
  }));
  studio.cues = [
    { id: randomUUID(), sceneId, frame: finish, action: { kind: 'wait', signal: 'finish' } },
  ];
  const white = '#fbf6e8';
  const dim = '#aabacc';
  const text = (
    label: string,
    size: number,
    color: string,
    x: number,
    y: number,
    width: number,
    align: 'left' | 'center' | 'right' = 'center',
  ) =>
    add(
      label,
      {
        kind: 'text',
        text: label,
        style: {
          fontSizePx: size,
          fontWeight: 'bold',
          color,
          textAlign: align,
          background: 'transparent',
        },
      },
      x,
      y,
      width,
      size + 26,
    );
  const only = (id: string, firstFrame: number, endFrame: number) => {
    const span = studio.spans.find((s) => s.spriteId === id)!;
    Object.assign(span, { firstFrame, endFrame });
  };
  block('Accent', '#6ddbc0', 30, 29, 6, 30);
  text('Fyra klanger', 30, white, 38, 15, 295, 'left');
  text('A-DUR     /     48 kHz', 15, dim, 360, 22, 260, 'right');
  block('Linje', '#334760', 30, 84, 580, 2);
  for (const [i, n] of notes.entries()) {
    const x = 32 + i * 147;
    const start = i * frames;
    const end = start + frames;
    const height = 72 + i * 25;
    block(n.codec + ' · bakgrund', '#22354d', x, 256 - height, 135, height);
    block(n.codec + ' · kant', n.color, x, 256 - height, 135, 5);
    only(block(n.codec + ' · ton', n.color, x, 256 - height, 135, height), start, end);
    text(n.pitch, 26, white, x, 198, 135);
    only(text(n.pitch, 26, '#142032', x, 198, 135), start, end);
    text(n.codec, 17, n.color, x, 257, 135);
    text(n.hz + ' Hz', 14, dim, x, 286, 135);
    only(
      text(
        '0' + (i + 1) + '    /    ' + n.pitch + '    ·    ' + n.codec,
        16,
        white,
        20,
        338,
        288,
        'left',
      ),
      start,
      end,
    );
    block('Steg ' + (i + 1), '#334760', 327 + i * 72, 355, 64, 7);
    only(block('Spelad ton ' + n.pitch, n.color, 327 + i * 72, 355, 64, 7), start, 1800);
  }
  only(text('A4    C♯5    E5    A5', 16, white, 20, 338, 288, 'left'), finish, 1800);
  graph.diagram.settings.studio = studio;
  return { format: 'visual-nerve-studio', formatVersion: 1, graph };
}

test.use({ viewport: { width: 1660, height: 1080 }, actionTimeout: 10000 });

test('plays a four-note Score from MP3, Vorbis, Opus and FLAC in Studio and the offline Player', async ({
  page,
  browser,
}) => {
  test.setTimeout(120000);
  const password = await openWorkspace(page);
  const board = chimeBoard();
  const project = authored(board);
  await page.getByLabel('Import file', { exact: true }).setInputFiles({
    name: 'klanger.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(board)),
  });
  await expect(
    page.getByRole('heading', { name: board.graph.diagram.name, exact: true, level: 1 }),
  ).toBeVisible();
  const cast = page.getByRole('region', { name: 'Cast panel', exact: true });
  const score = page.getByRole('region', { name: 'Score panel', exact: true });
  const controls = page.getByRole('region', { name: 'Score controls', exact: true });
  const input = cast.getByLabel('Import audio or video to Cast', { exact: true });
  const originals = await Promise.all(
    notes.map(async (note) => {
      const buffer = await readFile(
        new URL('../../src/studio/template-fixtures/' + note.file, import.meta.url),
      );
      return { ...note, buffer, hash: createHash('sha256').update(buffer).digest('hex') };
    }),
  );
  // A truncated file and a missing decoder must have distinct diagnostics.
  // Neither should leave an original behind or disable a subsequent import.
  const opus = originals[2];
  const file = { name: opus.file, mimeType: opus.mime, buffer: opus.buffer };
  await input.setInputFiles({ ...file, buffer: opus.buffer.subarray(0, -1) });
  await expect(cast.getByRole('alert')).toContainText('complete Ogg recording');
  const restore = await page.evaluateHandle(() => {
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (type) {
      return type.includes('opus') ? '' : canPlayType.call(this, type);
    };
    return () => {
      HTMLMediaElement.prototype.canPlayType = canPlayType;
    };
  });
  try {
    await input.setInputFiles(file);
    await expect(cast.getByRole('alert')).toContainText('could not decode the Ogg Opus recording');
    await expect(button(cast, opus.file)).toHaveCount(0);
  } finally {
    await restore.evaluate((undo) => undo());
  }
  for (const [i, n] of originals.entries()) {
    const frame = i * frames;
    await input.setInputFiles({ name: n.file, mimeType: n.mime, buffer: n.buffer });
    await button(cast, n.file).click();
    await controls.getByLabel('Preview frame', { exact: true }).fill(String(frame));
    await button(controls, 'Preview').click();
    await button(cast, 'Place audio at Score frame').click();
    await expect(
      button(score, `Audio clip ${n.file}, frames ${frame} to ${frame + frames}`),
    ).toHaveCount(1);
    await button(score, 'Add tempo point at playhead').click();
    await page
      .getByRole('dialog', { name: 'Add tempo point', exact: true })
      .getByRole('combobox', { name: 'Wait cue', exact: true })
      .selectOption('waitMedia');
    const dialog = page.getByRole('dialog', { name: 'Add cue', exact: true });
    await dialog.getByLabel('Cue frame', { exact: true }).fill(String(frame));
    await dialog
      .getByRole('combobox', { name: 'Media source', exact: true })
      .selectOption({ label: 'Audio · ' + n.file });
    await dialog.getByRole('combobox', { name: 'Wait until', exact: true }).selectOption('end');
    await dialog
      .getByRole('combobox', { name: 'Cue destination', exact: true })
      .selectOption(project.markers![i + 1].id);
    await button(dialog, 'Add cue').click();
    await expect(dialog).toBeHidden();
  }
  const saved = await exportStudio(page);
  const before = authored(saved);
  expect(before.mediaAssets).toMatchObject(
    originals.map((n) => ({
      kind: 'audio',
      mime: n.mime,
      durationMs: 2000,
      sha256: n.hash,
      data: n.buffer.toString('base64'),
    })),
  );
  await page.reload();
  await unlockStudioWorkspace(page, password);
  expect(authored(await exportStudio(page))).toEqual(before);

  const play = async (stage: Locator, transport: Locator) => {
    const meter = await observeAudio(stage.page(), 'audio[hidden]');
    try {
      await button(transport, 'Play').click();
      for (const [i, n] of originals.entries()) {
        await expect(
          transport.getByText('audio ' + n.file + ' · end of clip', { exact: false }).first(),
        ).toBeVisible();
        await expect(
          stage
            .getByText('0' + (i + 1) + ' / ' + n.pitch + ' · ' + n.codec, { exact: true })
            .first(),
        ).toBeVisible();
        await meter.expectTone(n.file, n.hz);
      }
    } finally {
      await meter.close();
    }
    await expect(stage.getByText('A4 C♯5 E5 A5', { exact: true }).first()).toBeVisible();
    await expect(meter.sound).toHaveCount(0);
    await button(transport, 'Pause').click();
    await button(transport, 'Verify replay').click();
    await expect(transport.getByText(/^Replay verified at /)).toBeVisible();
  };
  const stage = page.locator('.studio-dock-stage');
  await button(stage, 'Preview Stage').click();
  await play(stage, controls);
  await button(controls, 'Stop run').click();

  await offlinePackage(page, browser, async (player) => {
    await play(player.getByRole('region', { name: 'Stage', exact: true }), player);
  });
});
