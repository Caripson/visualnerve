import { expect, it } from 'vitest';
import { getBehaviorLibrary, setBehaviorLibrary } from '../src/behaviors/document';
import { blankGraph, newNode } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import {
  removeStudioSprite,
  scaleStudioSpanRanges,
  updateStudioSpan,
  updateStudioSpanRanges,
  withStudioProject,
} from '../src/studio/authoring';
import { removeStudioChartBinding, setStudioChartBinding } from '../src/studio/chart-authoring';
import {
  emptyStudioProject,
  getStudioProject,
  type StudioScoreCue,
  type StudioTrack,
} from '../src/studio/document';
import {
  applyStudioScoreChannelEdit,
  applyStudioScoreEntryEdit,
  applyStudioScoreSceneEdit,
  applyStudioScoreSpanEdit,
  moveStudioChannel,
  moveStudioScene,
  removeStudioChannel,
  removeStudioCue,
  removeStudioMarker,
  removeStudioScene,
  removeStudioSpan,
  upsertStudioCue,
  upsertStudioMarker,
  upsertStudioScene,
} from '../src/studio/score-authoring';
import { StudioScoreRuntime } from '../src/studio/score-runtime';

const id = () => crypto.randomUUID();

it('reuses the requested channel ID and prevents default-name collisions after removal', () => {
  const graph = blankGraph('Storyboard');
  const sceneId = id();
  const saved = withStudioProject(graph, {
    ...emptyStudioProject(),
    scenes: [{ id: sceneId, name: 'Opening', frameCount: 30 }],
    channels: [{ id: id(), sceneId, name: 'Channel 2' }],
  });
  const change = { kind: 'add', id: id(), sceneId } as const;
  const added = applyStudioScoreChannelEdit(saved, change);
  expect(getStudioProject(added)?.channels[1]).toEqual({
    id: change.id,
    sceneId,
    name: 'Channel 3',
  });
  expect(applyStudioScoreChannelEdit(added, change)).toBe(added);
});

it('retries a scene move only while its reviewed neighbor is still adjacent', () => {
  const graph = blankGraph('Storyboard');
  const scenes = ['Intro', 'Middle', 'Credits'].map((name) => ({ id: id(), name, frameCount: 30 }));
  const [intro, middle, credits] = scenes;
  const project = withStudioProject(graph, { ...emptyStudioProject(), scenes });
  const move = { kind: 'move', id: middle.id, neighborId: credits.id, direction: 1 } as const;
  const edited = applyStudioScoreSceneEdit(project, move);
  expect(getStudioProject(edited)?.scenes).toEqual([intro, credits, middle]);

  const reordered = moveStudioScene(project, intro.id, 1);
  expect(getStudioProject(reordered)?.scenes).toEqual([middle, intro, credits]);
  expect(() => applyStudioScoreSceneEdit(reordered, move)).toThrow('The scene order changed');
});

function fixture() {
  const graph = blankGraph('Signing');
  const node = newNode(graph.diagram.id, { title: 'Send for signature' });
  graph.nodes.push(node);
  const scene = { id: id(), name: 'Signing', frameCount: 60 };
  const marker = { id: id(), sceneId: scene.id, name: 'Signed', frame: 18 };
  const second = { id: id(), sceneId: scene.id, name: 'Delivered', frame: 40 };
  const cue: StudioScoreCue = {
    id: id(),
    sceneId: scene.id,
    frame: 9,
    action: { kind: 'wait', signal: 'confirmed', markerId: marker.id },
  };
  const project = {
    ...emptyStudioProject(),
    scenes: [scene],
    markers: [marker, second],
    cues: [cue],
  };
  return {
    graph: setStudioChartBinding(withStudioProject(graph, project), node.id, marker.id),
    node,
    marker,
    second,
    cue,
  };
}

