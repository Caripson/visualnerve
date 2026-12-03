import { expect, it } from 'vitest';
import { blankGraph, newNode } from '../src/model/types';
import { useEditor } from '../src/state/editor';
import { WorkspaceDatabase } from '../src/storage/database';
import { Repository } from '../src/storage/repository';
import {
  updateStudioSpan,
  updateStudioSpanRanges,
  withStudioProject,
} from '../src/studio/authoring';
import { removeStudioChartBinding, setStudioChartBinding } from '../src/studio/chart-authoring';
import { emptyStudioProject, getStudioProject, type StudioScoreCue } from '../src/studio/document';
import {
  moveStudioScene,
  removeStudioCue,
  removeStudioMarker,
  removeStudioScene,
  upsertStudioCue,
  upsertStudioMarker,
  upsertStudioScene,
} from '../src/studio/score-authoring';

const id = () => crypto.randomUUID();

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
