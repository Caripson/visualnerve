import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { newNode } from '../src/model/types';
import { getStudioProject, validateStudioGraph } from '../src/studio/document';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { moveStudioChannel } from '../src/studio/score-authoring';
import {
  copyStudioScoreSprites,
  pasteStudioScoreSprites,
  reviewStudioScorePaste,
} from '../src/studio/score-clipboard';

const id = () => crypto.randomUUID();

function fixture() {
  const graph = createStudioPhysicsExample('bounce');
  const studio = getStudioProject(graph)!;
  const [scene] = studio.scenes;
  const channels = ['Background', 'Animation', 'Video'].map((name) => ({
    id: id(),
    sceneId: scene.id,
    name,
  }));
  studio.channels.push(...channels);
  const ball = studio.sprites.find(({ name }) => name === 'Ball')!;
  const node = newNode(graph.diagram.id, { title: 'Linked chart node' });
  graph.nodes.push(node);
  ball.nodeId = node.id;

  const bytes = Buffer.from([0, 0, 0, 12, 102, 116, 121, 112, 105, 115, 111, 109]);
  const videoOriginal = {
    id: id(),
    kind: 'video',
    formatVersion: 1,
    mime: 'video/mp4',
    encoding: 'base64',
    byteLength: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    data: bytes.toString('base64'),
    widthPx: 64,
    heightPx: 32,
    durationMs: 200,
  } as const;
  const castId = id();
  const video = { ...ball, id: id(), castId, name: 'Clip', bodyId: undefined, nodeId: undefined };
  delete video.bodyId;
  delete video.nodeId;
  studio.mediaAssets = [videoOriginal];
  studio.cast.push({
    id: castId,
    name: 'Clip',
    content: { kind: 'media', assetId: videoOriginal.id },
  });
  studio.sprites.push(video);

  const moving = {
    id: id(),
    channelId: channels[1].id,
    spriteId: ball.id,
    firstFrame: 7,
    endFrame: 12,
    moveable: true,
  };
  const later = {
    id: id(),
    channelId: channels[0].id,
    spriteId: ball.id,
    firstFrame: 13,
    endFrame: 18,
  };
  const media = {
    id: id(),
    channelId: channels[2].id,
    spriteId: video.id,
    firstFrame: 9,
    endFrame: 15,
    mediaVolume: 0.4,
  };
  studio.spans = [
    ...studio.spans.filter(({ spriteId }) => spriteId !== ball.id),
    moving,
    later,
    media,
  ];
  const track = {
    id: id(),
    spanId: media.id,
    property: 'position',
    keyframes: [
      { id: id(), frame: 0, easing: 'ease-out', value: { xPx: 30, yPx: 40 } },
      { id: id(), frame: 5, value: { xPx: 130, yPx: 70 } },
    ],
  } as const;
  studio.tracks = [{ ...track, keyframes: [...track.keyframes] }];
  const propertyBinding = {
    id: id(),
    spriteId: video.id,
    source: { kind: 'body', bodyId: ball.bodyId!, metric: 'speedMps' },
    min: 0,
    max: 10,
    target: { kind: 'opacity', from: 0.25, to: 1 },
  } as const;
  studio.propertyBindings = [propertyBinding];

  const library = getBehaviorLibrary(graph);
  const definition = {
    id: id(),
    name: 'Paired action',
    version: 4,
    source: `parameter target as text
parameter ownSpan as text
on spriteActivated
  if event.spanId == ownSpan then
    send "ready" to sprite target
  end if
end`,
  };
  const behavior = {
    id: id(),
    spanId: moving.id,
    spriteId: ball.id,
    definitionId: definition.id,
    parameters: { target: video.id, ownSpan: moving.id },
    enabled: false,
  };
  studio.behaviorInstances!.push(behavior);
  const selection = [media.id, later.id, moving.id];
  const target = { sceneId: scene.id, channelId: channels[0].id, frame: 50 };
  const saved = setBehaviorLibrary(graph, {
    ...library,
    definitions: [...library.definitions, definition],
  });
  validateStudioGraph(saved);
  return {
    graph: saved,
    ball,
    video,
    channels,
    selection,
    target,
    track,
    moving,
    propertyBinding,
    behavior,
    definition,
  };
}

