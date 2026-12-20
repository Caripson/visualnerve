import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { backupGraphIdentity } from '../src/storage/backup-identity';
import {
  addStudioSpan,
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  updateStudioSpanVolume,
  updateStudioSprite,
  withStudioProject,
} from '../src/studio/authoring';
import {
  applyStudioBridgeCommands,
  readStudioBridgeProjection,
} from '../src/studio/bridge-commands';
import {
  deleteStudioCastMember,
  updateStudioCastContent,
  upsertStudioCastMember,
} from '../src/studio/cast-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioCastContent,
  type StudioAudioClip,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import {
  placeStudioAudioClip,
  removeStudioScene,
  upsertStudioAudioClip,
  upsertStudioScene,
} from '../src/studio/score-authoring';

function fixture() {
  const scene = { id: crypto.randomUUID(), name: 'Intro', frameCount: 30 };
  const channel = { id: crypto.randomUUID(), sceneId: scene.id, name: 'Picture' };
  // These are structural fixtures. Browser tests verify the original containers and decoding.
  const asset = {
    formatVersion: 1,
    encoding: 'base64',
    byteLength: 1,
    durationMs: 200,
    data: 'AA==',
    sha256: 'a'.repeat(64),
  } as const;
  const mediaAssets: StudioMediaAssetV1[] = [
    { ...asset, id: crypto.randomUUID(), kind: 'audio', mime: 'audio/wav' },
    {
      ...asset,
      id: crypto.randomUUID(),
      kind: 'video',
      mime: 'video/webm',
      widthPx: 640,
      heightPx: 480,
    },
  ];
  const cast = mediaAssets.map(({ kind, id }) => ({
    id: crypto.randomUUID(),
    name: kind,
    content: { kind: 'media', assetId: id } as const,
  }));
  const graph = withStudioProject(blankGraph('Media authoring'), {
    ...emptyStudioProject(),
    scenes: [scene],
    channels: [channel],
    mediaAssets,
    cast,
  });
  return { graph, scene, channel, audio: cast[0], video: cast[1] };
}

it('checks sorted, unique source times, strict cue fields and code unit limits', () => {
  const { graph, video } = fixture();
  const check = (cuePoints: unknown) =>
    validateStudioCastContent({ ...video.content, cuePoints }, 'content');
  const first = { name: '', timeMs: 0 };
  const last = { name: '⭐'.repeat(80), timeMs: 604800000 };
  check([]);
  check([first, last]);
  check(Array.from({ length: 256 }, (_, timeMs) => ({ name: '🟢'.repeat(40), timeMs })));
  for (const bad of [
    null,
    {},
    [null],
    [{ timeMs: 0 }],
    [{ name: '' }],
    [{ ...first, extra: true }],
    [first, first],
    [last, first],
    Array.from({ length: 257 }, (_, timeMs) => ({ name: '', timeMs })),
    ...[-1, 0.5, '1', 604800001].map((timeMs) => [{ name: '', timeMs }]),
    ...[' x', 'x ', 'a\u007fb', 'a\nb', '\ud800', '\udc00', '🟢'.repeat(41)].map((name) => [
      { name, timeMs: 1 },
    ]),
  ])
    expect(() => check(bad)).toThrow();
  expect(() =>
    updateStudioCastContent(graph, video.id, {
      ...video.content,
      cuePoints: [{ name: '', timeMs: 200 }],
    }),
  ).toThrow(/cue at 200 ms/);
});

it('keeps cues on a Cast member through upsert and graph duplication, independently of the original', () => {
  const { graph, video } = fixture();
  const alias = { ...video, id: crypto.randomUUID(), name: 'Alias' };
  const shared = upsertStudioCastMember(graph, alias);
  const cuePoints = [
    { name: '', timeMs: 0 },
    { name: 'Beat', timeMs: 50 },
    { name: 'Beat', timeMs: 199 },
  ];
  const marked = upsertStudioCastMember(shared, {
    ...video,
    content: { ...video.content, cuePoints },
  });
  const copy = getStudioProject(remapStudioGraph(marked, new Map(), { clone: true }))!;
  const assetId = copy.mediaAssets![1].id;
  expect(assetId).not.toBe(video.content.assetId);
  expect(copy.cast[1].content).toEqual({ kind: 'media', assetId, cuePoints });
  expect(copy.cast[2].content).toEqual({ kind: 'media', assetId });
  expect(getStudioProject(shared)?.cast[1].content).toEqual(video.content);
});