it('changes Score playback without removing authored entries or their references', () => {
  const { graph, marker, cue } = fixture();
  const saved = getStudioProject(graph)!;
  const muted = applyStudioScoreEntryEdit(graph, {
    kind: 'effects',
    expected: [],
    disabled: ['audio', 'cues', 'frameCode'],
  });
  const expected = ['cues', 'frameCode', 'audio'] as const;
  expect(getStudioProject(muted)).toEqual({ ...saved, disabledScoreEffects: expected });
  expect(getStudioProject(graph)).not.toHaveProperty('disabledScoreEffects');
  expect(() => removeStudioMarker(muted, marker.id)).toThrow(/cue/i);
  expect(
    applyStudioScoreEntryEdit(muted, {
      kind: 'effects',
      expected: [...expected],
      disabled: ['frameCode', 'audio', 'cues'],
    }),
  ).toBe(muted);
  expect(() =>
    applyStudioScoreEntryEdit(muted, {
      kind: 'effects',
      expected: ['audio'],
      disabled: [],
    }),
  ).toThrow(expect.objectContaining({ status: 409 }));
  const moved = upsertStudioCue(muted, { ...cue, frame: 11 });
  const restored = applyStudioScoreEntryEdit(moved, {
    kind: 'effects',
    expected: ['audio', 'cues', 'frameCode'],
    disabled: [],
  });
  expect(getStudioProject(restored)).toEqual({ ...saved, cues: [{ ...cue, frame: 11 }] });
});

it('accepts unordered Score effects from a file and rejects invalid or empty saved lists', () => {
  const { graph } = fixture();
  const saved = getStudioProject(graph)!;
  const imported = withStudioProject(graph, { ...saved, disabledScoreEffects: ['audio', 'tempo'] });
  const normalized = applyStudioScoreEntryEdit(imported, {
    kind: 'effects',
    expected: ['tempo', 'audio'],
    disabled: ['audio', 'tempo'],
  });
  expect(getStudioProject(normalized)?.disabledScoreEffects).toEqual(['tempo', 'audio']);
  for (const disabledScoreEffects of [[], ['cues', 'cues'], ['other'], [null], null, {}, 'audio']) {
    expect(() =>
      withStudioProject(graph, {
        ...saved,
        disabledScoreEffects: disabledScoreEffects as typeof saved.disabledScoreEffects,
      }),
    ).toThrow(
      expect.objectContaining({
        issues: [expect.objectContaining({ path: 'diagram.settings.studio.disabledScoreEffects' })],
      }),
    );
  }
});

function animationFixture(ranges: readonly (readonly [number, number])[], frameCount = 60) {
  const { graph } = fixture();
  const project = getStudioProject(graph)!;
  const scene = { ...project.scenes[0], frameCount };
  const channel = { id: id(), sceneId: scene.id, name: 'Animation' };
  const member = {
    id: id(),
    name: 'Tile',
    content: { kind: 'shape', shape: 'rectangle' } as const,
  };
  const sprites = ranges.map((_, index) => ({
    id: id(),
    castId: member.id,
    name: `Tile ${index + 1}`,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 32, heightPx: 32, rotationRad: 0 },
  }));
  const spans = ranges.map(([firstFrame, endFrame], index) => ({
    id: id(),
    spriteId: sprites[index].id,
    channelId: channel.id,
    firstFrame,
    endFrame,
  }));
  return {
    graph,
    sceneId: scene.id,
    channelId: channel.id,
    project: { ...project, scenes: [scene], channels: [channel], cast: [member], sprites, spans },
  };
}

it('keeps Moveable on its own span through retiming and rejects stale or invalid changes', () => {
  const { graph, project, sceneId, channelId } = animationFixture([
    [0, 5],
    [12, 18],
  ]);
  const [first, second] = project.spans;
  second.spriteId = first.spriteId;
  const before = withStudioProject(graph, project);
  const edit = { spanId: first.id, channelId, firstFrame: 0, endFrame: 5 };
  const change = {
    kind: 'range' as const,
    sceneId,
    originals: [first],
    edits: [{ ...edit, moveable: true }],
  };
  const enabled = applyStudioScoreSpanEdit(before, change);
  const moved = updateStudioSpanRanges(enabled, sceneId, [{ ...edit, firstFrame: 1 }]);
  const scaled = scaleStudioSpanRanges(moved, sceneId, [{ ...edit, endFrame: 10 }]);
  expect(getStudioProject(scaled)?.spans).toEqual([
    { ...first, moveable: true, endFrame: 10 },
    second,
  ]);
  expect(getStudioProject(before)?.spans).toEqual([first, second]);
  expect(() => applyStudioScoreSpanEdit(enabled, change)).toThrow('A selected Score span changed');
  for (const invalid of [null, 1, 'true', {}]) {
    expect(() =>
      withStudioProject(graph, {
        ...project,
        spans: [{ ...first, moveable: invalid as boolean }, second],
      }),
    ).toThrow('Choose on or off');
  }
});

