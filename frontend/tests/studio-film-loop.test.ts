import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { blankGraph, type Graph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  previewStudioCastCollectionImport,
  validateStudioCastCollection,
} from '../src/studio/cast-collections';
import { applyStudioFilmLoopEdit } from '../src/studio/film-loop-edit';
import { createBitmap, encodeBitmapPng } from '../src/studio/bitmap';
import {
  createStudioIdMap,
  emptyStudioProject,
  getStudioProject,
  studioFilmLoopCastIds,
  StudioDocumentError,
  validateStudioCastContent,
  validateStudioGraph,
  validateStudioAudioClip,
  type StudioFilmLoop,
  type SpriteInstance,
  type StudioFilmLoopSource,
  type StudioProjectV1,
} from '../src/studio/document';
import {
  captureStudioFilmLoop,
  restoreStudioFilmLoop,
  updateStudioFilmLoop,
  setStudioSpriteFilmLoop,
  studioFilmLoopBounds,
} from '../src/studio/film-loop';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { remapStudioGraph } from '../src/studio/graph-remap';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';
import { reverseStudioSpanSequence } from '../src/studio/score-sequence';
import { projectStudioSpriteProperties } from '../src/studio/sprite-properties';

const id = () => crypto.randomUUID();
const p = (xPx: number, yPx: number) => ({ xPx, yPx });
const data = (bytes: Uint8Array) =>
  ({
    id: id(),
    encoding: 'base64',
    formatVersion: 1,
    data: Buffer.from(bytes).toString('base64'),
    sha256: createHash('sha256').update(bytes).digest('hex'),
    byteLength: bytes.length,
  }) as const;

function fixture() {
  const project = emptyStudioProject();
  const sceneId = id(),
    shape = id(),
    image = id(),
    label = id(),
    sound = id();
  const bitmap = encodeBitmapPng(createBitmap(1, 1, '#44cc99'));
  project.assets = [{ ...data(bitmap), mime: 'image/png', widthPx: 1, heightPx: 1 }];
  project.mediaAssets = [
    { ...data(new Uint8Array([0, 5, 8, 7])), kind: 'audio', mime: 'audio/wav', durationMs: 1500 },
  ];
  project.cast = [
    { id: shape, name: 'Plane', content: { kind: 'shape', shape: 'rectangle' } },
    {
      id: image,
      name: 'Glide',
      content: { kind: 'asset', assetId: project.assets[0].id, regPoint: { x: 0, y: 0 } },
    },
    { id: label, name: 'Title', content: { kind: 'text', text: 'Sky' } },
    { id: sound, name: 'Chime', content: { kind: 'media', assetId: project.mediaAssets[0].id } },
  ];
  project.stageLayerOrder = 'score';
  project.scenes = [{ id: sceneId, name: 'Flight', frameCount: 40 }];
  project.channels = ['Wings', 'Unused', 'Titles'].map((name) => ({ id: id(), name, sceneId }));
  const transform = { ...p(10, 20), widthPx: 12, heightPx: 6, rotationRad: Math.PI / 2 };
  project.sprites = [
    {
      id: id(),
      name: 'Caption',
      castId: label,
      transform: { ...transform, ...p(30, 4), widthPx: 40, heightPx: 14, rotationRad: 0 },
      opacity: 0.8,
    },
    { id: id(), name: 'Wings', castId: shape, matte: true, transform, opacity: 1 },
  ];
  const wing = project.sprites[1],
    caption = project.sprites[0];
  const a = id(),
    b = id();
  project.spans = [
    {
      id: a,
      channelId: project.channels[0].id,
      spriteId: wing.id,
      firstFrame: 2,
      endFrame: 22,
      castFrames: [
        { frame: 1, castId: image, widthScale: 2, heightScale: 0.5 },
        { frame: 6, castId: shape },
        { frame: 9, castId: image },
        { frame: 15, castId: shape },
      ],
    },
    { id: b, channelId: project.channels[2].id, spriteId: caption.id, firstFrame: 8, endFrame: 24 },
  ];
  project.tracks = [
    {
      id: id(),
      spanId: a,
      property: 'position',
      positionTween: { curvature: 1, smoothChanges: true },
      keyframes: [
        { id: id(), frame: 7, value: p(45, 90), curvature: 1.75 },
        { id: id(), frame: 0, value: p(0, 20), easing: 'ease-in' },
        { id: id(), frame: 19, value: p(100, 30) },
        { id: id(), frame: 13, value: p(70, 10), easing: 'ease-out' },
      ],
    },
    {
      id: id(),
      spanId: a,
      property: 'scale',
      reversedSampling: true,
      keyframes: [
        { id: id(), frame: 5, value: 2 },
        { id: id(), frame: 12, value: 0.2, easing: 'ease-out' },
      ],
    },
    {
      id: id(),
      spanId: a,
      property: 'rotation',
      keyframes: [
        { id: id(), frame: 0, value: 0 },
        { id: id(), frame: 19, value: Math.PI * 2 },
      ],
    },
    {
      id: id(),
      spanId: a,
      property: 'color',
      keyframes: [
        { id: id(), frame: 0, value: '#901234' },
        { id: id(), frame: 18, value: '#fffacd' },
      ],
    },
    {
      id: id(),
      spanId: b,
      property: 'opacity',
      keyframes: [
        { id: id(), frame: 6, value: 0.2 },
        { id: id(), frame: 13, value: 1 },
      ],
    },
  ];
  project.audioClips = [
    {
      id: id(),
      sceneId,
      castId: sound,
      name: 'Arrival',
      firstFrame: 1,
      endFrame: 21,
      volume: 0.4,
      offsetFrames: 3,
    },
  ];
  const graph = withStudioProject(blankGraph('Kites'), project);
  const input = {
    name: 'Flight Loop',
    sceneId,
    firstFrame: 5,
    endFrame: 16,
    spanIds: [b, a],
    audioClipIds: [project.audioClips[0].id],
  };
  return { project, graph, sceneId, shape, image, label, sound, wing, caption, input };
}