it('defaults each video placement axis to the shared original throughout bridge commands', () => {
  const { graph, scene, video } = fixture();
  const original = placeStudioMember(graph, video.id, { xPx: 0, yPx: 0 });
  const [sprite] = getStudioProject(original.graph)!.sprites;
  const resized = updateStudioSprite(original.graph, sprite.id, {
    transform: { ...sprite.transform, widthPx: 210, heightPx: 110 },
  });
  const untimed = crypto.randomUUID();
  const timed = crypto.randomUUID();
  const spanId = crypto.randomUUID();
  const result = applyStudioBridgeCommands(resized, {
    baseVersion: resized.diagram.version,
    actions: [
      {
        type: 'sprite.place',
        spriteId: untimed,
        castId: video.id,
        position: { xPx: 4, yPx: 6, widthPx: 165 },
      },
      {
        type: 'sprite.placeAtPlayhead',
        spriteId: timed,
        castId: video.id,
        position: { xPx: 10, yPx: 20, heightPx: 145 },
        sceneId: scene.id,
        frame: 2,
        spanId,
      },
    ],
  });
  const saved = getStudioProject(result.graph)!;
  expect(saved.sprites).toMatchObject([
    { id: sprite.id, castId: video.id, transform: { widthPx: 210, heightPx: 110 } },
    { id: untimed, castId: video.id, transform: { widthPx: 165, heightPx: 360 } },
    { id: timed, castId: video.id, transform: { widthPx: 480, heightPx: 145 } },
  ]);
  expect(saved.spans).toMatchObject([{ id: spanId, spriteId: timed, firstFrame: 2, endFrame: 8 }]);
  expect(saved.mediaAssets).toEqual(getStudioProject(graph)!.mediaAssets);
});

it('preserves video volume and rejects incompatible Cast sources during sprite reassignment', () => {
  const { graph, scene, channel, audio, video } = fixture();
  const replacement = { ...video, name: 'Alternate video', id: crypto.randomUUID() };
  const still = {
    id: crypto.randomUUID(),
    name: 'Still artwork',
    content: { kind: 'shape', shape: 'rectangle' } as const,
  };
  const withChoices = upsertStudioCastMember(upsertStudioCastMember(graph, replacement), still);
  const { graph: prepared, spriteId } = placeStudioMember(withChoices, video.id, {
    xPx: 20,
    yPx: 20,
  });
  const placed = placeStudioSpriteAtPlayhead(prepared, spriteId, {
    sceneId: scene.id,
    channelId: channel.id,
    frame: 3,
  });
  const saved = updateStudioSpanVolume(placed.graph, placed.spanId, 0.4);
  expect(() => updateStudioSprite(saved, spriteId, { castId: audio.id })).toThrow(/compatible/);
  expect(() => updateStudioSprite(saved, spriteId, { castId: still.id })).toThrow(/compatible/);
  const updated = updateStudioSprite(saved, spriteId, { castId: replacement.id });
  const before = getStudioProject(saved)!;
  expect(getStudioProject(updated)).toEqual({
    ...before,
    sprites: before.sprites.map((sprite) => ({ ...sprite, castId: replacement.id })),
  });
});

it('keeps named audio tracks and their shared original coherent through scene edits and backup remapping', () => {
  const { graph, scene, audio, video } = fixture();
  const placed = placeStudioAudioClip(graph, audio.id, scene.id, 26);
  const [clip] = getStudioProject(placed)!.audioClips!;
  expect(clip).toMatchObject({ firstFrame: 26, endFrame: 30, volume: 1, name: audio.name });
  expect(upsertStudioAudioClip(placed, clip)).toBe(placed);
  expect(() => upsertStudioAudioClip(placed, { ...clip, castId: video.id })).toThrow(
    /Choose an audio member/,
  );
  expect(() => upsertStudioAudioClip(placed, { ...clip, endFrame: 31 })).toThrow(
    /must fit within its scene/,
  );
  expect(() => placeStudioMember(graph, audio.id, { xPx: 0, yPx: 0 })).toThrow(
    /Place audio on its Score track/,
  );
  expect(() => deleteStudioCastMember(placed, audio.id)).toThrow(/Score clips/);
  expect(() => upsertStudioScene(placed, { ...scene, frameCount: 29 })).toThrow(
    /needs at least 30 frames/,
  );

  const cloned = remapStudioGraph(placed, new Map(), { clone: true });
  const copy = getStudioProject(cloned)!;
  const [copiedClip] = copy.audioClips!;
  expect(copiedClip).toEqual({
    ...clip,
    id: copiedClip.id,
    sceneId: copy.scenes[0].id,
    castId: copy.cast[0].id,
  });
  expect(copiedClip.id).not.toBe(clip.id);
  expect(copy.cast[0].content).toEqual({ kind: 'media', assetId: copy.mediaAssets![0].id });
  expect(copy.mediaAssets![0].id).not.toBe(getStudioProject(placed)!.mediaAssets![0].id);
  const idMap = backupGraphIdentity(placed, cloned).studio;
  const quieter = upsertStudioAudioClip(placed, { ...clip, volume: 0.35 });
  expect(
    getStudioProject(remapStudioGraph(quieter, new Map(), { clone: true, idMap }))?.audioClips,
  ).toEqual([{ ...copiedClip, volume: 0.35 }]);

  const withoutScene = removeStudioScene(placed, scene.id);
  const withoutCast = deleteStudioCastMember(withoutScene, audio.id);
  expect(getStudioProject(withoutCast)?.audioClips).toBeUndefined();
  expect(getStudioProject(withoutCast)?.mediaAssets?.map(({ kind }) => kind)).toEqual(['video']);
});

