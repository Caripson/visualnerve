import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import {
  placeStudioMember,
  placeStudioSpriteAtPlayhead,
  withStudioProject,
} from '../src/studio/authoring';
import {
  deleteStudioCastMember,
  pruneReleasedStudioCastOriginals,
  updateStudioCastContent,
  upsertStudioCastMember,
  type StudioCastOriginalBatch,
} from '../src/studio/cast-authoring';
import {
  createStudioCastCollection,
  importStudioCastCollection,
  validateStudioCastCollection,
} from '../src/studio/cast-collections';
import {
  emptyStudioProject,
  getStudioProject,
  validateStudioCastContent,
  type CastContent,
} from '../src/studio/document';
import { remapStudioGraph } from '../src/studio/graph-remap';
import type { StudioMediaAssetV1 } from '../src/studio/media-definition';
import { projectStudioPlayer, validateStudioPlayerContent } from '../src/studio/player/document';

const id = () => crypto.randomUUID();

function original(n: number, durationMs: number, video = false): StudioMediaAssetV1 {
  return {
    id: id(),
    formatVersion: 1,
    encoding: 'base64',
    sha256: String(n).repeat(64),
    byteLength: 1,
    data: btoa(String(n)),
    durationMs,
    ...(video
      ? ({ kind: 'video', mime: 'video/mp4', widthPx: 320, heightPx: 180 } as const)
      : ({ kind: 'audio', mime: 'audio/wav' } as const)),
  };
}

function fixture() {
  const project = emptyStudioProject();
  const sceneId = id(),
    castId = id(),
    voiceId = id();
  const video = original(1, 4000, true),
    swedish = original(2, 2000),
    english = original(3, 8000),
    other = original(4, 6000);
  project.scenes.push({ id: sceneId, name: 'Ferry', frameCount: 120 });
  project.channels.push({ id: id(), name: 'Screen', sceneId });
  project.mediaAssets = [video, swedish, english, other];
  const content: Extract<CastContent, { kind: 'media' }> = {
    kind: 'media',
    assetId: video.id,
    audioTrack: 3,
    textTrack: 4,
    tracks: [
      { kind: 'audio', name: 'Svenska', assetId: swedish.id },
      {
        kind: 'text',
        name: 'Text',
        cues: [
          { startMs: 200, endMs: 1500, text: 'Nästa hållplats\nSkärgården' },
          { startMs: 1500, endMs: 4000, text: 'Välkommen ombord! ⛴️' },
        ],
      },
      { kind: 'audio', name: 'English', assetId: english.id },
    ],
  };
  project.cast.push(
    { id: castId, name: 'Ferry', content },
    { id: voiceId, name: 'Voice', content: { kind: 'media', assetId: swedish.id } },
    { id: id(), name: 'Unused', content: { kind: 'media', assetId: other.id } },
  );
  const graph = withStudioProject(blankGraph('Ferry'), project);
  return { graph, project, sceneId, castId, voiceId, content, video, swedish, english, other };
}

it('only accepts boolean Direct to Stage settings on videos and animated GIFs', () => {
  const { graph, castId, voiceId, content, swedish } = fixture();
  const gif = { kind: 'animatedGif', frames: [{ assetId: id(), delayMs: 100 }] };
  for (const directToStage of [true, false]) {
    const next = updateStudioCastContent(graph, castId, { ...content, directToStage });
    expect(getStudioProject(next)!.cast[0].content).toEqual({ ...content, directToStage });
    expect(getStudioProject(next)!.mediaAssets).toEqual(getStudioProject(graph)!.mediaAssets);
    expect(() => validateStudioCastContent({ ...gif, directToStage }, 'content')).not.toThrow();
    expect(() =>
      updateStudioCastContent(graph, voiceId, {
        kind: 'media',
        assetId: swedish.id,
        directToStage,
      }),
    ).toThrow(/Direct to Stage/);
    for (const other of [
      { kind: 'text', text: 'Ferry' },
      { kind: 'shape', shape: 'rectangle' },
      { kind: 'asset', assetId: id() },
    ])
      expect(() => validateStudioCastContent({ ...other, directToStage }, 'content')).toThrow(
        /Direct to Stage/,
      );
  }
  for (const sample of [content, gif]) {
    for (const directToStage of [0, 1, 'true', null, undefined, {}])
      expect(() => validateStudioCastContent({ ...sample, directToStage }, 'content')).toThrow(
        /true or false/,
      );
  }
  expect(getStudioProject(graph)!.cast[0].content).not.toHaveProperty('directToStage');
});