it('preserves newer keys while rejecting a stale animation scale draft', () => {
  const { graph, project, sceneId } = animationFixture([[0, 10]]);
  const [span] = project.spans;
  const track: StudioTrack = {
    id: id(),
    spanId: span.id,
    property: 'opacity',
    keyframes: [{ id: id(), frame: 3, value: 0.5 }],
  };
  const updatedTrack: StudioTrack = {
    ...track,
    keyframes: [{ ...track.keyframes[0], frame: 4 }],
  };
  const updated = withStudioProject(graph, { ...project, tracks: [updatedTrack] });
  const draft = {
    sceneId,
    originals: [span],
    edits: [{ spanId: span.id, channelId: span.channelId, firstFrame: 0, endFrame: 8 }],
  };
  expect(() =>
    applyStudioScoreSpanEdit(updated, { ...draft, kind: 'scale', tracks: [track] }),
  ).toThrow('The saved keyframes changed');
  const trimmed = applyStudioScoreSpanEdit(updated, { ...draft, kind: 'range' });
  expect(getStudioProject(trimmed)?.tracks).toEqual([updatedTrack]);
  expect(getStudioProject(trimmed)?.spans[0].endFrame).toBe(8);
});

it('moves a whole channel within its scene and preserves the earlier runtime capture', () => {
  const { graph, sceneId, project } = animationFixture([
    [0, 5],
    [0, 5],
  ]);
  const [back] = project.channels;
  const front = { id: id(), sceneId, name: 'Front' };
  const later = { id: id(), name: 'Later', frameCount: 60 };
  const other = { id: id(), sceneId: later.id, name: 'Another scene' };
  const [first, second] = project.spans;
  const saved = {
    ...project,
    scenes: [...project.scenes, later],
    channels: [back, other, front],
    spans: [first, { ...second, channelId: front.id }],
  };
  const before = withStudioProject(graph, saved);
  const captured = new StudioScoreRuntime(getStudioProject(before)!);

  const reordered = moveStudioChannel(before, front.id, 0);
  const current = getStudioProject(reordered)!;
  expect(current).toEqual({ ...saved, channels: [front, other, back] });
  expect(getStudioProject(before)).toEqual(saved);
  expect(moveStudioChannel(reordered, front.id, 0)).toBe(reordered);
  expect(moveStudioChannel(reordered, front.id, 1).diagram.settings.studio).toEqual(saved);
  expect(() => moveStudioChannel(before, front.id, 2)).toThrow('within this Score scene');
  expect(() => moveStudioChannel(before, front.id, 0.5)).toThrow('within this Score scene');
  expect(() => moveStudioChannel(before, id(), 0)).toThrow('Choose a saved Score channel');

  expect(captured.step(0).events).toMatchObject([
    { kind: 'arrival', tick: 0, enteredSpanIds: [first.id, second.id] },
  ]);
  expect(new StudioScoreRuntime(current).step(0).events).toMatchObject([
    { kind: 'arrival', tick: 0, enteredSpanIds: [second.id, first.id] },
  ]);
});

