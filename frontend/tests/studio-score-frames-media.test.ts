import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioMedia } from '../src/studio/media-projection';
import { copyStudioFrames, editStudioFrames } from '../src/studio/score-frames';
import { StudioScoreRuntime } from '../src/studio/score-runtime';
import { stageFrameExportAt } from '../src/studio/stage-projection';

const id = () => crypto.randomUUID();

function asset(byte: number) {
  const bytes = Buffer.from([byte]);
  return {
    id: id(),
    encoding: 'base64',
    formatVersion: 1,
    durationMs: 2000,
    data: bytes.toString('base64'),
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  } as const;
}

// The video and soundtrack both start two frames into the recording.
// The nested animation has a five-frame cycle and a one-frame phase lead.
function fixture(loop = true) {
  const project = emptyStudioProject();
  const sceneId = id(),
    local = id(),
    channelId = id(),
    shape = id(),
    sound = id(),
    video = id(),
    film = id();
  const sprite = (castId: string, name: string) => ({
    id: id(),
    name,
    castId,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 30, rotationRad: 0 },
  });
  const mark = sprite(shape, 'Disc');
  project.stageFrame = { widthPx: 640, heightPx: 360, background: 'transparent' };
  project.scenes = [{ id: sceneId, name: 'Movie', frameCount: 40 }];
  project.channels = ['Footage', 'Loop'].map((name) => ({ id: id(), sceneId, name }));
  project.mediaAssets = [
    { ...asset(1), kind: 'audio', mime: 'audio/wav' },
    { ...asset(2), kind: 'video', mime: 'video/webm', widthPx: 40, heightPx: 30 },
  ];
  project.cast = [
    { id: sound, name: 'Sound', content: { kind: 'media', assetId: project.mediaAssets[0].id } },
    {
      id: video,
      name: 'Recording',
      content: { kind: 'media', assetId: project.mediaAssets[1].id },
    },
    { id: shape, name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } },
    {
      id: film,
      name: 'Loop',
      content: {
        kind: 'filmLoop',
        loop,
        audio: true,
        framing: 'scale',
        bounds: { xPx: 0, yPx: 0, widthPx: 40, heightPx: 30 },
        source: {
          scene: { id: local, name: 'Clock', frameCount: 5 },
          stageLayerOrder: 'score',
          channels: [{ id: channelId, sceneId: local, name: 'Disc' }],
          sprites: [mark],
          spans: [{ id: id(), channelId, spriteId: mark.id, firstFrame: 0, endFrame: 5 }],
          tracks: [],
          audioClips: [
            {
              id: id(),
              name: 'Tick',
              sceneId: local,
              castId: sound,
              firstFrame: 0,
              endFrame: 5,
              offsetFrames: 4,
              volume: 0.4,
            },
          ],
        },
      },
    },
  ];
  project.sprites = [
    sprite(video, 'Video'),
    { ...sprite(film, 'Timer'), filmLoop: { startFrame: 1 } },
  ];
  const range = { firstFrame: 4, endFrame: 24 };
  project.spans = project.sprites.map((s, i) => ({
    id: id(),
    channelId: project.channels[i].id,
    spriteId: s.id,
    ...range,
    sourceOffsetFrames: 2,
    ...(s.castId === video && { mediaVolume: 0.3 }),
  }));
  project.audioClips = [
    {
      id: id(),
      name: 'Soundtrack',
      sceneId,
      castId: sound,
      ...range,
      offsetFrames: 2,
      volume: 0.7,
    },
  ];
  const graph = withStudioProject(blankGraph('Preview'), project);
  return { graph, project, sceneId, selection: { sceneId, firstFrame: 9, endFrame: 16 } };
}

it('updates, retains and clears a video source offset through span.upsert', () => {
  const { graph, project } = fixture();
  const { id, channelId, spriteId, firstFrame, endFrame } = project.spans[0];
  const write = (current: typeof graph, change: object) =>
    applyStudioBridgeCommands(current, {
      baseVersion: current.diagram.version,
      actions: [
        { type: 'span.upsert', span: { id, channelId, spriteId, firstFrame, endFrame, ...change } },
      ],
    }).graph;
  const offset = (current: typeof graph) => getStudioProject(current)!.spans[0].sourceOffsetFrames;
  const updated = write(graph, { sourceOffsetFrames: 6 });
  expect(offset(updated)).toBe(6);
  const trimmed = write(updated, { endFrame: 19 });
  expect(offset(trimmed)).toBe(6);
  expect(offset(write(trimmed, { sourceOffsetFrames: 0 }))).toBeUndefined();
  for (const invalid of [-1, 0.3, Number.MAX_SAFE_INTEGER])
    expect(() => write(updated, { sourceOffsetFrames: invalid })).toThrow();
  expect(offset(graph)).toBe(2);
});

function checkPlayback(project: StudioProjectV1, frame: number, source?: number) {
  const position = { sceneId: project.scenes[0].id, frame };
  const clock = new StudioScoreRuntime(project, { start: position });
  clock.step(0);
  const score = clock.step(50).snapshot;
  const media = projectStudioMedia(project, {
    position,
    state: { status: 'running', score, trace: clock.trace(), tick: score.tick },
  });
  const poses = projectStudioKeyframes(project, position, true, undefined, true);
  const videos = [...media.videos.values()].filter((v) => v.playing);
  if (source === undefined) {
    expect(poses.size).toBe(0);
    expect(videos).toEqual([]);
    expect(media.audio).toEqual([]);
    return;
  }
  const timeSeconds = (source + 0.5) / 30;
  expect(videos).toMatchObject([{ timeSeconds, volume: 0.3 }]);
  expect(media.audio.find((a) => a.name === 'Soundtrack')).toMatchObject({
    playing: true,
    timeSeconds,
    volume: 0.7,
  });
  const film = project.cast.find((member) => member.content.kind === 'filmLoop')!;
  const ended = film.content.kind === 'filmLoop' && !film.content.loop && source + 1 >= 5;
  const phase = ended ? 4 : (source + 1) % 5;
  const loops = [...poses.values()].filter((p) => p.filmFrame !== undefined);
  expect(loops).toMatchObject([{ filmFrame: phase }]);
  const tick = media.audio.find((a) => a.name === 'Tick');
  expect(media.audio).toHaveLength(ended ? 1 : 2);
  if (ended) expect(tick).toBeUndefined();
  else
    expect(tick).toMatchObject({ playing: true, volume: 0.4, timeSeconds: (4 + phase + 0.5) / 30 });
  return tick?.seekKey;
}