it('rejects a paste when reordering would redirect its copied spans to different channels', () => {
  const { graph, selection, target, channels } = fixture();
  const clipboard = copyStudioScoreSprites(graph, selection);
  const review = reviewStudioScorePaste(graph, clipboard, target);
  const project = getStudioProject(graph)!;
  const moved = moveStudioChannel(
    graph,
    channels[2].id,
    project.channels.findIndex(({ id }) => id === channels[1].id),
  );
  const updatedReview = reviewStudioScorePaste(moved, clipboard, target);
  const anchor = clipboard.spans.findIndex(({ channelOffset }) => channelOffset === 0);
  expect(review.channelIds[anchor]).toBe(target.channelId);
  expect(updatedReview.channelIds[anchor]).toBe(target.channelId);
  expect(review.channelIds).not.toEqual(updatedReview.channelIds);
  expect(() => pasteStudioScoreSprites(moved, clipboard, review)).toThrow(
    'The destination Score channels changed',
  );

  const saved = getStudioProject(pasteStudioScoreSprites(moved, clipboard, updatedReview).graph)!;
  expect(saved.spans.slice(project.spans.length).map(({ channelId }) => channelId)).toEqual(
    updatedReview.channelIds,
  );
});

it('pastes the full group at its destination and preserves shared links and independent copied state', () => {
  const data = fixture();
  const { graph, selection, target } = data;
  const original = getStudioProject(graph)!;
  const clipboard = copyStudioScoreSprites(graph, selection);
  const copied = pasteStudioScoreSprites(graph, clipboard, target);
  const result = getStudioProject(copied.graph)!;
  const [motion, media, later] = result.spans.slice(original.spans.length);
  expect(copied.spanIds).toEqual([motion.id, media.id, later.id]);
  expect(copied.spanId).toBe(motion.id);
  expect(copied.spriteId).toBe(motion.spriteId);
  expect(copied.rewrittenBehaviorCount).toBe(0);
  expect(new Set(copied.spanIds).size).toBe(3);
  expect(copied.spanIds.every((spanId) => !selection.includes(spanId))).toBe(true);
  expect([motion, media, later]).toMatchObject([
    { channelId: data.channels[1].id, firstFrame: 50, endFrame: 55, moveable: true },
    { channelId: data.channels[2].id, firstFrame: 52, endFrame: 58, mediaVolume: 0.4 },
    { channelId: data.channels[0].id, firstFrame: 56, endFrame: 61, spriteId: motion.spriteId },
  ]);
  expect(motion.spriteId).not.toBe(data.ball.id);
  expect(later.moveable).toBeUndefined();
  expect(media.spriteId).not.toBe(data.video.id);
  expect(result.sprites.slice(original.sprites.length)).toEqual([
    { ...data.ball, id: motion.spriteId },
    { ...data.video, id: media.spriteId },
  ]);
  expect(result.cast).toEqual(original.cast);
  expect(result.bodies).toEqual(original.bodies);
  expect(result.mediaAssets).toEqual(original.mediaAssets);
  expect(getBehaviorLibrary(copied.graph)).toEqual(getBehaviorLibrary(graph));
  const copiedTrack = result.tracks![1];
  expect(copiedTrack.id).not.toBe(data.track.id);
  expect(copiedTrack.spanId).toBe(media.id);
  expect(copiedTrack.keyframes.map(({ id: _key, ...fields }) => fields)).toEqual(
    data.track.keyframes.map(({ id: _key, ...fields }) => fields),
  );
  expect(copiedTrack.keyframes.map(({ id }) => id)).not.toEqual(
    data.track.keyframes.map(({ id }) => id),
  );
  const [property] = result.propertyBindings!.slice(original.propertyBindings!.length);
  expect(property.id).not.toBe(data.propertyBinding.id);
  expect(property).toEqual({ ...data.propertyBinding, id: property.id, spriteId: media.spriteId });
  const bindings = result.behaviorInstances!.slice(original.behaviorInstances!.length);
  expect(bindings).toHaveLength(2);
  const behavior = bindings.find(({ definitionId }) => definitionId === data.definition.id)!;
  expect(behavior.id).not.toBe(data.behavior.id);
  expect(behavior).toMatchObject({
    spanId: motion.id,
    spriteId: motion.spriteId,
    parameters: { target: media.spriteId, ownSpan: motion.id },
    enabled: false,
  });
  expect(original.behaviorInstances).toContainEqual(data.behavior);
  Object.assign(copiedTrack.keyframes[0].value, { xPx: 999 });
  const repeated = pasteStudioScoreSprites(copied.graph, clipboard, { ...target, frame: 80 });
  expect(repeated.spriteId).not.toBe(copied.spriteId);
  expect(getStudioProject(repeated.graph)?.tracks?.at(-1)?.keyframes[0].value).toEqual({
    xPx: 30,
    yPx: 40,
  });
});

