import { expect, it } from 'vitest';
import { compileStudioBehavior } from '../src/behaviors/language';
import { createStudioPhysicsExample } from '../src/studio/physics-examples';
import { blankGraph } from '../src/model/types';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { withStudioProject } from '../src/studio/authoring';
import { emptyStudioProject, getStudioProject, validateStudioGraph } from '../src/studio/document';
import {
  copyStudioFrames,
  editStudioFrames,
  type StudioFrameSelection,
} from '../src/studio/score-frames';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { applyStudioBridgeCommands } from '../src/studio/bridge-commands';

const id = () => crypto.randomUUID();

function movie() {
  const initial = blankGraph('Cue sheet');
  const sceneId = id(),
    other = id(),
    markerId = id();
  const project = emptyStudioProject();
  project.scenes = [
    { id: sceneId, name: 'Opening', frameCount: 24 },
    { id: other, name: 'End', frameCount: 6 },
  ];
  project.channels = ['Moon', 'Beam', 'Empty'].map((name) => ({ id: id(), sceneId, name }));
  const [moon, beam] = project.channels;
  project.cast = ['Moon', 'Beam', 'Star'].map((name) => ({
    id: id(),
    name,
    content: { kind: 'shape', shape: 'ellipse' },
  }));
  project.sprites = project.cast.slice(0, 2).map((member) => ({
    id: id(),
    name: member.name,
    castId: member.id,
    opacity: 1,
    transform: { xPx: 12, yPx: 10, widthPx: 20, heightPx: 10, rotationRad: 0 },
  }));
  const [first, second] = project.sprites;
  project.spans = [
    {
      id: id(),
      spriteId: first.id,
      channelId: moon.id,
      firstFrame: 0,
      endFrame: 18,
      castFrames: [{ frame: 5, castId: project.cast[2].id }],
    },
    { id: id(), spriteId: second.id, channelId: beam.id, firstFrame: 7, endFrame: 11 },
  ];
  project.tracks = [
    {
      id: id(),
      spanId: project.spans[0].id,
      property: 'opacity',
      keyframes: [
        { id: id(), frame: 0, value: 0 },
        { id: id(), frame: 16, value: 1 },
      ],
    },
  ];
  project.markers = [
    { id: markerId, name: 'Cue', sceneId, frame: 7 },
    { id: id(), name: 'End', sceneId, frame: 20 },
  ];
  project.cues = [{ id: id(), sceneId, frame: 9, action: { kind: 'goto', markerId } }];
  project.tempoPoints = [{ id: id(), sceneId, frame: 8, rate: 2 }];
  project.transitionPoints = [{ id: id(), sceneId, frame: 7, kind: 'fadeIn', durationFrames: 3 }];
  const click = {
    id: id(),
    name: 'Tap',
    version: 4,
    source:
      'parameter dest as text\nparameter peer as text\non spriteActivated\n  send "hello" to sprite peer\n  go to marker dest\nend',
  };
  const frame = {
    id: id(),
    name: 'Frame',
    version: 4,
    source: 'parameter peer as text\non frameEntered\n  send "intro" to sprite peer\nend',
  };
  project.behaviorInstances = [
    {
      id: id(),
      definitionId: click.id,
      spriteId: second.id,
      spanId: project.spans[1].id,
      parameters: { dest: markerId, peer: first.id },
      enabled: true,
    },
  ];
  project.frameBehaviors = [
    {
      id: id(),
      sceneId,
      frame: 8,
      definitionId: frame.id,
      parameters: { peer: first.id },
      enabled: true,
    },
  ];
  for (const def of [frame, click]) {
    const compiled = compileStudioBehavior(def.source, 4);
    if (!compiled.ok) throw Error(compiled.error.message);
  }
  const graph = withStudioProject(
    setBehaviorLibrary(initial, { ...getBehaviorLibrary(initial), definitions: [click, frame] }),
    project,
  );
  return {
    graph,
    project,
    sceneId,
    other,
    selection: { sceneId, firstFrame: 6, endFrame: 12 },
    moon,
    beam,
  };
}