function loopOf(graph: Graph, castId: string): StudioFilmLoop {
  const film = getStudioProject(graph)!.cast.find((m) => m.id === castId)?.content;
  if (film?.kind !== 'filmLoop') throw new Error('Film Loop missing.');
  return film;
}

function view(project: StudioProjectV1, frame: number) {
  const poses = projectStudioKeyframes(project, { sceneId: project.scenes[0].id, frame });
  return project.sprites.flatMap((sprite) => {
    const animation = poses.get(sprite.id);
    if (!animation) return [];
    const castId = animation.castId ?? sprite.castId;
    const content = project.cast.find((member) => member.id === castId)!.content;
    const rendered = projectStudioSpriteProperties(sprite, content, { animation })!;
    return [
      {
        castId,
        name: sprite.name,
        transform: rendered.transform,
        opacity: rendered.opacity,
        scale: rendered.scale,
        color: rendered.color,
      },
    ];
  });
}

it('captures only the selected Score channels, holds the active Cast image at the cut and samples clipped curves exactly', () => {
  const { graph, project, input, image, sound } = fixture();
  const before = structuredClone(graph);
  const result = captureStudioFilmLoop(graph, input);
  const film = loopOf(result.graph, result.castId);
  expect(film).toMatchObject({ loop: true, audio: true, framing: 'scale' });
  const { source } = film;
  expect(source.channels.map((x) => x.name)).toEqual(['Wings', 'Titles']);
  expect(source.sprites.map((x) => x.name)).toEqual(['Caption', 'Wings']);
  expect(source.scene.frameCount).toBe(11);
  expect(source.stageLayerOrder).toBe('score');
  expect(source.spans.map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [0, 11],
    [3, 11],
  ]);
  expect(source.spans[0].castFrames?.[0]).toEqual({
    frame: 0,
    castId: image,
    widthScale: 2,
    heightScale: 0.5,
  });
  expect(source.spans[0].castFrames?.map((c) => c.frame)).toEqual([0, 3, 6]);
  expect(source.audioClips).toMatchObject([
    { firstFrame: 0, endFrame: 11, offsetFrames: 7, volume: 0.4, castId: sound },
  ]);
  expect(studioFilmLoopCastIds(source)).toEqual(new Set(project.cast.map((m) => m.id)));
  expect(JSON.stringify(source)).not.toContain(project.assets[0].data);
  const inner = { ...project, ...source, scenes: [source.scene] };
  for (let f = 0; f < source.scene.frameCount; f++)
    expect(view(inner, f)).toEqual(view(project, input.firstFrame + f));
  expect(source.tracks[0].keyframes).toHaveLength(11);
  expect(source.tracks[1].reversedSampling).toBe(true);
  expect(graph).toEqual(before);
  expect(source.sprites[1].transform).not.toBe(project.sprites[1].transform);
});