it.each([
  'set directToStage of sprite target to true',
  'local plane as boolean = spriteDirectToStage(target)',
])('keeps external and remaps copied vector sprite targets for %s', (action) => {
  const { graph, selection, target, moving, video: vector, definition } = fixture();
  const project = getStudioProject(graph)!;
  project.cast.find(({ id }) => id === vector.castId)!.content = {
    kind: 'vector',
    intrinsicSize: { widthPx: 60, heightPx: 30 },
    paths: [
      {
        closed: true,
        vertices: [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
          { x: 30, y: 30 },
        ],
      },
    ],
    fill: { kind: 'solid', color: '#006688' },
    stroke: '#ffcc22',
    strokeWidthPx: 2,
  };
  delete project.spans.find(({ spriteId }) => spriteId === vector.id)!.mediaVolume;
  const script = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definition.id)!;
  script.source = definition.source.replace('send "ready" to sprite target', action);
  validateStudioGraph(graph);
  expect(copyStudioScoreSprites(graph, [moving.id]).dependencies).toContainEqual({
    kind: 'referenced sprite',
    id: vector.id,
  });
  const copied = pasteStudioScoreSprites(graph, copyStudioScoreSprites(graph, selection), target);
  const result = getStudioProject(copied.graph)!;
  const clone = result.sprites.find(
    ({ castId, id }) => castId === vector.castId && id !== vector.id,
  )!;
  expect(result.behaviorInstances).toContainEqual(
    expect.objectContaining({
      spanId: copied.spanId,
      definitionId: definition.id,
      parameters: { target: clone.id, ownSpan: copied.spanId },
    }),
  );
});

it('rejects overlap, missing lanes, and incomplete ranges without changing the saved graph', () => {
  const { graph, selection, target, channels } = fixture();
  const clipboard = copyStudioScoreSprites(graph, selection);
  const original = structuredClone(graph);
  expect(() => pasteStudioScoreSprites(graph, clipboard, { ...target, frame: 7 })).toThrow(
    /overlaps/,
  );
  expect(() => pasteStudioScoreSprites(graph, clipboard, { ...target, frame: 116 })).toThrow(
    /do not fit/,
  );
  expect(() =>
    pasteStudioScoreSprites(graph, clipboard, { ...target, channelId: channels[1].id }),
  ).toThrow(/too few/);
  expect(graph).toEqual(original);
});

