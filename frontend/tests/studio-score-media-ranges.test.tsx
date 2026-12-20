import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject } from '../src/studio/document';
import {
  applyStudioScoreEntryEdit,
  applyStudioScoreSpanEdit,
  type StudioScoreEntryChange,
  type StudioScoreSpanChange,
} from '../src/studio/score-authoring';
import { StudioScore } from '../src/studio/StudioScore';

function mediaScore(endFrame = 20) {
  const project = emptyStudioProject();
  const id = () => crypto.randomUUID();
  const sceneId = id(),
    channelId = id(),
    spriteId = id(),
    spanId = id();
  project.scenes = [{ id: sceneId, name: 'Intro', frameCount: 90 }];
  project.channels = [{ id: channelId, sceneId, name: 'Camera' }];
  const asset = {
    formatVersion: 1,
    encoding: 'base64',
    byteLength: 1,
    data: 'AA==',
    sha256: 'a'.repeat(64),
  } as const;
  project.mediaAssets = [
    {
      ...asset,
      id: id(),
      kind: 'video',
      mime: 'video/webm',
      widthPx: 40,
      heightPx: 30,
      durationMs: 1500,
    },
    { ...asset, id: id(), kind: 'audio', mime: 'audio/wav', durationMs: 1000 },
  ];
  project.cast = project.mediaAssets.map((media) => ({
    id: id(),
    name: media.kind,
    content: { kind: 'media', assetId: media.id },
  }));
  project.sprites = [
    {
      id: spriteId,
      name: 'Lake',
      castId: project.cast[0].id,
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 30, rotationRad: 0 },
    },
  ];
  const placement = { firstFrame: 10, endFrame };
  project.spans = [{ id: spanId, channelId, spriteId, ...placement, sourceOffsetFrames: 5 }];
  project.tracks = [
    {
      id: id(),
      spanId,
      property: 'opacity',
      keyframes: [
        { id: id(), frame: 0, value: 0 },
        { id: id(), frame: 9, value: 1 },
      ],
    },
  ];
  project.audioClips = [
    {
      id: id(),
      name: 'Waves',
      sceneId,
      castId: project.cast[1].id,
      ...placement,
      offsetFrames: 4,
      volume: 0.6,
    },
  ];
  let graph = withStudioProject(blankGraph('Clips'), project);
  const saved = () => getStudioProject(graph)!;
  const onEditSpans = vi.fn(async (change: StudioScoreSpanChange) => {
    graph = applyStudioScoreSpanEdit(graph, change);
  });
  const onEditScoreEntry = vi.fn(async (change: StudioScoreEntryChange) => {
    graph = applyStudioScoreEntryEdit(graph, change);
  });
  const score = () => (
    <StudioScore
      project={saved()}
      sceneId={sceneId}
      selectedSpanId={spanId}
      onEditSpans={onEditSpans}
      onEditScoreEntry={onEditScoreEntry}
      onSelect={vi.fn()}
      onDropCast={vi.fn()}
    />
  );
  const { rerender } = render(score());
  return { saved, refresh: () => rerender(score()), onEditSpans, onEditScoreEntry };
}

function editor(audio = false) {
  if (audio) fireEvent.click(screen.getByRole('button', { name: /^Audio clip Waves/ }));
  const form = within(
    screen.getByRole('form', {
      name: audio ? 'Score audio clip settings' : 'Selected Score span',
    }),
  );
  const input = (name: string) => form.getByRole('spinbutton', { name });
  const set = (name: string, value: number | string) =>
    fireEvent.change(input(name), { target: { value: String(value) } });
  const save = async (name = audio ? 'Save audio clip' : 'Apply range') => {
    await act(async () => {
      fireEvent.click(form.getByRole('button', { name }));
    });
  };
  return { form, input, set, save };
}

const sourceIn = 'Source in (frames)';
const sourceOut = 'Source out (exclusive)';
const scoreEnd = 'End frame (exclusive)';
const audioEnd = 'Audio end frame (exclusive)';