it('validates group ranges together while retaining span-relative keyframes and other scene edits', () => {
  const { graph } = fixture();
  const project = getStudioProject(graph)!;
  const sceneId = project.scenes[0].id;
  const laterScene = { id: id(), name: 'Later', frameCount: 60 };
  const channel = { id: id(), sceneId, name: 'Shapes' };
  const secondary = { id: id(), sceneId, name: 'Alternates' };
  const later = { id: id(), sceneId: laterScene.id, name: 'Later shapes' };
  const member = {
    id: id(),
    name: 'Tile',
    content: { kind: 'shape', shape: 'rectangle' } as const,
  };
  const sprites = ['First', 'Second', 'Third'].map((name) => ({
    id: id(),
    castId: member.id,
    name,
    opacity: 1,
    transform: { xPx: 0, yPx: 0, widthPx: 32, heightPx: 32, rotationRad: 0 },
  }));
  const spans = sprites.map(({ id: spriteId }, index) => ({
    id: id(),
    spriteId,
    channelId: channel.id,
    firstFrame: index * 10,
    endFrame: (index + 1) * 10,
  }));
  const [first, second, third] = spans;
  const repeated = {
    ...first,
    id: id(),
    channelId: secondary.id,
    firstFrame: 30,
    endFrame: 40,
  };
  const track = {
    id: id(),
    spanId: first.id,
    property: 'opacity' as const,
    keyframes: [{ id: id(), frame: 7, value: 0.5 }],
  };
  const before = withStudioProject(graph, {
    ...project,
    scenes: [...project.scenes, laterScene],
    channels: [channel, secondary, later],
    cast: [member],
    sprites,
    spans: [...spans, repeated],
    tracks: [track],
  });
  const edits = [
    { spanId: first.id, channelId: channel.id, firstFrame: 10, endFrame: 20 },
    { spanId: second.id, channelId: channel.id, firstFrame: 0, endFrame: 10 },
  ];
  expect(() => updateStudioSpan(before, first.id, edits[0])).toThrow('cannot overlap');
  const swapped = updateStudioSpanRanges(before, sceneId, edits);
  expect(getStudioProject(swapped)).toMatchObject({
    spans: [
      { ...first, firstFrame: 10, endFrame: 20 },
      { ...second, firstFrame: 0, endFrame: 10 },
      third,
      repeated,
    ],
    tracks: [track],
  });
  expect(updateStudioSpanRanges(swapped, sceneId, edits)).toBe(swapped);
  expect(() => updateStudioSpanRanges(before, sceneId, [...edits, edits[0]])).toThrow(
    expect.objectContaining({
      issues: [expect.objectContaining({ path: 'spanRanges.edits.2.spanId' })],
    }),
  );
  expect(() =>
    updateStudioSpanRanges(before, sceneId, [{ ...edits[0], channelId: later.id }]),
  ).toThrow('Choose a destination channel in this scene.');
  expect(() =>
    updateStudioSpanRanges(before, sceneId, [{ ...edits[0], firstFrame: 25, endFrame: 35 }]),
  ).toThrow('Spans in one Score channel cannot overlap.');
  expect(() =>
    updateStudioSpanRanges(before, sceneId, [{ ...edits[0], firstFrame: 30, endFrame: 40 }]),
  ).toThrow('A sprite cannot occupy overlapping spans in one scene.');
  expect(() =>
    updateStudioSpanRanges(before, sceneId, [
      { ...edits[0], firstFrame: 0, endFrame: 7 },
      edits[1],
    ]),
  ).toThrow('cannot overlap');
  expect(() =>
    updateStudioSpanRanges(before, sceneId, [
      { ...edits[0], firstFrame: 0, endFrame: 7 },
      { ...edits[1], firstFrame: 10, endFrame: 20 },
    ]),
  ).toThrow('Choose a frame within the span duration.');
  expect(getStudioProject(before)?.spans).toEqual([...spans, repeated]);
  const singleToLater = updateStudioSpan(before, first.id, { ...edits[0], channelId: later.id });
  expect(getStudioProject(singleToLater)?.spans[0]).toMatchObject({ channelId: later.id });
});