it('pastes the recorded shape with its current shared Cast content and rejects a changed Behavior source', () => {
  const { graph, ball, moving, selection, target, definition } = fixture();
  const clipboard = copyStudioScoreSprites(graph, selection);
  const updated = structuredClone(graph);
  const project = getStudioProject(updated)!;
  project.sprites.find(({ id }) => id === ball.id)!.transform.xPx = 999;
  project.spans.find(({ id }) => id === moving.id)!.firstFrame = 8;
  const cast = project.cast.find(({ id }) => id === ball.castId)!;
  cast.name = 'Renamed shared original';
  cast.content = { kind: 'shape', shape: 'ellipse', style: { fill: '#cb0d71' } };
  const copied = pasteStudioScoreSprites(updated, clipboard, target);
  const pasted = getStudioProject(copied.graph)!;
  expect(pasted.sprites.find(({ id }) => id === copied.spriteId)).toMatchObject({
    transform: ball.transform,
    castId: cast.id,
  });
  expect(pasted.cast.find(({ id }) => id === cast.id)).toEqual(cast);
  expect(pasted.spans.find(({ id }) => id === copied.spanId)).toMatchObject({
    firstFrame: target.frame,
    endFrame: target.frame + 5,
  });

  const library = getBehaviorLibrary(updated);
  const changed = setBehaviorLibrary(updated, {
    ...library,
    definitions: library.definitions.map((item) =>
      item.id === definition.id
        ? { ...item, source: item.source.replace('"ready"', '"revised"') }
        : item,
    ),
  });
  const original = structuredClone(changed);
  expect(() => pasteStudioScoreSprites(changed, clipboard, target)).toThrow(
    expect.objectContaining({ code: 'STUDIO_SCORE_COPY_DEPENDENCY_CHANGED', status: 409 }),
  );
  expect(changed).toEqual(original);
});

it('retargets copied constraints and retains external geometry references in the Score clipboard', () => {
  const { graph, selection, target, definition, behavior, video } = fixture();
  const project = getStudioProject(graph)!;
  const floor = project.sprites.find(({ name }) => name === 'Floor')!;
  const binding = project.behaviorInstances!.find(({ id }) => id === behavior.id)!;
  binding.parameters = { track: video.id, boundary: floor.id };
  const script = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definition.id)!;
  script.source = `parameter track as text
parameter boundary as text
on spriteActivated
  set constraint of sprite to track
  set x of sprite to spriteRight(boundary)
end`;
  const clipboard = copyStudioScoreSprites(graph, selection);
  expect(clipboard.dependencies.filter(({ kind }) => kind === 'referenced sprite')).toMatchObject([
    { id: floor.id },
  ]);
  const copy = getStudioProject(pasteStudioScoreSprites(graph, clipboard, target).graph)!;
  const [motion, media] = copy.spans.slice(project.spans.length);
  expect(copy.behaviorInstances!.find(({ spanId }) => spanId === motion.id)?.parameters).toEqual({
    track: media.spriteId,
    boundary: floor.id,
  });
});

it('remaps grouped recipients inside the Score selection and tracks external recipients', () => {
  const { graph, selection, target, definition, behavior, video, ball } = fixture();
  const project = getStudioProject(graph)!;
  const floor = project.sprites.find(({ name }) => name === 'Floor')!;
  const binding = project.behaviorInstances!.find(({ id }) => id === behavior.id)!;
  binding.parameters = { first: video.id, second: ball.id, last: floor.id };
  const script = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definition.id)!;
  script.source = `parameter first as text
parameter second as text
parameter last as text
on spriteActivated
  send "ready" to sprites [first, second, last] with 2
end`;
  const clipboard = copyStudioScoreSprites(graph, selection);
  const pasted = pasteStudioScoreSprites(graph, clipboard, target);
  const copy = getStudioProject(pasted.graph)!;
  const [motion, media] = copy.spans.slice(project.spans.length);
  expect(copy.behaviorInstances!.find(({ spanId }) => spanId === motion.id)?.parameters).toEqual({
    first: media.spriteId,
    second: motion.spriteId,
    last: floor.id,
  });
  const stale = structuredClone(graph);
  const current = getStudioProject(stale)!;
  current.behaviorInstances = current.behaviorInstances!.filter(({ id }) => id !== binding.id);
  current.spans = current.spans.filter(({ spriteId }) => spriteId !== floor.id);
  current.sprites = current.sprites.filter(({ id }) => id !== floor.id);
  validateStudioGraph(stale);
  expect(() => pasteStudioScoreSprites(stale, clipboard, target)).toThrow(
    expect.objectContaining({ code: 'STUDIO_SCORE_COPY_DEPENDENCY_CHANGED', status: 409 }),
  );
});