it('projects the edited video time and the trimmed Film Loop opening on a saved Stage frame', () => {
  const { graph, sceneId, selection } = fixture();
  const copied = copyStudioFrames(graph, selection);
  expect(copied.spans.map((s) => s.sourceOffsetFrames)).toEqual([7, 7]);
  expect(copied.audioClips[0].offsetFrames).toBe(7);
  const pasted = editStudioFrames(
    graph,
    { kind: 'paste', sceneId, frame: 26, shift: false },
    copied,
  );
  const project = getStudioProject(pasted.graph)!;
  for (const frame of [26, 29, 32]) {
    const saved = stageFrameExportAt(pasted.graph, { kind: 'saved', position: { sceneId, frame } });
    const [video, loop] = saved.project.sprites;
    expect(saved.media?.get(video.id)).toMatchObject({
      playing: false,
      volume: 0.3,
      timeSeconds: (7 + frame - 26) / 30,
    });
    expect(saved.animation?.get(loop.id)?.filmFrame).toBe(3);
  }
  const first = checkPlayback(project, 26, 7);
  expect(checkPlayback(project, 27, 8)).toBe(first);
  expect(checkPlayback(project, 28, 9)).not.toBe(first);
  checkPlayback(project, 32, 13);
  checkPlayback(project, 33);
});

it.each([true, false])(
  'skips removed source frames without drifting after a splice (shift %s)',
  (shift) => {
    const { graph, selection } = fixture();
    const { graph: edited } = editStudioFrames(graph, { kind: 'delete', selection, shift });
    const project = getStudioProject(edited)!;
    expect(project.scenes[0].frameCount).toBe(shift ? 33 : 40);
    expect(project.spans.filter((s) => s.firstFrame > 4).map((s) => s.sourceOffsetFrames)).toEqual([
      14, 14,
    ]);
    expect(project.audioClips?.[1].offsetFrames).toBe(14);
    checkPlayback(project, 8, 6);
    if (!shift) {
      checkPlayback(project, 9);
      checkPlayback(project, 15);
    }
    const resume = shift ? 9 : 16;
    checkPlayback(project, resume, 14);
    checkPlayback(project, resume + 7, 21);
    checkPlayback(project, resume + 8);
  },
);

it('pauses both media spans and the soundtrack across inserted empty frames', () => {
  const { graph, selection } = fixture();
  const insert = {
    kind: 'insert',
    selection: { ...selection, firstFrame: 10, endFrame: 11 },
    count: 4,
  } as const;
  const { graph: edited } = editStudioFrames(graph, insert);
  const project = getStudioProject(edited)!;
  expect(project.scenes[0].frameCount).toBe(44);
  checkPlayback(project, 10, 8);
  checkPlayback(project, 11);
  checkPlayback(project, 14);
  checkPlayback(project, 15, 9);
  checkPlayback(project, 27, 21);
  checkPlayback(project, 28);
});

it.each([true, false])(
  'resumes the right part of an overwritten or shifted recording (shift %s)',
  (shift) => {
    const { graph, sceneId, selection } = fixture();
    const copied = copyStudioFrames(graph, selection);
    const paste = editStudioFrames(graph, { kind: 'paste', sceneId, frame: 13, shift }, copied);
    const project = getStudioProject(paste.graph)!;
    checkPlayback(project, 12, 10);
    checkPlayback(project, 13, 7);
    checkPlayback(project, 19, 13);
    checkPlayback(project, 20, shift ? 11 : 18);
  },
);

it('keeps a completed one-shot loop silent after cutting and pasting its tail', () => {
  const { graph, sceneId, selection } = fixture(false);
  const cut = editStudioFrames(graph, { kind: 'cut', selection, shift: true });
  const paste = editStudioFrames(
    cut.graph,
    { kind: 'paste', sceneId, frame: 29, shift: true },
    cut.copied,
  );
  const project = getStudioProject(paste.graph)!;
  checkPlayback(project, 4, 2);
  checkPlayback(project, 5, 3);
  checkPlayback(project, 6, 4);
  checkPlayback(project, 29, 7);
  checkPlayback(project, 35, 13);
});

it('adds only the trimmed duration to the audio offset near the last safe scene frame', () => {
  const { graph, project, sceneId } = fixture();
  const endFrame = Number.MAX_SAFE_INTEGER;
  project.scenes[0].frameCount = endFrame;
  project.audioClips = [
    { ...project.audioClips![0], firstFrame: endFrame - 10, endFrame, offsetFrames: 10 },
  ];
  const copied = copyStudioFrames(withStudioProject(graph, project), {
    sceneId,
    firstFrame: endFrame - 8,
    endFrame,
    effects: ['audio'],
  });
  expect(copied.audioClips[0]).toMatchObject({ firstFrame: 0, endFrame: 8, offsetFrames: 12 });
});