it('preserves editable full tracks, gaps, Cast changes and independent copies after deleting the original scene', () => {
  const { graph, project, input } = fixture();
  const saved = captureStudioFilmLoop(graph, { ...input, firstFrame: 0, endFrame: 30 });
  const film = loopOf(saved.graph, saved.castId);
  expect(film.source.tracks).toEqual(project.tracks);
  expect(film.source.tracks[0].keyframes).not.toBe(project.tracks![0].keyframes);
  expect(film.source.spans).toEqual(project.spans);
  const target = id();
  const empty = withStudioProject(saved.graph, {
    ...getStudioProject(saved.graph)!,
    scenes: [{ id: target, name: 'Recovered', frameCount: 5 }],
    channels: [],
    spans: [],
    sprites: [],
    tracks: [],
    audioClips: [],
  });
  const result = restoreStudioFilmLoop(empty, saved.castId, target, 4);
  const restored = getStudioProject(result.graph)!;
  expect(restored.scenes[0].frameCount).toBe(34);
  expect(restored.cast).toHaveLength(project.cast.length + 1);
  expect(restored.channels.map((c) => c.name)).toEqual(['Wings', 'Titles']);
  expect(restored.spans.map((s) => s.id)).toEqual(result.spanIds);
  expect(restored.audioClips?.map((c) => c.id)).toEqual(result.audioClipIds);
  expect(restored.audioClips?.[0]).toMatchObject({
    firstFrame: 5,
    endFrame: 25,
    offsetFrames: 3,
    sceneId: target,
  });
  const originalIds = new Set(
    [
      ...project.channels,
      ...project.spans,
      ...project.sprites,
      ...project.audioClips!,
      ...project.tracks!,
      ...project.tracks!.flatMap((t) => t.keyframes),
    ].map((item) => item.id),
  );
  for (const item of [
    ...restored.channels,
    ...restored.spans,
    ...restored.sprites,
    ...restored.audioClips!,
    ...restored.tracks!,
    ...restored.tracks!.flatMap((t) => t.keyframes),
  ])
    expect(originalIds.has(item.id)).toBe(false);
  for (let f = 0; f < 30; f++) expect(view(restored, f + 4)).toEqual(view(project, f));
  const twice = restoreStudioFilmLoop(result.graph, saved.castId, target, 4);
  expect(twice.spanIds.some((id) => result.spanIds.includes(id))).toBe(false);
  expect(getStudioProject(twice.graph)?.channels).toHaveLength(4);
  restored.sprites[1].transform.xPx = -100;
  expect(loopOf(result.graph, saved.castId).source.sprites[1].transform.xPx).toBe(10);
});