it('scales swapped span ranges atomically while preserving animation identities and easing', () => {
  const { graph, sceneId, channelId, project } = animationFixture([
    [0, 5],
    [5, 8],
    [8, 9],
  ]);
  const [first, second, oneFrame] = project.spans;
  const tracks: StudioTrack[] = [
    {
      id: id(),
      spanId: first.id,
      property: 'opacity',
      keyframes: [
        { id: id(), frame: 4, value: 1 },
        { id: id(), frame: 2, value: 0.5, easing: 'ease-out' },
        { id: id(), frame: 0, value: 0, easing: 'ease-in-out' },
      ],
    },
    {
      id: id(),
      spanId: second.id,
      property: 'position',
      keyframes: [
        { id: id(), frame: 0, value: { xPx: 10, yPx: 20 } },
        { id: id(), frame: 1, value: { xPx: 20, yPx: 10 }, easing: 'linear' },
        { id: id(), frame: 2, value: { xPx: 30, yPx: 40 } },
      ],
    },
    {
      id: id(),
      spanId: oneFrame.id,
      property: 'color',
      keyframes: [{ id: id(), frame: 0, value: '#123456' }],
    },
  ];
  const before = withStudioProject(graph, { ...project, tracks });
  const edits = [
    { spanId: first.id, channelId, firstFrame: 4, endFrame: 8 },
    { spanId: second.id, channelId, firstFrame: 0, endFrame: 4 },
    { spanId: oneFrame.id, channelId, firstFrame: 8, endFrame: 11 },
  ];
  expect(() => scaleStudioSpanRanges(before, sceneId, edits.slice(0, 1))).toThrow('cannot overlap');
  const scaled = scaleStudioSpanRanges(before, sceneId, edits);
  expect(getStudioProject(scaled)).toMatchObject({
    spans: [
      { ...first, firstFrame: 4, endFrame: 8 },
      { ...second, firstFrame: 0, endFrame: 4 },
      { ...oneFrame, endFrame: 11 },
    ],
    tracks: [
      {
        ...tracks[0],
        keyframes: tracks[0].keyframes.map((key, index) => ({ ...key, frame: [3, 2, 0][index] })),
      },
      {
        ...tracks[1],
        keyframes: tracks[1].keyframes.map((key, index) => ({ ...key, frame: [0, 2, 3][index] })),
      },
      tracks[2],
    ],
  });
  expect(getStudioProject(before)?.tracks).toEqual(tracks);
  expect(scaleStudioSpanRanges(scaled, sceneId, edits)).toBe(scaled);
});

it('rejects a collapsed track with an indexed error and leaves all ranges and keys unchanged', () => {
  const { graph, sceneId, channelId, project } = animationFixture([
    [0, 5],
    [5, 10],
  ]);
  const [first, second] = project.spans;
  const tracks: StudioTrack[] = [
    {
      id: id(),
      spanId: first.id,
      property: 'opacity',
      keyframes: [{ id: id(), frame: 2, value: 0.5 }],
    },
    {
      id: id(),
      spanId: second.id,
      property: 'color',
      keyframes: [
        { id: id(), frame: 1, value: '#123456' },
        { id: id(), frame: 4, value: '#abcdef' },
      ],
    },
  ];
  const before = withStudioProject(graph, { ...project, tracks });
  const original = structuredClone(before);
  const edits = [
    { spanId: first.id, channelId, firstFrame: 10, endFrame: 20 },
    { spanId: second.id, channelId, firstFrame: 0, endFrame: 1 },
  ];
  expect(() => scaleStudioSpanRanges(before, sceneId, edits, 'actions.3')).toThrow(
    expect.objectContaining({
      status: 422,
      code: 'STUDIO_KEYFRAME_COLLISION',
      issues: [expect.objectContaining({ path: 'actions.3.edits.1' })],
    }),
  );
  expect(() =>
    scaleStudioSpanRanges(before, sceneId, [edits[1], { ...edits[0], endFrame: Infinity }]),
  ).toThrow(
    expect.objectContaining({
      code: 'STUDIO_INVALID_INPUT',
      issues: [expect.objectContaining({ path: 'spanRanges.edits.1.endFrame' })],
    }),
  );
  expect(before).toEqual(original);
});

it('places safe-integer frame offsets exactly near a rounding boundary', () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  const { graph, sceneId, channelId, project } = animationFixture([[0, maximum - 1]], maximum);
  const [span] = project.spans;
  // The mapped middle key is just below a half-frame even though floating point rounds it to a tie.
  const middle = (maximum - 3) / 2;
  const track: StudioTrack = {
    id: id(),
    spanId: span.id,
    property: 'opacity',
    keyframes: [
      { id: id(), frame: middle, value: 0.5 },
      { id: id(), frame: maximum - 2, value: 1 },
    ],
  };
  const before = withStudioProject(graph, { ...project, tracks: [track] });
  const scaled = scaleStudioSpanRanges(before, sceneId, [
    { spanId: span.id, channelId, firstFrame: 0, endFrame: maximum },
  ]);
  expect(getStudioProject(scaled)?.tracks?.[0].keyframes.map(({ frame }) => frame)).toEqual([
    middle,
    maximum - 1,
  ]);
});