it('slips a video without moving its Score range and trims out with volume in one edit', async () => {
  const { saved, refresh, onEditSpans } = mediaScore();
  const { input, set, save } = editor();
  expect(input(sourceIn)).toHaveValue(5);
  expect(input(sourceOut)).toHaveValue(15);
  expect(input(sourceOut)).toHaveAccessibleDescription('45 frames · 30 fps');
  set(sourceIn, 18);
  expect(input(sourceOut)).toHaveValue(28);
  expect(input(scoreEnd)).toHaveValue(20);
  set(sourceOut, 38);
  expect(input(scoreEnd)).toHaveValue(30);
  set('Video volume (%)', 34);
  await save();
  expect(onEditSpans).toHaveBeenCalledTimes(1);
  expect(saved().spans[0]).toMatchObject({
    firstFrame: 10,
    endFrame: 30,
    sourceOffsetFrames: 18,
    mediaVolume: 0.34,
  });
  refresh();
  expect(input(sourceIn)).toHaveValue(18);
  set(scoreEnd, 28);
  expect(input(sourceOut)).toHaveValue(36);
  set('First frame', 8);
  expect(input(sourceOut)).toHaveValue(38);
  set(sourceIn, 0);
  await save();
  expect(saved().spans[0]).not.toHaveProperty('sourceOffsetFrames');
  expect(saved().spans[0]).toMatchObject({ firstFrame: 8, endFrame: 28, mediaVolume: 0.34 });
});

it('applies source range and volume when scaling animation to the trimmed Score length', async () => {
  const { saved } = mediaScore();
  const { set, save } = editor();
  set(sourceIn, 10);
  set(sourceOut, 15);
  set('Video volume (%)', 0);
  await save('Scale animation');
  expect(saved().spans[0]).toMatchObject({ sourceOffsetFrames: 10, endFrame: 15, mediaVolume: 0 });
  expect(saved().tracks![0].keyframes[1].frame).toBe(4);
});

it('keeps an audio range draft through a failed write and clears a zero offset on save', async () => {
  const { saved, refresh, onEditScoreEntry } = mediaScore();
  const { input, set, save } = editor(true);
  expect(input(sourceIn)).toHaveValue(4);
  expect(input(sourceOut)).toHaveValue(14);
  expect(input(sourceIn)).toHaveAccessibleDescription('30 frames · 30 fps');
  set(sourceIn, 12);
  expect(input(audioEnd)).toHaveValue(20);
  set(sourceOut, 30);
  expect(input(audioEnd)).toHaveValue(28);
  set('Audio volume (%)', 42);
  onEditScoreEntry.mockRejectedValueOnce(new Error('Save interrupted.'));
  await save();
  expect(screen.getByRole('alert')).toHaveTextContent('Save interrupted.');
  expect(saved().audioClips![0].offsetFrames).toBe(4);
  expect(input(sourceOut)).toHaveValue(30);
  await save();
  expect(saved().audioClips![0]).toMatchObject({
    firstFrame: 10,
    endFrame: 28,
    offsetFrames: 12,
    volume: 0.42,
  });
  refresh();
  const again = editor(true);
  again.set(audioEnd, 20);
  expect(again.input(sourceOut)).toHaveValue(22);
  again.set(sourceIn, 0);
  await again.save();
  expect(saved().audioClips![0]).not.toHaveProperty('offsetFrames');
});

it.each([false, true])(
  'validates explicit source limits and preserves longer Score ranges, audio=%s',
  async (audio) => {
    const { saved, onEditSpans, onEditScoreEntry } = mediaScore(70);
    const { input, set, save } = editor(audio);
    expect(input(sourceOut)).toHaveAccessibleDescription(
      audio ? /Silent after source/ : /Holds final frame/,
    );
    expect(input(sourceOut)).toBeValid();
    for (const bad of [audio ? 30 : 45, -1, 0.5, '']) {
      set(sourceIn, bad);
      expect(input(sourceIn)).toBeInvalid();
    }
    set(sourceIn, 10);
    for (const bad of [10, audio ? 31 : 46, 11.5, '']) {
      set(sourceOut, bad);
      expect(input(sourceOut)).toBeInvalid();
      await save();
    }
    expect(onEditSpans).not.toHaveBeenCalled();
    expect(onEditScoreEntry).not.toHaveBeenCalled();
    set(audio ? audioEnd : scoreEnd, 75);
    expect(input(sourceOut)).toHaveValue(75);
    await save();
    const placement = audio ? saved().audioClips![0] : saved().spans[0];
    expect(placement.endFrame).toBe(75);
  },
);