it('inserts after the chosen frame and deletes the whole range in sync without changing earlier references', () => {
  const { graph, project, selection, sceneId } = movie();
  const before = structuredClone(graph);
  const expanded = editStudioFrames(graph, { kind: 'insert', selection, count: 4 }).graph;
  expect(graph).toEqual(before);
  const p = getStudioProject(expanded)!;
  expect(p.scenes.map((s) => s.frameCount)).toEqual([28, 6]);
  expect(p.spans[0]).toEqual({ ...project.spans[0], endFrame: 22 });
  expect(p.spans[1]).toEqual({ ...project.spans[1], firstFrame: 11, endFrame: 15 });
  expect(p.tracks![0].keyframes[1].frame).toBe(20);
  expect(p.markers!.map((m) => m.frame)).toEqual([11, 24]);
  expect(p.cues![0]).toEqual({ ...project.cues![0], frame: 13 });
  expect(p.frameBehaviors![0]).toEqual({ ...project.frameBehaviors![0], frame: 12 });
  expect(p.tempoPoints![0].frame).toBe(12);
  expect(p.transitionPoints![0].frame).toBe(11);
  const deleted = getStudioProject(
    editStudioFrames(graph, { kind: 'delete', selection, shift: true }).graph,
  )!;
  expect(deleted.scenes[0].frameCount).toBe(18);
  expect(deleted.spans).toHaveLength(1);
  expect(deleted.sprites).toEqual([project.sprites[0]]);
  expect(deleted.cast).toEqual(project.cast);
  expect(deleted.markers).toEqual([{ ...project.markers![1], frame: 14 }]);
  for (const rows of [
    deleted.cues,
    deleted.tempoPoints,
    deleted.frameBehaviors,
    deleted.behaviorInstances,
    deleted.transitionPoints,
  ])
    expect(rows).toEqual([]);
  for (let i = 0; i < 12; i++) {
    const pose = (source: typeof project, frame: number) =>
      projectStudioKeyframes(source, { sceneId, frame }).get(project.sprites[0].id);
    expect(pose(deleted, i)).toEqual(pose(project, i >= 6 ? i + 6 : i));
  }
});

it('keeps the end of a stretched transition and refuses to drop one when pasting at the scene boundary', () => {
  const { graph, sceneId } = movie();
  const range: StudioFrameSelection = {
    sceneId,
    firstFrame: 7,
    endFrame: 8,
    effects: ['transition'],
  };
  const edited = getStudioProject(
    editStudioFrames(graph, {
      kind: 'insert',
      selection: range,
      count: 18,
    }).graph,
  )!;
  expect(edited.scenes[0].frameCount).toBe(29);
  expect(edited.transitionPoints).toMatchObject([{ frame: 7, durationFrames: 21 }]);
  const clip = copyStudioFrames(graph, range);
  const paste = (frame: number, shift: boolean) =>
    editStudioFrames(graph, { kind: 'paste', sceneId, frame, shift }, clip);
  expect(() => paste(23, false)).toThrow(/transition needs a frame/);
  expect(() => paste(24, true)).toThrow(/transition needs a frame/);
  expect(getStudioProject(paste(22, false).graph)!.transitionPoints![1]).toMatchObject({
    frame: 22,
    durationFrames: 1,
  });
});

