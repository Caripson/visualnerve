import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';
import { blankGraph } from '../src/model/types';
import { removeStudioSprite, updateStudioSpan, withStudioProject } from '../src/studio/authoring';
import { updateStudioCastContent } from '../src/studio/cast-authoring';
import { emptyStudioProject, getStudioProject, type StudioProjectV1 } from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { projectStudioMedia } from '../src/studio/media-projection';
import { copyStudioFrames, editStudioFrames } from '../src/studio/score-frames';
import { mediaWaitChoices } from '../src/studio/score-media-waits';
import {
  removeStudioAudioClip,
  removeStudioSpan,
  upsertStudioAudioClip,
} from '../src/studio/score-authoring';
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

function mediaWaitFixture() {
  const { graph, project, sceneId, selection } = fixture();
  for (const { content } of project.cast)
    if (content.kind === 'media')
      content.cuePoints = [266, 267, 300, 400, 733, 734].map((timeMs) => ({ timeMs, name: '' }));
  const sound = project.audioClips![0];
  const span = project.spans[0];
  const marker = { id: id(), name: 'Exit', sceneId, frame: 13 };
  project.markers = [marker];
  const audio = {
    kind: 'waitMedia',
    target: 'audio',
    targetId: sound.id,
    cuePointMs: 300,
    markerId: marker.id,
  } as const;
  const video = { kind: 'waitMedia', target: 'video', targetId: span.id, cuePointMs: 400 } as const;
  project.cues = [
    { id: id(), sceneId, frame: 10, action: audio },
    { id: id(), sceneId, frame: 11, action: video },
    { id: id(), sceneId, frame: 10, action: { kind: 'wait', signal: 'skip' } },
  ];
  return {
    graph: withStudioProject(graph, project),
    project,
    sceneId,
    selection,
    audio,
    video,
    sound,
    span,
  };
}

it('offers only active original media, using exact source ticks through a fractional frame edge', () => {
  const { project, sceneId } = mediaWaitFixture();
  const choices = (frame: number) => mediaWaitChoices(project, { sceneId, frame });
  expect(choices(3)).toEqual([]);
  expect(choices(24)).toEqual([]);
  expect(mediaWaitChoices(project, { sceneId: id(), frame: 10 })).toEqual([]);
  expect(choices(10)).toMatchObject([
    { target: 'audio', name: 'Soundtrack', sourceTick: 800, endTick: 2200 },
    { target: 'video', name: 'Video', sourceTick: 800, endTick: 2200 },
  ]);
  for (const { cuePoints } of choices(10))
    expect(cuePoints.map((p) => p.timeMs)).toEqual([267, 300, 400, 733]);
  // The cut ends at exactly 400 ms and excludes that point.
  project.audioClips![0].endFrame = 14;
  expect(choices(11)[0].cuePoints.map((p) => p.timeMs)).toEqual([300]);
  project.mediaAssets![0].durationMs = 301;
  expect(choices(11)[0].endTick).toBe(903);
  expect(choices(12).map((choice) => choice.target)).toEqual(['video']);
});

it('accepts end and next waits beside a signal and rejects impossible or ambiguous media waits', () => {
  const { project, graph, audio, video } = mediaWaitFixture();
  const { cuePointMs: _, ...end } = audio;
  function check(action: unknown, frame = 10) {
    const [first, ...others] = project.cues!;
    return () =>
      withStudioProject(graph, {
        ...project,
        cues: [{ ...first, frame, action: action as typeof audio }, ...others],
      });
  }
  expect(check(end)).not.toThrow();
  expect(check({ ...end, nextCue: true })).not.toThrow();
  expect(check({ ...end, nextCue: false })).toThrow(/nextCue/);
  expect(check({ ...audio, nextCue: true })).toThrow(/nextCue/);
  expect(check(audio, 11)).toThrow(/only one media wait/);
  for (const cuePointMs of [266, 268, 734, 300.2, -1, 604800001, null, '300'])
    expect(check({ ...audio, cuePointMs })).toThrow();
  expect(check({ ...audio, markerId: id() })).toThrow(/marker in this project/);
  expect(check({ ...audio, target: 'sprite' })).toThrow(/audio clip or a video/);
  for (const targetId of [id(), video.targetId, project.cast[0].id])
    expect(check({ ...audio, targetId })).toThrow(/Media wait at frame 10/);
  expect(check(end, 24)).toThrow(/Media wait at frame 24/);
});