it('keeps marker and cue edits undoable and persists existing IDs after reopen', async () => {
  const { graph, marker, second, cue } = fixture();
  const db = new WorkspaceDatabase(`studio-score-edit-${id()}`);
  const repo = new Repository(db);
  await db.initialize();
  try {
    const saved = await repo.importGraph(graph);
    useEditor.getState().setGraph(saved);
    const updatedMarker = { ...marker, name: 'Approved', frame: 20 };
    const updatedCue: StudioScoreCue = {
      ...cue,
      frame: 8,
      action: { kind: 'loop', markerId: second.id },
    };
    useEditor
      .getState()
      .command('Edit marker', (current) => upsertStudioMarker(current, updatedMarker));
    useEditor.getState().command('Edit cue', (current) => upsertStudioCue(current, updatedCue));
    const edited = useEditor.getState().graph!;
    const project = getStudioProject(edited)!;
    expect(project.markers).toEqual([updatedMarker, second]);
    expect(project.cues).toEqual([updatedCue]);
    expect(project.chartBindings).toEqual(getStudioProject(saved)?.chartBindings);
    useEditor.getState().undo();
    expect(getStudioProject(useEditor.getState().graph!)?.cues).toEqual([cue]);
    useEditor.getState().undo();
    expect(getStudioProject(useEditor.getState().graph!)).toEqual(getStudioProject(saved));
    useEditor.getState().redo();
    useEditor.getState().redo();
    const updated = useEditor.getState().graph!;
    const stored = await repo.saveGraph(updated, saved.diagram.version);
    db.close();
    await db.open();
    expect(getStudioProject(await repo.getGraph(stored.diagram.id))).toEqual(project);
  } finally {
    useEditor.getState().setGraph(null);
    await db.delete();
  }
});

it('blocks marker removal until each Chart or cue reference is explicitly handled', () => {
  const { graph, node, marker, second, cue } = fixture();
  const block = () => removeStudioMarker(graph, marker.id);
  expect(block).toThrow(expect.objectContaining({ status: 422, code: 'STUDIO_MARKER_IN_USE' }));
  expect(block).toThrow('Chart node “Send for signature”');
  expect(block).toThrow('Score cue at frame 9 in “Signing”');
  expect(getStudioProject(graph)?.markers).toEqual([marker, second]);

  const withoutChart = removeStudioChartBinding(graph, node.id);
  expect(() => removeStudioMarker(withoutChart, marker.id)).toThrow('Score cue at frame 9');
  const withoutCue = removeStudioCue(withoutChart, cue.id);
  const removed = removeStudioMarker(withoutCue, marker.id);
  expect(getStudioProject(removed)?.markers).toEqual([second]);
  expect(getStudioProject(removed)?.cues).toBeUndefined();
  expect(removeStudioMarker(removed, marker.id)).toBe(removed);
  expect(removeStudioCue(removed, cue.id)).toBe(removed);
});

it('keeps scene edits ordered and prevents shortening past a saved timeline item', () => {
  const { graph, marker } = fixture();
  const [first] = getStudioProject(graph)!.scenes;
  const second = { id: id(), name: 'Archive', frameCount: 75 };
  const extended = upsertStudioScene(graph, second);
  const renamed = upsertStudioScene(extended, { ...first, name: 'Review', frameCount: 41 });
  const moved = moveStudioScene(renamed, second.id, 0);
  expect(getStudioProject(moved)?.scenes).toEqual([
    second,
    { ...first, name: 'Review', frameCount: 41 },
  ]);
  expect(getStudioProject(moved)?.markers?.[0]).toEqual(marker);
  expect(moveStudioScene(moved, second.id, 0)).toBe(moved);
  expect(() => upsertStudioScene(moved, { ...first, frameCount: 40 })).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_TOO_SHORT',
      message: expect.stringContaining('41 frames'),
    }),
  );
});