it('copies a time slice including its leading blank cells, relinks both script scopes, and preserves the clipboard across two pastes', () => {
  const { graph, project, selection, other, sceneId } = movie();
  const clipboard = copyStudioFrames(graph, selection);
  const original = structuredClone(clipboard);
  const saved = editStudioFrames(
    graph,
    { kind: 'paste', sceneId, frame: 24, shift: true },
    clipboard,
  ).graph;
  const p = getStudioProject(saved)!;
  expect(p.scenes[0].frameCount).toBe(30);
  expect(p.spans.slice(2).map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [24, 30],
    [25, 29],
  ]);
  const marker = p.markers!.at(-1)!;
  expect(marker).toMatchObject({ name: 'Cue (2)', sceneId, frame: 25 });
  expect(marker.id).not.toBe(project.markers![0].id);
  expect(p.cues!.at(-1)).toMatchObject({
    frame: 27,
    action: { kind: 'goto', markerId: marker.id },
  });
  expect(p.frameBehaviors!.at(-1)).toMatchObject({
    frame: 26,
    parameters: { peer: p.sprites[2].id },
  });
  expect(p.behaviorInstances!.at(-1)).toMatchObject({
    spriteId: p.sprites[3].id,
    spanId: p.spans[3].id,
    parameters: { dest: marker.id, peer: p.sprites[2].id },
  });
  expect(p.spans[2].castFrames).toEqual([{ frame: 0, castId: p.cast[2].id }]);
  const next = editStudioFrames(
    saved,
    { kind: 'paste', sceneId: other, frame: 0, shift: false },
    clipboard,
  ).graph;
  const q = getStudioProject(next)!;
  expect(q.scenes[1].frameCount).toBe(6);
  expect(q.channels.filter((c) => c.sceneId === other)).toHaveLength(3);
  expect(q.frameBehaviors!.at(-1)).toMatchObject({
    sceneId: other,
    frame: 2,
    parameters: { peer: q.sprites[4].id },
  });
  expect(q.spans[4].id).not.toBe(p.spans[2].id);
  expect(clipboard).toEqual(original);
});

it('cuts only the selected cells, duplicates span-scoped attachments when splitting and overwrites at a new row', () => {
  const { graph, project, selection, sceneId, beam } = movie();
  const cut = editStudioFrames(graph, {
    kind: 'cut',
    selection: { ...selection, channelIds: [beam.id], firstFrame: 8, endFrame: 10 },
    shift: false,
  });
  const p = getStudioProject(cut.graph)!;
  expect(p.spans.slice(1).map((s) => [s.firstFrame, s.endFrame])).toEqual([
    [7, 8],
    [10, 11],
  ]);
  expect(p.sprites).toEqual(project.sprites);
  expect(p.behaviorInstances).toHaveLength(2);
  expect(p.behaviorInstances![1].spanId).toBe(p.spans[2].id);
  expect(p.frameBehaviors).toEqual(project.frameBehaviors);
  const after = editStudioFrames(
    cut.graph,
    { kind: 'paste', sceneId, channelId: p.channels[2].id, frame: 5, shift: false },
    cut.copied,
  );
  const pasted = getStudioProject(after.graph)!;
  expect(pasted.spans[3]).toMatchObject({
    channelId: p.channels[2].id,
    firstFrame: 5,
    endFrame: 7,
  });
  expect(pasted.behaviorInstances![2]).toMatchObject({
    spanId: pasted.spans[3].id,
    spriteId: pasted.sprites[2].id,
    parameters: project.behaviorInstances![0].parameters,
  });
  expect(pasted.scenes).toEqual(project.scenes);
});

it('guards surviving references and ambiguous selections without mutating the graph', () => {
  const { graph, selection, beam, moon, sceneId } = movie();
  const source = structuredClone(graph);
  expect(() =>
    editStudioFrames(graph, {
      kind: 'delete',
      selection: { ...selection, effects: ['markers'] },
      shift: true,
    }),
  ).toThrow(/marker/i);
  expect(() => copyStudioFrames(graph, { ...selection, channelIds: [beam.id, moon.id] })).toThrow(
    /consecutive/,
  );
  expect(() => copyStudioFrames(graph, { ...selection, channelIds: [] })).toThrow();
  expect(() => copyStudioFrames(graph, { ...selection, effects: ['tempo', 'tempo'] })).toThrow();
  const clip = copyStudioFrames(graph, selection);
  expect(() =>
    editStudioFrames(graph, { kind: 'paste', sceneId, frame: 20, shift: false }, clip),
  ).toThrow();
  expect(() =>
    editStudioFrames(
      graph,
      { kind: 'paste', sceneId, frame: 2, channelId: beam.id, shift: true },
      clip,
    ),
  ).toThrow();
  const changed = structuredClone(graph);
  getBehaviorLibrary(changed).definitions[0].source += '\n';
  expect(() =>
    editStudioFrames(changed, { kind: 'paste', sceneId, frame: 24, shift: true }, clip),
  ).toThrow(/changed/);
  expect(graph).toEqual(source);
});