it('computes bounds from every visible frame with a rotated shape pivot, bitmap registration and per-frame proportions', () => {
  const { graph, input, project, wing } = fixture();
  project.tracks = [];
  const span = project.spans[0];
  const cut = { ...input, spanIds: [span.id], audioClipIds: [], firstFrame: 2, endFrame: 3 };
  wing.pivot = { x: 0, y: 0 };
  const shape = captureStudioFilmLoop(graph, cut);
  expect(loopOf(shape.graph, shape.castId).bounds).toEqual({
    ...p(4, 20),
    widthPx: 6,
    heightPx: 12,
  });
  delete wing.pivot;
  const image = captureStudioFilmLoop(graph, { ...cut, firstFrame: 3, endFrame: 4 });
  expect(loopOf(image.graph, image.castId).bounds).toEqual({
    ...p(13, 23),
    widthPx: 3,
    heightPx: 24,
  });
  const both = captureStudioFilmLoop(graph, { ...cut, endFrame: 4 });
  expect(loopOf(both.graph, both.castId).bounds).toEqual({
    ...p(13, 17),
    widthPx: 6,
    heightPx: 30,
  });
  const local = loopOf(both.graph, both.castId).source;
  local.tracks = [
    {
      id: id(),
      property: 'opacity',
      spanId: span.id,
      keyframes: [{ id: id(), frame: 1, value: 0 }],
    },
  ];
  expect(studioFilmLoopBounds(local, project.cast)).toEqual({
    ...p(13, 17),
    widthPx: 6,
    heightPx: 12,
  });
});

it('keeps sprite playback overrides independent of shared defaults and validates the start frame when replacing the source', () => {
  const { graph, input } = fixture();
  const capture = captureStudioFilmLoop(graph, input);
  const project = getStudioProject(capture.graph)!;
  const place = (): SpriteInstance => ({
    id: id(),
    castId: capture.castId,
    name: 'Screen',
    opacity: 1,
    transform: { ...p(1, 2), widthPx: 100, heightPx: 50, rotationRad: 0 },
  });
  const a = place(),
    b = place();
  project.sprites.push(a, b);
  const settings = { loop: false, audio: false, startFrame: 10 };
  const changed = setStudioSpriteFilmLoop(capture.graph, a.id, settings);
  expect(setStudioSpriteFilmLoop(changed, a.id, settings)).toBe(changed);
  const updated = updateStudioFilmLoop(changed, capture.castId, {
    name: ' Glide ',
    framing: 'crop',
    audio: false,
  });
  const saved = getStudioProject(updated)!;
  expect(saved.cast.at(-1)).toMatchObject({
    name: 'Glide',
    content: { framing: 'crop', loop: true, audio: false },
  });
  expect(saved.sprites.at(-2)?.filmLoop).toEqual(settings);
  expect(saved.sprites.at(-1)?.filmLoop).toBeUndefined();
  expect(updateStudioFilmLoop(updated, capture.castId, { audio: false })).toBe(updated);
  expect(() => setStudioSpriteFilmLoop(changed, b.id, { startFrame: 11 })).toThrow(
    'within this Film Loop',
  );
  const short = captureStudioFilmLoop(capture.graph, { ...input, endFrame: 10 });
  const source = loopOf(short.graph, short.castId).source;
  expect(() => updateStudioFilmLoop(changed, capture.castId, { source })).toThrow(
    'within this Film Loop',
  );
  const reset = setStudioSpriteFilmLoop(changed, a.id, null);
  expect(reset).toEqual(capture.graph);
  const replaced = updateStudioFilmLoop(reset, capture.castId, { source, loop: false });
  expect(loopOf(replaced, capture.castId).bounds).toEqual(
    studioFilmLoopBounds(source, project.cast),
  );
  const custom = { ...p(-5, 3), widthPx: 15, heightPx: 20 };
  expect(
    loopOf(updateStudioFilmLoop(replaced, capture.castId, { bounds: custom }), capture.castId)
      .bounds,
  ).toEqual(custom);
});

it('rejects graph references to absent, dynamic, nested or incompatible Cast members, including secondary frames', () => {
  const { graph, input, sound, label } = fixture();
  const result = captureStudioFilmLoop(graph, input);
  const change = (modify: (source: StudioFilmLoopSource) => void) => {
    const source = structuredClone(loopOf(result.graph, result.castId).source);
    modify(source);
    expect(() => updateStudioFilmLoop(result.graph, result.castId, { source })).toThrow(
      StudioDocumentError,
    );
  };
  change((source) => (source.sprites[0].castId = result.castId));
  change((source) => (source.sprites[0].castId = sound));
  change((source) => (source.spans[0].castFrames![1].castId = id()));
  change((source) => (source.spans[0].castFrames![1].castId = label));
  change((source) => (source.audioClips[0].castId = label));
  change((source) => (source.sprites[0].filmLoop = {}));
  change((source) => (source.sprites[0].bodyId = id()));
  change((source) => (source.sprites[0].nodeId = id()));
  change((source) => (source.sprites[0].editable = false));
  change((source) => (source.spans[0].moveable = true));
  change((source) => source.spans.push({ ...source.spans[1], id: id() }));
  change((source) => (source.tracks[0].spanId = id()));
  change((source) => (source.channels[0].sceneId = id()));
  change((source) => (source.audioClips[0].offsetFrames = -1));
  change((source) => (source.scene.frameCount = 3601));
  expect(() => validateStudioGraph(result.graph)).not.toThrow();
});