it('validates explicit default track numbers, names and the kind of each referenced original', () => {
  const { graph, castId, voiceId, content, swedish, video } = fixture();
  const save = (next: Partial<typeof content>) =>
    updateStudioCastContent(graph, castId, { ...content, ...next });
  for (const audioTrack of [0, 2, 3, 5])
    expect(() => save({ audioTrack, textTrack: 0 })).not.toThrow();
  for (const audioTrack of [-1, 1, 3.5, 4, 6]) expect(() => save({ audioTrack })).toThrow();
  for (const textTrack of [1, 2, 3, 5, 6]) expect(() => save({ textTrack })).toThrow(/text track/);
  expect(() => save({ tracks: [] })).toThrow(/audio track/);
  expect(() => save({ tracks: [], audioTrack: 2, textTrack: 0 })).not.toThrow();
  for (const name of ['', ' English', 'English', 'a'.repeat(81), 'a\nb']) {
    expect(() =>
      save({ tracks: [{ kind: 'audio', name, assetId: swedish.id }, ...content.tracks!.slice(1)] }),
    ).toThrow(/distinct name/);
  }
  for (const assetId of [video.id, id()]) {
    expect(() =>
      save({ tracks: [{ kind: 'audio', name: 'Voice', assetId }, ...content.tracks!.slice(1)] }),
    ).toThrow(/audio original/);
  }
  expect(() =>
    updateStudioCastContent(graph, voiceId, { kind: 'media', assetId: swedish.id, audioTrack: 0 }),
  ).toThrow(/Only video/);
  const tracks = Array.from({ length: 16 }, (_, i) => ({
    kind: 'audio' as const,
    name: String(i),
    assetId: swedish.id,
  }));
  expect(() => save({ tracks, audioTrack: 18, textTrack: 0 })).not.toThrow();
  expect(() => save({ tracks: [...tracks, tracks[0]] })).toThrow(/16 additional/);
});

it('rejects overlapping or invalid text cues and forbids mixed and unexpected fields', () => {
  const { graph, castId, video, swedish } = fixture();
  const cue = { startMs: 0, endMs: 1000, text: 'Sea' };
  const save = (cues: (typeof cue)[]) =>
    updateStudioCastContent(graph, castId, {
      kind: 'media',
      assetId: video.id,
      tracks: [{ kind: 'text', name: 'English', cues }],
      textTrack: 3,
    });
  for (const text of ['', ' ', '\u0000', 'x\ry', '\ud800', 'a'.repeat(513)])
    expect(() => save([{ ...cue, text }])).toThrow(/plain text/);
  expect(() => save([{ ...cue, text: 'a'.repeat(512) }])).not.toThrow();
  expect(() => save([])).toThrow(/at least one/);
  for (const startMs of [-1, 0.1, 1000, 1001]) expect(() => save([{ ...cue, startMs }])).toThrow();
  expect(() => save([cue, { ...cue, startMs: 999, endMs: 1001 }])).toThrow(/overlaps/);
  expect(() => save([{ ...cue, endMs: 4001 }])).toThrow(/4000 ms/);
  const cues = Array.from({ length: 1000 }, (_, i) => ({ text: 'Song', startMs: i, endMs: i + 1 }));
  expect(() => save(cues)).not.toThrow();
  expect(() => save([...cues, cue])).toThrow(/1000 cues/);
  for (const track of [
    { kind: 'audio', name: 'Voice', assetId: swedish.id, cues: [cue] },
    { kind: 'text', name: 'Song', assetId: swedish.id, cues: [cue] },
    { kind: 'text', name: 'Song', cues: [{ ...cue, html: '<b>Sea</b>' }] },
    { kind: 'text', name: 'Song', cues: [cue], src: 'remote.vtt' },
    { kind: 'picture', name: 'Voice', assetId: swedish.id },
  ])
    expect(() =>
      validateStudioCastContent({ kind: 'media', assetId: video.id, tracks: [track] }, 'content'),
    ).toThrow();
});