it('leaves a valid empty frame after deleting a whole scene and can paste the cut art back', () => {
  const { graph, sceneId, selection } = movie();
  const cut = editStudioFrames(graph, {
    kind: 'cut',
    selection: { ...selection, firstFrame: 0, endFrame: 24 },
    shift: true,
  });
  const p = getStudioProject(cut.graph)!;
  expect(p.scenes[0].frameCount).toBe(1);
  expect(p.sprites).toHaveLength(0);
  expect(p.spans).toHaveLength(0);
  const restored = editStudioFrames(
    cut.graph,
    { kind: 'paste', sceneId, frame: 0, shift: true },
    cut.copied,
  );
  validateStudioGraph(restored.graph);
  expect(getStudioProject(restored.graph)!.spans).toHaveLength(2);
});

it('copies body bindings while sharing the physics world and keeping the source placement independent', () => {
  const graph = createStudioPhysicsExample('bounce');
  const p = getStudioProject(graph)!;
  const ball = p.sprites.find((s) => s.name === 'Ball')!;
  const span = p.spans.find((s) => s.spriteId === ball.id)!;
  const sceneId = p.scenes[0].id;
  p.propertyBindings = [
    {
      id: id(),
      spriteId: ball.id,
      source: { kind: 'body', bodyId: ball.bodyId!, metric: 'speedMps' },
      min: 0,
      max: 10,
      target: { kind: 'opacity', from: 0.25, to: 1 },
    },
  ];
  validateStudioGraph(graph);
  const clip = copyStudioFrames(graph, {
    sceneId,
    firstFrame: 10,
    endFrame: 12,
    channelIds: [span.channelId],
  });
  const result = getStudioProject(
    editStudioFrames(graph, { kind: 'paste', sceneId, frame: 35, shift: true }, clip).graph,
  )!;
  expect(result.sprites.at(-1)).toMatchObject({ castId: ball.castId, bodyId: ball.bodyId });
  expect(result.sprites.at(-1)!.id).not.toBe(ball.id);
  expect(result.propertyBindings).toHaveLength(2);
  expect(result.propertyBindings![1]).toEqual({
    ...p.propertyBindings[0],
    id: expect.any(String),
    spriteId: result.sprites.at(-1)!.id,
  });
  expect(result.propertyBindings![1].id).not.toBe(p.propertyBindings[0].id);
  expect(result.bodies).toEqual(p.bodies);
});

it('refuses to paste frame code after an external recipient has disappeared', () => {
  const { graph, selection, sceneId } = movie();
  const clip = copyStudioFrames(graph, { ...selection, effects: ['frameCode'] });
  const without = editStudioFrames(graph, {
    kind: 'delete',
    selection: { sceneId, firstFrame: 0, endFrame: 20 },
    shift: true,
  }).graph;
  expect(() =>
    editStudioFrames(without, { kind: 'paste', sceneId, frame: 0, shift: true }, clip),
  ).toThrow(/referenced sprite/);
});

it('accepts a mixed rows rectangle through the bridge while rejecting extra keys, invalid channels and invalid offsets atomically', () => {
  const { graph, selection, project, moon } = movie();
  const call = (...actions: unknown[]) =>
    applyStudioBridgeCommands(graph, { baseVersion: graph.diagram.version, actions });
  const request = {
    type: 'frames.delete',
    ...selection,
    shift: false,
    channelIds: [moon.id],
    effects: ['tempo'],
  };
  const changed = getStudioProject(call(request).graph)!;
  expect(changed.tempoPoints).toEqual([]);
  expect(changed.markers).toEqual(project.markers);
  expect(changed.cues).toEqual(project.cues);
  expect(changed.frameBehaviors).toEqual(project.frameBehaviors);
  expect(changed.spans).toHaveLength(3);
  expect(changed.scenes).toEqual(project.scenes);
  for (const invalid of [
    { extra: 1 },
    { channelIds: [moon.id, moon.id] },
    { effects: ['bad'] },
    { effects: [] },
    { shift: 0 },
    { endFrame: 25 },
  ])
    expect(() => call(request, { ...request, ...invalid })).toThrow();
  expect(() =>
    call({ type: 'span.upsert', span: { ...project.spans[0], sourceOffsetFrames: 1 } }),
  ).toThrow(/Film Loop/);
  expect(getStudioProject(graph)).toEqual(project);
});