it('rejects unsupported captures, invalid trims and duplicated or absent selection IDs without changes', () => {
  const { graph, project, input } = fixture();
  const original = structuredClone(graph);
  for (const edit of [
    { firstFrame: -1 },
    { endFrame: 41 },
    { endFrame: 5 },
    { name: '  ' },
    { spanIds: [] },
    { spanIds: [id()] },
    { spanIds: [input.spanIds[0], input.spanIds[0]] },
    { audioClipIds: [id()] },
    { firstFrame: 22, endFrame: 23 },
  ])
    expect(() => captureStudioFilmLoop(graph, { ...input, ...edit })).toThrow(StudioDocumentError);
  expect(graph).toEqual(original);
  project.spans[1].moveable = true;
  expect(() => captureStudioFilmLoop(graph, input)).toThrow('draggable');
  delete project.spans[1].moveable;
  const content = project.cast[2].content;
  if (content.kind !== 'text') throw Error('Missing title');
  content.editable = false;
  expect(() => captureStudioFilmLoop(graph, input)).toThrow('static text');
});

it('checks portable audio offsets, playback settings and enclosing color restrictions', () => {
  const { graph, project, input } = fixture();
  for (const offsetFrames of [-1, 0.5, Number.MAX_SAFE_INTEGER])
    expect(() =>
      validateStudioAudioClip({ ...project.audioClips![0], offsetFrames }, 'clip'),
    ).toThrow(StudioDocumentError);
  const result = captureStudioFilmLoop(graph, input);
  const saved = getStudioProject(result.graph)!;
  const film = loopOf(result.graph, result.castId);
  expect(() =>
    validateStudioCastContent({ ...film, source: { ...film.source, injected: true } }, 'member'),
  ).toThrow('Unknown Studio field');
  expect(() =>
    validateStudioCastContent({ ...film, bounds: { ...film.bounds, widthPx: 0 } }, 'member'),
  ).toThrow('positive');
  expect(() => validateStudioCastContent({ ...film, framing: 'stretch' }, 'member')).toThrow(
    'scale',
  );
  expect(() =>
    setStudioSpriteFilmLoop(result.graph, project.sprites[1].id, { loop: true }),
  ).toThrow('Film Loop sprite');
  const host = { ...saved.sprites[0], castId: result.castId };
  saved.sprites[0] = host;
  host.color = '#ff8800';
  expect(() => validateStudioGraph(result.graph)).toThrow('color');
  delete host.color;
  saved.tracks!.push({
    id: id(),
    spanId: saved.spans[1].id,
    property: 'color',
    keyframes: [{ id: id(), frame: 0, value: '#446644' }],
  });
  expect(() => validateStudioGraph(result.graph)).toThrow('color');
});