it('removes a scene and its timeline only after every external reference has been retargeted', () => {
  const { graph, marker, node } = fixture();
  const next = { id: id(), name: 'Archive', frameCount: 90 };
  const external: StudioScoreCue = {
    id: id(),
    sceneId: next.id,
    frame: 9,
    action: { kind: 'goto', markerId: marker.id },
  };
  const extended = upsertStudioCue(upsertStudioScene(graph, next), external);
  const remove = () => removeStudioScene(extended, marker.sceneId);
  expect(remove).toThrow(expect.objectContaining({ code: 'STUDIO_SCENE_IN_USE' }));
  expect(remove).toThrow('Chart node “Send for signature”');
  expect(remove).toThrow('Score cue at frame 9 in “Archive”');
  const ready = removeStudioChartBinding(removeStudioCue(extended, external.id), node.id);
  const removed = removeStudioScene(ready, marker.sceneId);
  expect(getStudioProject(removed)).toMatchObject({ scenes: [next], markers: [], cues: [] });
  expect(removeStudioScene(removed, marker.sceneId)).toBe(removed);
  expect(removed.nodes).toEqual(graph.nodes);
});

it.each([
  ['scene', removeStudioScene, 'STUDIO_SCENE_IN_USE', 'scenes.1'],
  ['channel', removeStudioChannel, 'STUDIO_CHANNEL_IN_USE', 'channels.1'],
  ['span', removeStudioSpan, 'STUDIO_SPAN_IN_USE', 'spans.1'],
] as const)(
  'protects the event references a Score %s removal would break',
  (kind, remove, code, path) => {
    const { graph, project } = animationFixture([[0, 15]]);
    const originalSpan = project.spans[0];
    const scene = { id: id(), name: 'Target scene', frameCount: 60 };
    const channel = { id: id(), sceneId: scene.id, name: 'Target channel' };
    const span = { ...originalSpan, id: id(), channelId: channel.id };
    const removedId = kind === 'scene' ? scene.id : span.id;
    const retainedId = kind === 'scene' ? project.scenes[0].id : originalSpan.id;
    const eventField = kind === 'scene' ? 'sceneId' : 'spanId';
    const definition = {
      id: id(),
      name: 'Arrival filter',
      version: 4,
      source: `parameter destination as text = "${removedId}"
on spriteEntered
  local arrived as text = event.${eventField}
  if arrived == destination then
    signal score "${removedId}"
  end if
end`,
    };
    const persistent = {
      id: id(),
      definitionId: definition.id,
      spriteId: originalSpan.spriteId,
      enabled: false,
      parameters: {},
    };
    const owned = { ...persistent, id: id(), spanId: span.id };
    const authored = withStudioProject(
      setBehaviorLibrary(graph, { definitions: [definition], bindings: [] }),
      {
        ...project,
        scenes: [...project.scenes, scene],
        channels: [...project.channels, channel],
        spans: [originalSpan, span],
        behaviorInstances: [persistent, owned],
      },
    );
    const targetId = { scene: scene.id, channel: channel.id, span: span.id }[kind];
    expect(() => remove(authored, targetId)).toThrow(
      expect.objectContaining({
        code,
        status: 422,
        issues: [expect.objectContaining({ path: `diagram.settings.studio.${path}` })],
        message: expect.stringContaining(definition.name),
      }),
    );

    const redirected = { ...persistent, parameters: { destination: retainedId } };
    const ready = withStudioProject(authored, {
      ...getStudioProject(authored)!,
      behaviorInstances: [redirected, owned],
    });
    const removed = remove(ready, targetId);
    expect(getStudioProject(removed)).toMatchObject({
      behaviorInstances: [redirected],
      spans: [originalSpan],
    });
    expect(getBehaviorLibrary(removed).definitions).toEqual([definition]);
  },
);