it('copies a broadcast without pinning recipients and blocks span IDs in later arguments', () => {
  const { graph, selection, target, definition, behavior } = fixture();
  const studio = getStudioProject(graph)!;
  studio.behaviorInstances!.find(({ id }) => id === behavior.id)!.parameters = {};
  const sender = getBehaviorLibrary(graph).definitions.find(({ id }) => id === definition.id)!;
  sender.source = 'on spriteActivated\n  send "ready" to all sprites with 2, "step"\nend';
  const clipboard = copyStudioScoreSprites(graph, selection);
  expect(clipboard.dependencies.some(({ kind }) => kind === 'referenced sprite')).toBe(false);
  expect(pasteStudioScoreSprites(graph, clipboard, target).rewrittenBehaviorCount).toBe(0);
  sender.source = sender.source.replace('"step"', 'event.spanId');
  const ambiguous = copyStudioScoreSprites(graph, selection);
  expect(() => pasteStudioScoreSprites(graph, ambiguous, target)).toThrow(/computed ID/);
});

it('retains shared scripts and rejects stale nested imports, ancestors and drafts on paste', () => {
  const { graph, selection, target, definition, moving } = fixture();
  const library = getBehaviorLibrary(graph);
  const helper = {
    id: 'inner',
    name: 'Inner',
    version: 4,
    source: 'module\nfunction title() as text\n  return "ready"\nend function',
  };
  const outer = {
    id: 'outer',
    name: 'Outer',
    version: 4,
    source:
      'module\nuse "inner" as Inner\nfunction title() as text\n  return Inner.title()\nend function',
  };
  const editing = { ...helper, id: 'draft', name: 'Draft' };
  const ancestor = {
    id: 'ancestor',
    name: 'Base',
    version: 4,
    source: 'parent\nfunction title() as text\n  return "ready"\nend function',
  };
  const child = {
    id: 'child',
    name: 'Child',
    version: 4,
    source:
      'parent extends "ancestor"\nfunction label() as text\n  return ancestor.title()\nend function',
  };
  const script = {
    ...definition,
    source: `use "outer" as Labels
instance speaker = new "child"
parameter target as text
parameter ownSpan as text
on spriteActivated
  if event.spanId == "${moving.id}" then
    send "ready" to sprite target
    signal score Labels.title()
    signal score speaker.label()
  end if
end`,
    draftSource: 'use "draft" as NewTitle\non spriteActivated',
  };
  const saved = setBehaviorLibrary(graph, {
    ...library,
    definitions: [
      ...library.definitions.map((item) => (item.id === definition.id ? script : item)),
      outer,
      helper,
      editing,
      child,
      ancestor,
    ],
  });
  const clipboard = copyStudioScoreSprites(saved, selection);
  const pasted = pasteStudioScoreSprites(saved, clipboard, target);
  const copy = getBehaviorLibrary(pasted.graph).definitions.at(-1)!;
  expect(copy.source).toBe(script.source.replace(moving.id, pasted.spanId));
  expect(copy.draftSource).toBe(script.draftSource);
  for (const id of [helper.id, editing.id, ancestor.id]) {
    const changed = structuredClone(saved);
    getBehaviorLibrary(changed).definitions.find((item) => item.id === id)!.source += '\n';
    expect(() => pasteStudioScoreSprites(changed, clipboard, target)).toThrow(
      expect.objectContaining({ code: 'STUDIO_SCORE_COPY_DEPENDENCY_CHANGED', status: 409 }),
    );
  }
});