it.each([true, false])(
  'copies just a Film Loop and its dependencies through Cast Collections (colliding IDs %s)',
  (collision) => {
    const { graph, project, input, image, sound, label, shape } = fixture();
    const omitted = {
      id: id(),
      name: 'Not captured',
      content: { kind: 'shape', shape: 'ellipse' },
    } as const;
    project.cast.push(omitted);
    const capture = captureStudioFilmLoop(graph, input);
    const selection = { memberIds: [capture.castId], behaviorIds: [] };
    const collection = createStudioCastCollection(capture.graph, 'Flight', selection);
    const saved = structuredClone(collection);
    expect(collection.members.map((m) => m.id)).toEqual([
      shape,
      image,
      label,
      sound,
      capture.castId,
    ]);
    expect(collection.assets).toEqual(project.assets);
    expect(collection.mediaAssets).toEqual(project.mediaAssets);
    const destination = emptyStudioProject();
    if (collision) {
      // All incoming IDs already mean something different here.
      destination.cast = collection.members.map(({ id, name }) => ({
        id,
        name,
        content: { kind: 'text', text: 'Local only' },
      }));
      destination.assets = [
        {
          ...project.assets[0],
          ...data(encodeBitmapPng(createBitmap(1, 1, '#0f0f0f'))),
          id: project.assets[0].id,
        },
      ];
      destination.mediaAssets = [
        {
          ...project.mediaAssets![0],
          ...data(new Uint8Array([0, 5, 8, 19])),
          id: project.mediaAssets![0].id,
        },
      ];
    }
    const target = withStudioProject(blankGraph('Destination'), destination);
    const preview = previewStudioCastCollectionImport(target, collection, selection);
    expect(preview.members.map((member) => member.source.id)).toEqual(
      collection.members.map((member) => member.id),
    );
    const result = importStudioCastCollection(target, collection, selection);
    const imported = getStudioProject(result.graph)!;
    const ids = new Map(preview.members.map(({ source }, i) => [source.id, result.memberIds[i]]));
    expect(result.memberIds).toHaveLength(5);
    for (const id of result.memberIds) expect(ids.has(id)).toBe(false);
    expect(imported.cast.slice(0, destination.cast.length)).toEqual(destination.cast);
    const film = loopOf(result.graph, ids.get(capture.castId)!);
    const original = loopOf(capture.graph, capture.castId);
    expect(film.source.scene).toEqual(original.source.scene);
    expect(film.source.channels).toEqual(original.source.channels);
    expect(film.source.tracks).toEqual(original.source.tracks);
    expect(film.source.sprites).toEqual(
      original.source.sprites.map((s) => ({ ...s, castId: ids.get(s.castId) })),
    );
    expect(film.source.spans[0].castFrames).toEqual(
      original.source.spans[0].castFrames!.map((k) => ({ ...k, castId: ids.get(k.castId) })),
    );
    expect(film.source.audioClips).toEqual([
      { ...original.source.audioClips[0], castId: ids.get(sound) },
    ]);
    const imageId = imported.assets.at(-1)!.id;
    const audioId = imported.mediaAssets!.at(-1)!.id;
    expect(imageId).not.toBe(project.assets[0].id);
    expect(audioId).not.toBe(project.mediaAssets![0].id);
    expect(imported.assets.at(-1)).toEqual({ ...project.assets[0], id: imageId });
    expect(imported.mediaAssets!.at(-1)).toEqual({ ...project.mediaAssets![0], id: audioId });
    expect(imported.cast.find((m) => m.id === ids.get(image))?.content).toMatchObject({
      kind: 'asset',
      assetId: imageId,
    });
    expect(imported.cast.find((m) => m.id === ids.get(sound))?.content).toEqual({
      kind: 'media',
      assetId: audioId,
    });
    expect(collection).toEqual(saved);
    // A damaged collection cannot silently bind a held frame to a destination member.
    const broken = {
      ...collection,
      members: collection.members.filter((m) => m.id !== image),
      assets: [],
    };
    expect(() => validateStudioCastCollection(broken)).toThrow();
    expect(() => importStudioCastCollection(target, broken, selection)).toThrow();
  },
);