it.each(['senderSpriteId', 'senderBindingId', 'spanId'] as const)(
  'protects a surviving Behavior that compares the %s removed with a sprite',
  (field) => {
    const { graph, project } = animationFixture([
      [0, 15],
      [15, 30],
    ]);
    const [sender, receiver] = project.sprites;
    const [placement, receiverSpan] = project.spans;
    const send = {
      id: id(),
      name: 'Notify receiver',
      version: 4,
      source:
        'parameter recipient as text\non spriteEntered\n  send "ready" to sprite recipient\nend',
    };
    const senderBinding = {
      id: id(),
      spriteId: sender.id,
      spanId: placement.id,
      definitionId: send.id,
      enabled: true,
      parameters: { recipient: receiver.id },
    };
    const removedId = {
      senderSpriteId: sender.id,
      senderBindingId: senderBinding.id,
      spanId: placement.id,
    }[field];
    const handler = field === 'spanId' ? 'spriteEntered' : 'spriteMessage';
    const listen = {
      id: id(),
      name: 'Accept the original sender',
      version: 4,
      source: `parameter expected as text = "${removedId}"
on ${handler}
  if event.${field} == expected then
    signal score "expected sender"
  end if
end`,
    };
    const receiverBinding = {
      id: id(),
      spriteId: receiver.id,
      definitionId: listen.id,
      enabled: false,
      parameters: {},
    };
    const authored = withStudioProject(
      setBehaviorLibrary(graph, {
        definitions: [send, listen],
        bindings: [],
      }),
      { ...project, behaviorInstances: [senderBinding, receiverBinding] },
    );

    expect(() => removeStudioSprite(authored, sender.id)).toThrow(
      expect.objectContaining({
        code: 'STUDIO_SPRITE_IN_USE',
        status: 422,
        issues: [expect.objectContaining({ path: 'diagram.settings.studio.sprites.0' })],
        message: expect.stringContaining(`Behavior “${listen.name}” on sprite “${receiver.name}”`),
      }),
    );

    const retainedId = {
      senderSpriteId: receiver.id,
      senderBindingId: receiverBinding.id,
      spanId: receiverSpan.id,
    }[field];
    const redirected = { ...receiverBinding, parameters: { expected: retainedId } };
    const ready = withStudioProject(authored, {
      ...project,
      behaviorInstances: [senderBinding, redirected],
    });
    expect(getStudioProject(removeStudioSprite(ready, sender.id))).toMatchObject({
      cast: project.cast,
      sprites: [receiver],
      spans: [receiverSpan],
      behaviorInstances: [redirected],
    });
  },
);

it('guards a surviving receiver that compares the ID of a sender removed with a scene', () => {
  const { graph, project } = animationFixture([[0, 15]]);
  const scene = { id: id(), name: 'Sender scene', frameCount: 30 };
  const marker = { id: id(), sceneId: scene.id, name: 'Sender marker', frame: 4 };
  const sender = id();
  const listen = {
    id: id(),
    name: 'Accept the scene sender',
    version: 4,
    source: `on spriteMessage
  if event.senderBindingId != "${sender}" then
    signal score "unexpected sender"
  end if
end`,
  };
  const signal = {
    id: id(),
    name: 'Notify receiver',
    version: 4,
    source: 'parameter recipient as text\non frameEntered\n  send "ready" to sprite recipient\nend',
  };
  const spriteId = project.sprites[0].id;
  const receiver = { id: id(), spriteId, definitionId: listen.id, enabled: true, parameters: {} };
  const authored = withStudioProject(
    setBehaviorLibrary(graph, { definitions: [listen, signal], bindings: [] }),
    {
      ...project,
      scenes: [...project.scenes, scene],
      markers: [...(project.markers ?? []), marker],
      behaviorInstances: [receiver],
      frameBehaviors: [
        {
          id: sender,
          sceneId: scene.id,
          frame: 0,
          definitionId: signal.id,
          enabled: true,
          parameters: { recipient: spriteId },
        },
      ],
    },
  );
  expect(() => removeStudioScene(authored, scene.id)).toThrow(
    expect.objectContaining({
      code: 'STUDIO_SCENE_IN_USE',
      message: expect.stringContaining(listen.name),
    }),
  );
  const withMarkerReference = setStudioChartBinding(authored, graph.nodes[0].id, marker.id);
  expect(() => removeStudioScene(withMarkerReference, scene.id)).toThrow(
    expect.objectContaining({
      message: expect.stringMatching(new RegExp(`Send for signature.*${listen.name}`)),
    }),
  );
});