it('fits a transition including its finishing frame and leaves the next transition untouched', () => {
  const { graph, sceneId, other } = movie();
  const clip = copyStudioFrames(graph, {
    sceneId,
    firstFrame: 7,
    endFrame: 12,
    effects: ['transition'],
  });
  const paste = (target: string, frame: number) =>
    editStudioFrames(
      graph,
      { kind: 'paste', sceneId: target, frame, truncate: true, shift: false },
      clip,
    );
  expect(paste(sceneId, 4).pastedFrames).toBe(3);
  const fitted = getStudioProject(paste(sceneId, 4).graph)!;
  expect(fitted.transitionPoints).toMatchObject([
    { frame: 7, durationFrames: 3 },
    { frame: 4, durationFrames: 2 },
  ]);
  expect(() => paste(sceneId, 6)).toThrow(/empty frame to finish/);
  expect(() => paste(sceneId, 10)).toThrow(/empty start frame/);
  expect(getStudioProject(paste(other, 2).graph)!.transitionPoints!.at(-1)).toMatchObject({
    frame: 2,
    durationFrames: 3,
  });
  expect(clip.transitionPoints[0].durationFrames).toBe(3);
});

it('refuses to turn a truncated internal marker target into a jump back to the original', () => {
  const { graph, project, selection, other, beam } = movie();
  const shifted = withStudioProject(graph, {
    ...project,
    markers: [{ ...project.markers![0], frame: 10 }, project.markers![1]],
  });
  const target = { kind: 'paste', sceneId: other, frame: 2, truncate: true, shift: false } as const;
  const cue = copyStudioFrames(shifted, { ...selection, effects: ['cue', 'markers'] });
  expect(() => editStudioFrames(shifted, target, cue)).toThrow(/target would fall outside/);
  const graphWithChannel = withStudioProject(shifted, {
    ...getStudioProject(shifted)!,
    channels: [...project.channels, { id: id(), name: 'Empty', sceneId: other }],
  });
  const click = copyStudioFrames(graphWithChannel, {
    ...selection,
    effects: ['markers'],
    channelIds: [beam.id],
  });
  expect(() =>
    editStudioFrames(
      graphWithChannel,
      { ...target, channelId: getStudioProject(graphWithChannel)!.channels.at(-1)!.id },
      click,
    ),
  ).toThrow(/target would fall outside/);
  const pasted = getStudioProject(editStudioFrames(shifted, { ...target, frame: 0 }, cue).graph)!;
  expect(pasted.cues!.at(-1)!.action.markerId).toBe(pasted.markers!.at(-1)!.id);
});

it('accepts a truncate-only bridge request and rejects contradictory or malformed frame options', () => {
  const { graph, selection, sceneId, other } = movie();
  const copy = {
    type: 'frames.copy',
    ...selection,
    targetSceneId: other,
    targetFrame: 3,
    truncate: true,
  };
  const send = (change: object) =>
    applyStudioBridgeCommands(graph, {
      baseVersion: graph.diagram.version,
      actions: [{ ...copy, ...change }],
    });
  for (const opts of [{}, { shift: false }]) {
    const saved = getStudioProject(send(opts).graph)!;
    expect(saved.scenes[1].frameCount).toBe(6);
    expect(saved.spans.slice(-2).map((s) => [s.firstFrame, s.endFrame])).toEqual([
      [3, 6],
      [4, 6],
    ]);
    expect(saved.markers?.at(-1)).toMatchObject({ frame: 4, sceneId: other });
  }
  for (const opts of [
    { shift: true },
    { truncate: 1 },
    { truncate: null },
    { targetFrame: 6 },
    { targetSceneId: sceneId, targetFrame: 2 },
    { type: 'frames.delete' },
  ])
    expect(() => send(opts)).toThrow();
});