it('combines the source onto one channel and restores separate editable artwork and audio', () => {
  const { graph, input, sceneId, project } = fixture();
  const combined = applyStudioFilmLoopEdit(graph, {
    kind: 'capture',
    input: { ...input, firstFrame: 1, endFrame: 24 },
    combine: true,
  });
  const saved = getStudioProject(combined.graph)!;
  expect(saved.sprites).toHaveLength(1);
  expect(saved.sprites[0].castId).toBe(combined.result.castId);
  expect(saved.spans).toHaveLength(1);
  expect(saved.spans[0]).toMatchObject({
    firstFrame: 1,
    endFrame: 24,
    channelId: project.channels[0].id,
  });
  expect(saved.audioClips ?? []).toEqual([]);
  const film = loopOf(combined.graph, combined.result.castId);
  expect(saved.sprites[0].transform).toMatchObject(film.bounds);
  const restored = applyStudioFilmLoopEdit(combined.graph, {
    kind: 'restore',
    castId: combined.result.castId,
    sceneId,
    firstFrame: 1,
  });
  const expanded = getStudioProject(restored.graph)!;
  expect(expanded.sprites.slice(1).map((s) => s.castId)).toEqual(
    project.sprites.map((s) => s.castId),
  );
  expect(expanded.audioClips).toMatchObject([
    { castId: project.audioClips![0].castId, firstFrame: 1, endFrame: 21, offsetFrames: 3 },
  ]);
  expect(expanded.tracks).toHaveLength(project.tracks!.length);
  expect(() => applyStudioFilmLoopEdit(graph, { kind: 'capture', input, combine: true })).toThrow(
    'all frames',
  );
});