it.each(['event identity', 'global event identity', 'physics command target'] as const)(
  'rejects paste after a separately referenced %s has been removed',
  (kind) => {
    const { graph, selection, target, definition, behavior } = fixture();
    const project = getStudioProject(graph)!;
    const floor = project.sprites.find(({ name }) => name === 'Floor')!;
    const extra = {
      ...definition,
      source: {
        'physics command target': `on spriteActivated
  remove body "${floor.bodyId}"
end`,
        'global event identity': `global lastSprite as text = ""
on spriteActivated
  set lastSprite to event.spriteId
end`,
        'event identity': `on spriteActivated
  if event.spriteId != "${floor.id}" then
    signal score "ready"
  end if
end`,
      }[kind],
    };
    project.behaviorInstances!.find(({ id }) => id === behavior.id)!.parameters = {};
    const library = getBehaviorLibrary(graph);
    const withComparison = setBehaviorLibrary(graph, {
      ...library,
      definitions: library.definitions.map((item) => (item.id === extra.id ? extra : item)),
    });
    const clipboard = copyStudioScoreSprites(withComparison, selection);
    const after = structuredClone(withComparison);
    const patched = getStudioProject(after)!;
    if (kind === 'physics command target') {
      patched.bodies = patched.bodies!.filter(({ id }) => id !== floor.bodyId);
      delete patched.sprites.find(({ id }) => id === floor.id)!.bodyId;
    } else {
      patched.spans = patched.spans.filter(({ spriteId }) => spriteId !== floor.id);
      patched.sprites = patched.sprites.filter(({ id }) => id !== floor.id);
    }
    validateStudioGraph(after);
    const original = structuredClone(after);
    expect(() => pasteStudioScoreSprites(after, clipboard, target)).toThrow(
      expect.objectContaining({ code: 'STUDIO_SCORE_COPY_DEPENDENCY_CHANGED', status: 409 }),
    );
    expect(after).toEqual(original);
  },
);

it('keeps the original source active and gives a pasted literal reference its own disabled source', () => {
  const { graph, selection, target, definition, moving } = fixture();
  const library = getBehaviorLibrary(graph);
  const changed = {
    ...definition,
    source: `on spriteActivated
  if event.spanId == "${moving.id}" then
    signal score "ready"
  end if
end`,
  };
  const project = getStudioProject(graph)!;
  const originalBinding = project.behaviorInstances!.find(
    ({ definitionId }) => definitionId === changed.id,
  )!;
  originalBinding.parameters = {};
  originalBinding.enabled = true;
  const withComparison = setBehaviorLibrary(graph, {
    ...library,
    definitions: library.definitions.map((item) => (item.id === changed.id ? changed : item)),
  });
  const original = structuredClone(withComparison);
  const pasted = pasteStudioScoreSprites(
    withComparison,
    copyStudioScoreSprites(withComparison, selection),
    target,
  );
  const saved = getStudioProject(pasted.graph)!;
  const copied = saved.behaviorInstances!.find(({ spanId }) => spanId === pasted.spanId)!;
  expect(copied.definitionId).not.toBe(definition.id);
  expect(copied.enabled).toBe(false);
  expect(pasted.rewrittenBehaviorCount).toBe(1);
  const definitions = getBehaviorLibrary(pasted.graph).definitions;
  expect(definitions.find(({ id }) => id === copied.definitionId)).toMatchObject({
    name: `${changed.name} (copy)`,
    source: changed.source.replace(moving.id, pasted.spanId),
  });
  expect(definitions.find(({ id }) => id === definition.id)).toEqual(changed);
  expect(saved.behaviorInstances!.find(({ id }) => id === originalBinding.id)).toEqual(
    originalBinding,
  );
  expect(withComparison).toEqual(original);
});

it('rejects shared references that would also change ordinary text', () => {
  const { graph, selection, target, definition, moving, behavior } = fixture();
  const library = getBehaviorLibrary(graph);
  const changed = {
    ...definition,
    source: `parameter ownSpan as text
on spriteActivated
  if event.spanId == ownSpan then
    signal score ownSpan
  end if
end`,
  };
  getStudioProject(graph)!.behaviorInstances!.find(({ id }) => id === behavior.id)!.parameters = {
    ownSpan: moving.id,
  };
  const withComparison = setBehaviorLibrary(graph, {
    ...library,
    definitions: library.definitions.map((item) => (item.id === changed.id ? changed : item)),
  });
  const original = structuredClone(withComparison);
  expect(() =>
    pasteStudioScoreSprites(
      withComparison,
      copyStudioScoreSprites(withComparison, selection),
      target,
    ),
  ).toThrow(
    expect.objectContaining({
      code: 'STUDIO_BEHAVIOR_REFERENCE_AMBIGUOUS',
      status: 409,
      message: expect.stringContaining('ordinary text'),
    }),
  );
  expect(withComparison).toEqual(original);
});