it('retains shared audio through Cast deletion and releases detached originals even if video bytes stay put', () => {
  const { graph, castId, voiceId, video, swedish, other, content } = fixture();
  const withoutVoice = deleteStudioCastMember(graph, voiceId);
  expect(getStudioProject(withoutVoice)!.mediaAssets).toEqual(getStudioProject(graph)!.mediaAssets);
  const onlyVideo = updateStudioCastContent(withoutVoice, castId, {
    kind: 'media',
    assetId: video.id,
  });
  expect(getStudioProject(onlyVideo)!.mediaAssets).toEqual([video, other]);
  expect(getStudioProject(deleteStudioCastMember(graph, castId))!.mediaAssets).toEqual([
    swedish,
    other,
  ]);
  const batch: StudioCastOriginalBatch = {
    source: () => getStudioProject(graph),
    releasedOriginals: [],
  };
  const back = upsertStudioCastMember(onlyVideo, { id: castId, name: 'Ferry', content }, batch);
  expect(getStudioProject(back)!.mediaAssets).toEqual(getStudioProject(graph)!.mediaAssets);
  const deferred = upsertStudioCastMember(
    back,
    { id: castId, name: 'Ferry', content: { kind: 'media', assetId: video.id } },
    batch,
  );
  expect(getStudioProject(deferred)!.mediaAssets).toHaveLength(4);
  expect(
    getStudioProject(pruneReleasedStudioCastOriginals(deferred, batch.releasedOriginals))!
      .mediaAssets,
  ).toEqual([video, other]);
});

it('remaps track references across graph and Cast copies and carries unselected originals into Player', () => {
  const { graph: initial, sceneId, castId, video, swedish, english, content: original } = fixture();
  const content = { ...original, directToStage: true };
  const graph = updateStudioCastContent(initial, castId, content);
  const placement = placeStudioMember(graph, castId, { xPx: 0, yPx: 0 });
  const placed = placeStudioSpriteAtPlayhead(placement.graph, placement.spriteId, {
    frame: 0,
  }).graph;
  const selection = { memberIds: [castId], behaviorIds: [] };
  const collection = createStudioCastCollection(placed, 'Tours', selection);
  expect(collection.mediaAssets).toEqual([video, swedish, english]);
  const clone = remapStudioGraph(placed, new Map(), { clone: true });
  const copy = importStudioCastCollection(blankGraph('Empty'), collection, selection).graph;
  for (const graph of [clone, copy]) {
    const project = getStudioProject(graph)!;
    const [picture, sv, en] = project.mediaAssets!;
    expect(picture.id).not.toEqual(video.id);
    expect(sv.id).not.toEqual(swedish.id);
    expect(en.id).not.toEqual(english.id);
    expect(project.cast[0].content).toEqual({
      ...content,
      assetId: picture.id,
      tracks: [
        { ...content.tracks![0], assetId: sv.id },
        content.tracks![1],
        { ...content.tracks![2], assetId: en.id },
      ],
    });
  }
  const again = importStudioCastCollection(copy, collection, selection).graph;
  expect(getStudioProject(again)!.mediaAssets).toEqual(getStudioProject(copy)!.mediaAssets);
  expect(getStudioProject(again)!.cast[1].content).toEqual(getStudioProject(copy)!.cast[0].content);
  const exported = projectStudioPlayer(
    placed,
    { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
    { seed: 1, durationSeconds: 4 },
  );
  expect(exported.dependencies.assetIds).toEqual([video.id, swedish.id, english.id]);
  const project = getStudioProject(validateStudioPlayerContent(exported.content).graph)!;
  expect(project.mediaAssets).toEqual([video, swedish, english]);
  expect(project.cast).toHaveLength(1);
  expect(project.cast[0].content).toEqual(content);
  collection.mediaAssets.pop();
  expect(() => validateStudioCastCollection(collection)).toThrow();
  project.mediaAssets!.pop();
  expect(() => validateStudioPlayerContent(exported.content)).toThrow();
});