it('refuses scripts attached to captured sprites or to Cast originals used only in an exposure', () => {
  const { graph, input, project, wing, image } = fixture();
  const script = {
    id: id(),
    name: 'Action',
    version: 4,
    source: 'on spriteActivated\n  pass\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  const binding = { id: id(), definitionId: script.id, enabled: true, parameters: {} };
  project.behaviorInstances = [{ ...binding, spriteId: wing.id }];
  validateStudioGraph(graph);
  expect(() => captureStudioFilmLoop(graph, input)).toThrow('sprite scripts');
  delete project.behaviorInstances;
  script.source = 'on castPointer\n  pass\nend';
  project.castBehaviors = [{ ...binding, castId: image }];
  validateStudioGraph(graph);
  expect(() => captureStudioFilmLoop(graph, input)).toThrow('Cast scripts');
});

it('bounds playback cost across all placements of a shared member', () => {
  const { graph, input } = fixture();
  const result = captureStudioFilmLoop(graph, input);
  const saved = getStudioProject(result.graph)!;
  const film = loopOf(result.graph, result.castId);
  function place(count: number) {
    return Array.from({ length: count }, () => ({
      ...saved.sprites[0],
      id: id(),
      castId: result.castId,
    }));
  }
  saved.sprites.push(...place(256));
  validateStudioGraph(result.graph);
  saved.sprites.push(...place(1));
  expect(() => validateStudioGraph(result.graph)).toThrow('inner audio clips');
  film.source.audioClips = [];
  saved.sprites.push(...place(1792));
  expect(() => validateStudioGraph(result.graph)).toThrow('inner sprites');
});

it.each([true, false])(
  'rewrites only the shared Cast references when remapping the graph (clone %s)',
  (clone) => {
    const { graph, input, image, shape, label, sound } = fixture();
    const result = captureStudioFilmLoop(graph, input);
    const original = structuredClone(result.graph);
    const film = loopOf(result.graph, result.castId);
    const idMap = createStudioIdMap();
    idMap.cast.set(image, id());
    idMap.cast.set(result.castId, id());
    idMap.scenes.set(input.sceneId, id());
    const copy = remapStudioGraph(result.graph, new Map(), { clone, idMap });
    validateStudioGraph(copy);
    const remapped = getStudioProject(copy)!;
    const source = loopOf(copy, idMap.cast.get(result.castId)!).source;
    expect(remapped.scenes[0].id).toBe(idMap.scenes.get(input.sceneId));
    expect(source.scene).toEqual(film.source.scene);
    expect(source.channels).toEqual(film.source.channels);
    expect(source.tracks).toEqual(film.source.tracks);
    const ref = (key: string) => idMap.cast.get(key) ?? key;
    expect(source.sprites).toEqual(
      film.source.sprites.map((sprite) => ({ ...sprite, castId: ref(sprite.castId) })),
    );
    expect(source.spans[0].castFrames?.map((k) => k.castId)).toEqual([
      ref(image),
      ref(shape),
      ref(image),
    ]);
    expect(source.spans.map((s) => s.id)).toEqual(film.source.spans.map((s) => s.id));
    expect(source.audioClips).toEqual([{ ...film.source.audioClips[0], castId: ref(sound) }]);
    expect(studioFilmLoopCastIds(source)).toEqual(new Set([image, shape, label, sound].map(ref)));
    expect(result.graph).toEqual(original);
  },
);

it('copies a Film Loop placement independently and reverses the outer track without changing the saved film or phase', () => {
  const { graph, input, sceneId } = fixture();
  const { graph: combined, result } = applyStudioFilmLoopEdit(graph, {
    kind: 'capture',
    input: { ...input, firstFrame: 1, endFrame: 24 },
    combine: true,
  });
  const project = getStudioProject(combined)!;
  project.scenes[0].frameCount = 60;
  const sprite = project.sprites[0],
    span = project.spans[0];
  const settings = { loop: false, audio: false, startFrame: 7 };
  sprite.filmLoop = settings;
  project.tracks = [
    {
      id: id(),
      spanId: span.id,
      property: 'position',
      keyframes: [
        { id: id(), frame: 0, value: p(0, 0), easing: 'ease-in' },
        { id: id(), frame: 22, value: p(90, -10) },
      ],
    },
  ];
  const original = structuredClone(loopOf(combined, result.castId));
  const copied = pasteStudioScoreSprites(combined, copyStudioScoreSprites(combined, [span.id]), {
    sceneId,
    channelId: project.channels[1].id,
    frame: 30,
  });
  const pasted = getStudioProject(copied.graph)!;
  expect(pasted.sprites.find((s) => s.id === copied.spriteId)).toMatchObject({
    castId: result.castId,
    filmLoop: settings,
  });
  expect(copied.spriteId).not.toBe(sprite.id);
  const reversed = reverseStudioSpanSequence(copied.graph, sceneId, copied.spanIds);
  const after = getStudioProject(reversed)!;
  const sample = (project: StudioProjectV1, offset: number) =>
    projectStudioKeyframes(project, { sceneId, frame: 30 + offset }, true, undefined, true).get(
      copied.spriteId,
    )!;
  for (let i = 0; i < 23; i++) {
    expect(sample(after, i).position).toEqual(sample(pasted, 22 - i).position);
    expect(sample(after, i).filmFrame).toBe(Math.min(7 + i, 22));
    expect(sample(after, i).filmFrame).toBe(sample(pasted, i).filmFrame);
  }
  expect(after.sprites.every((s) => s.filmLoop?.startFrame === 7)).toBe(true);
  expect(loopOf(reversed, result.castId)).toEqual(original);
  const independent = getStudioProject(setStudioSpriteFilmLoop(reversed, copied.spriteId, null))!;
  expect(independent.sprites.find((s) => s.id === sprite.id)?.filmLoop).toEqual(settings);
  expect(independent.sprites.find((s) => s.id === copied.spriteId)?.filmLoop).toBeUndefined();
});

it('captures a trimmed hold with one local boundary key for each playback direction', () => {
  const { graph, project, input } = fixture();
  const spanId = project.spans[0].id;
  project.tracks = [
    {
      id: id(),
      spanId,
      property: 'position',
      keyframes: [{ id: id(), frame: 1, value: p(27, 0) }],
    },
    {
      id: id(),
      spanId,
      property: 'scale',
      reversedSampling: true,
      keyframes: [{ id: id(), frame: 15, value: 2 }],
    },
    { id: id(), spanId, property: 'rotation', keyframes: [{ id: id(), frame: 15, value: 1 }] },
  ];
  const result = captureStudioFilmLoop(graph, input);
  const local = loopOf(result.graph, result.castId).source;
  expect(local.tracks.map((track) => track.keyframes.map((key) => key.frame))).toEqual([
    [0],
    [10],
    [],
  ]);
  const inner = { ...project, ...local, scenes: [local.scene] };
  for (let f = 0; f < local.scene.frameCount; f++)
    expect(view(inner, f)).toEqual(view(project, input.firstFrame + f));
});