it('preserves media waits across a diagram copy, a frame paste and a split of both placements', () => {
  const { graph, selection, sceneId, project } = mediaWaitFixture();
  const cloned = getStudioProject(remapStudioGraph(graph, new Map(), { clone: true }))!;
  expect(cloned.cues![0].action).toMatchObject({
    targetId: cloned.audioClips![0].id,
    markerId: cloned.markers![0].id,
  });
  expect(cloned.cues![1].action).toMatchObject({ targetId: cloned.spans[0].id });
  const copy = copyStudioFrames(graph, selection);
  const paste = editStudioFrames(graph, { kind: 'paste', sceneId, frame: 26, shift: false }, copy);
  const after = getStudioProject(paste.graph)!;
  expect(after.cues!.find((c) => c.frame === 27)?.action).toMatchObject({
    targetId: after.audioClips![1].id,
    markerId: after.markers![1].id,
    cuePointMs: 300,
  });
  expect(after.cues!.find((c) => c.frame === 28)?.action).toMatchObject({
    targetId: after.spans.find((s) => s.firstFrame === 26)!.id,
    cuePointMs: 400,
  });
  const split = getStudioProject(
    editStudioFrames(graph, { kind: 'insert', selection, count: 3 }).graph,
  )!;
  expect(split.cues![0]).toMatchObject({
    frame: 13,
    action: { targetId: split.audioClips![1].id },
  });
  expect(split.cues![1]).toMatchObject({ frame: 14, action: { targetId: split.spans[1].id } });
  expect(getStudioProject(graph)).toEqual(project);
});

it('keeps waits on moved clips and cue points, and blocks edits that would orphan a wait', () => {
  const { graph, project, sound, span, audio, video } = mediaWaitFixture();
  expect(() => removeStudioAudioClip(graph, sound.id)).toThrow(/Media wait at frame 10/);
  expect(() => removeStudioSpan(graph, span.id)).toThrow(/Media wait at frame 11/);
  expect(() => removeStudioSprite(graph, span.spriteId)).toThrow(/Media wait at frame 11/);
  expect(() => upsertStudioAudioClip(graph, { ...sound, endFrame: 11 })).toThrow(
    /cannot reach 300 ms/,
  );
  expect(() => updateStudioSpan(graph, span.id, { ...span, endFrame: 14 })).toThrow(
    /cannot reach 400 ms/,
  );
  const moved = upsertStudioAudioClip(graph, { ...sound, firstFrame: 8, endFrame: 28 });
  const both = updateStudioSpan(moved, span.id, { ...span, firstFrame: 8, endFrame: 28 });
  expect(getStudioProject(both)!.cues?.map((c) => c.frame)).toEqual([14, 15, 10]);
  const { content, id: castId } = project.cast[0];
  if (content.kind !== 'media') throw new Error('Expected audio');
  const without = content.cuePoints!.filter((point) => point.timeMs !== 300);
  const edit = (cuePoints: typeof without) =>
    updateStudioCastContent(graph, castId, { ...content, cuePoints });
  expect(() => edit(without)).toThrow(/cannot reach 300 ms/);
  expect(() => edit([{ timeMs: 1, name: '' }, ...without])).toThrow(/cannot reach 1 ms/);
  const retimed = edit([...without, { timeMs: 450, name: '' }].sort((a, b) => a.timeMs - b.timeMs));
  expect(getStudioProject(retimed)!.cues?.map((c) => c.action)).toEqual([
    { ...audio, cuePointMs: 450 },
    video,
    { kind: 'wait', signal: 'skip' },
  ]);
  expect(getStudioProject(graph)!.cues![0].action).toEqual(audio);
});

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