it('releases an unplaced media original after its last Cast reference changes', () => {
  const { graph, scene, audio, video } = fixture();
  const project = getStudioProject(graph)!;
  const alias = { ...audio, id: crypto.randomUUID(), name: 'Audio alias' };
  const shared = withStudioProject(graph, { ...project, cast: [...project.cast, alias] });
  const shape = { kind: 'shape', shape: 'rectangle' } as const;
  const changed = updateStudioCastContent(shared, audio.id, shape);
  expect(getStudioProject(changed)?.mediaAssets).toEqual(project.mediaAssets);
  const released = updateStudioCastContent(changed, alias.id, video.content);
  expect(getStudioProject(released)?.mediaAssets).toEqual([project.mediaAssets![1]]);
  expect(updateStudioCastContent(released, alias.id, video.content)).toBe(released);

  const placed = placeStudioAudioClip(graph, audio.id, scene.id, 0);
  expect(() => updateStudioCastContent(placed, audio.id, shape)).toThrow(
    expect.objectContaining({ status: 422 }),
  );
  expect(getStudioProject(placed)?.mediaAssets).toEqual(project.mediaAssets);
});

it('edits video range and volume independently and exposes metadata without bytes', () => {
  const { graph, scene, channel, audio, video } = fixture();
  const sprite = placeStudioMember(graph, video.id, { xPx: 0, yPx: 0 });
  expect(getStudioProject(sprite.graph)!.sprites[0].transform).toMatchObject({
    widthPx: 480,
    heightPx: 360,
  });
  const scheduled = addStudioSpan(sprite.graph, sprite.spriteId, channel.id, 10, 2).graph;
  const [span] = getStudioProject(scheduled)!.spans;
  expect(span.endFrame).toBe(16);
  const stage = placeStudioSpriteAtPlayhead(sprite.graph, sprite.spriteId, {
    sceneId: scene.id,
    channelId: channel.id,
    frame: 10,
    stillDurationFrames: 2,
  });
  expect(getStudioProject(stage.graph)!.spans[0]).toMatchObject({ firstFrame: 10, endFrame: 16 });
  const apply = (current: typeof graph, ...actions: object[]) =>
    applyStudioBridgeCommands(current, { baseVersion: current.diagram.version, actions }).graph;
  const clip: StudioAudioClip = {
    id: crypto.randomUUID(),
    sceneId: scene.id,
    castId: audio.id,
    name: 'Narration',
    firstFrame: 2,
    endFrame: 12,
    volume: 0.25,
  };
  const edited = apply(
    scheduled,
    { type: 'audioClip.upsert', clip },
    { type: 'span.upsert', span: { ...span, mediaVolume: 0 } },
  );
  const shifted = apply(edited, { type: 'span.upsert', span: { ...span, firstFrame: 11 } });
  expect(getStudioProject(shifted)?.spans).toEqual([{ ...span, firstFrame: 11, mediaVolume: 0 }]);
  expect(getStudioProject(shifted)?.audioClips).toEqual([clip]);
  const visible = readStudioBridgeProjection(shifted).project!;
  expect(visible.mediaAssets).toHaveLength(2);
  for (const asset of visible.mediaAssets!) expect(asset).not.toHaveProperty('data');
  expect(() => apply(shifted, { type: 'span.upsert', span: { ...span, mediaVolume: 2 } })).toThrow(
    /Choose a volume/,
  );
  expect(
    getStudioProject(apply(shifted, { type: 'audioClip.remove', clipId: clip.id }))?.audioClips,
  ).toBeUndefined();
});