it('fits three frames before existing footage with the original tween, media clocks and marker links', () => {
  const { graph, project, sceneId, selection } = fixture();
  const marker = { id: id(), name: 'Entry', sceneId, frame: 11 };
  project.markers = [marker, { id: id(), name: 'Tail', sceneId, frame: 12 }];
  project.cues = [{ id: id(), sceneId, frame: 10, action: { kind: 'goto', markerId: marker.id } }];
  const channelId = id();
  const tail = {
    ...project.sprites[0],
    id: id(),
    name: 'Tail',
    castId: project.cast.find((c) => c.name === 'Disc')!.id,
  };
  project.channels.push({ id: channelId, sceneId, name: 'Tail' });
  project.sprites.push(tail);
  project.spans.push({ id: id(), channelId, spriteId: tail.id, firstFrame: 12, endFrame: 14 });
  project.tracks = [
    {
      id: id(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [
        { id: id(), frame: 5, value: 0.1, easing: 'ease-in' },
        { id: id(), frame: 11, value: 1 },
      ],
    },
  ];
  const original = structuredClone(project);
  const source = withStudioProject(graph, project);
  const copied = copyStudioFrames(source, selection);
  const snapshot = structuredClone(copied);
  const action = { kind: 'paste', sceneId, frame: 1, shift: false, truncate: true } as const;
  const paste = editStudioFrames(source, action, copied);
  const fitted = getStudioProject(paste.graph)!;
  expect(fitted.scenes).toEqual(original.scenes);
  expect(fitted.spans).toEqual(expect.arrayContaining(original.spans));
  expect(fitted.audioClips).toContainEqual(original.audioClips![0]);
  expect(fitted.tracks).toContainEqual(original.tracks![0]);
  // A placement wholly beyond the prefix must not become an untimed sprite.
  expect(fitted.sprites.filter((s) => s.name === 'Tail')).toEqual([tail]);
  expect(fitted.markers).toHaveLength(3);
  const entry = fitted.markers!.find((m) => m.frame === 3)!;
  expect(entry.id).not.toBe(marker.id);
  expect(fitted.cues!.find((c) => c.frame === 2)?.action).toEqual({
    kind: 'goto',
    markerId: entry.id,
  });
  const film = fitted.spans.find(
    (s) => s.firstFrame === 1 && s.channelId === original.channels[0].id,
  )!;
  expect(film.endFrame).toBe(4);
  const poses = projectStudioKeyframes(fitted, { sceneId, frame: 3 });
  expect(poses.get(film.spriteId)?.opacity).toBeCloseTo(0.2);
  checkPlayback(fitted, 1, 7);
  checkPlayback(fitted, 3, 9);
  checkPlayback(fitted, 4, 2);
  checkPlayback(fitted, 23, 21);
  expect(copied).toEqual(snapshot);
  expect(getStudioProject(source)).toEqual(original);

  // Fitting the first paste must not trim the reusable clipboard.
  const later = editStudioFrames(paste.graph, { ...action, frame: 26 }, copied);
  const full = getStudioProject(later.graph)!;
  checkPlayback(full, 32, 13);
  checkPlayback(full, 33);
  expect(full.sprites.filter((s) => s.name === 'Tail')).toHaveLength(2);
  expect(full.markers!.some((m) => m.frame === 29)).toBe(true);
});

it('truncates all selected rows at a sound in a different lane and at scene end', () => {
  const { graph, project, selection, sceneId } = fixture();
  const existing = {
    ...project.audioClips![0],
    id: id(),
    name: 'Existing',
    firstFrame: 28,
    endFrame: 31,
  };
  project.audioClips!.push(existing);
  const source = withStudioProject(graph, project);
  const clip = copyStudioFrames(source, selection);
  for (const frame of [26, 38]) {
    const paste = editStudioFrames(
      source,
      { kind: 'paste', sceneId, frame, shift: false, truncate: true },
      clip,
    );
    const fitted = getStudioProject(paste.graph)!;
    expect(fitted.scenes[0].frameCount).toBe(40);
    expect(fitted.audioClips).toContainEqual(existing);
    expect(fitted.audioClips!.find((c) => c.firstFrame === frame)?.endFrame).toBe(frame + 2);
    expect(fitted.spans.filter((s) => s.firstFrame === frame).map((s) => s.endFrame)).toEqual([
      frame + 2,
      frame + 2,
    ]);
    checkPlayback(fitted, frame, 7);
    checkPlayback(fitted, frame + 1, 8);
  }
});

it('ignores a busy unselected lane but rejects an occupied first frame in a selected lane', () => {
  const { graph, project, selection, sceneId } = fixture();
  const existing = {
    ...project.audioClips![0],
    id: id(),
    name: 'Existing',
    firstFrame: 27,
    endFrame: 30,
  };
  project.audioClips!.push(existing);
  const source = withStudioProject(graph, project);
  const clip = copyStudioFrames(source, { ...selection, channelIds: [project.channels[0].id] });
  const paste = { kind: 'paste', sceneId, frame: 27, shift: false, truncate: true } as const;
  const fitted = getStudioProject(editStudioFrames(source, paste, clip).graph)!;
  expect(fitted.spans.find((s) => s.firstFrame === 27)?.endFrame).toBe(34);
  expect(fitted.audioClips).toEqual(project.audioClips);
  const whole = copyStudioFrames(source, selection);
  expect(() => editStudioFrames(source, { ...paste, shift: true }, clip)).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  for (const frame of [4, 12, 27, 28]) {
    expect(() => editStudioFrames(source, { ...paste, frame }, whole)).toThrow(
      expect.objectContaining({ status: 422 }),
    );
  }
});
