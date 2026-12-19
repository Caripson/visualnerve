import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  StudioDocumentError,
  validateStudioGraph,
} from '../src/studio/document';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import {
  extendMotionSpans,
  MotionCapture,
  motionFrameAt,
  motionTimes,
  planStudioMotion,
  recordStudioMotion,
  shiftedPose,
} from '../src/studio/motion-recording';
import { enableStudioSpritePhysics } from '../src/studio/physics-authoring';

const id = () => crypto.randomUUID();
const p = (xPx: number, yPx: number) => ({ xPx, yPx });
const path = (length: number) => Array.from({ length }, (_, i) => p(i, 2 * i));

function fixture(count = 1) {
  const project = emptyStudioProject();
  const sceneId = id(),
    castId = id();
  project.cast = [{ id: castId, name: 'Disc', content: { kind: 'shape', shape: 'ellipse' } }];
  project.scenes = [{ id: sceneId, name: 'Race', frameCount: 24 }];
  for (let i = 0; i < count; i++) {
    const channelId = id(),
      spriteId = id();
    project.channels.push({ id: channelId, name: 'Lane ' + i, sceneId });
    project.sprites.push({
      id: spriteId,
      name: 'Disc ' + i,
      castId,
      opacity: 1,
      transform: { xPx: 10 * i, yPx: -5, widthPx: 10, heightPx: 10, rotationRad: 0 },
    });
    project.spans.push({
      id: id(),
      channelId,
      spriteId,
      firstFrame: 3 + (i % 2),
      endFrame: 10 + (i % 3),
    });
  }
  const graph = withStudioProject(blankGraph('Capture'), project);
  const spanIds = project.spans.map((s) => s.id);
  const input = (length: number) => ({
    sceneId,
    firstFrame: 5,
    takes: spanIds.map((spanId) => ({ spanId, positions: path(length) })),
  });
  return { graph, project, sceneId, spanIds, input };
}

it.each([
  [0.25, 15, 2],
  [0.5, 15, 1],
  [1, 30, 1],
  [1.25, 75, 2],
  [2, 60, 1],
  [4, 120, 1],
] as const)(
  'lands exactly on whole seconds at tempo %s without a one-frame delay',
  (rate, step, seconds) => {
    const { project, sceneId, spanIds } = fixture();
    project.tempoPoints = [{ id: id(), sceneId, frame: 1, rate }];
    const plan = planStudioMotion(project, sceneId, 5, spanIds);
    const times = motionTimes(project, plan);
    expect(times).toHaveLength(plan.maxFrames + 1);
    expect(times[0]).toBe(0);
    for (const boundary of [step, step * 11, plan.maxFrames]) {
      const ms = seconds * 1000 * (boundary / step);
      expect(times[boundary]).toBe(ms);
      expect(motionFrameAt(times, ms - 0.001, plan.maxFrames)).toBe(boundary - 1);
      expect(motionFrameAt(times, ms, plan.maxFrames)).toBe(Math.min(boundary, plan.maxFrames - 1));
    }
  },
);

it('follows unsorted tempo points from the playhead, ignoring changes in other scenes', () => {
  const { project, sceneId, spanIds } = fixture();
  const other = id();
  project.scenes.push({ id: other, name: 'Cutaway', frameCount: 20 });
  project.tempoPoints = [
    { id: id(), sceneId, frame: 8, rate: 0.5 },
    { id: id(), sceneId: other, frame: 7, rate: 4 },
    { id: id(), sceneId, frame: 3, rate: 2 },
    { id: id(), sceneId, frame: 6, rate: 1.25 },
  ];
  const plan = planStudioMotion(project, sceneId, 5, spanIds);
  const times = motionTimes(project, plan);
  // 3 ticks per millisecond. Starting at frame 5 consumes 50, 80, 80, 200, ... ticks.
  expect(times.slice(0, 6)).toEqual([0, 50, 130, 210, 410, 610].map((ticks) => ticks / 3));
  expect(motionFrameAt(times, 70, 6)).toBe(3);
  const capture = new MotionCapture([p(0, 0)], times, 6);
  capture.sample(210, p(210, -420));
  expect(capture.frames[3][0].xPx).toBeCloseTo(70);
  expect(capture.frames[4][0].xPx).toBeCloseTo(410 / 3);
  expect(capture.frames[5][0].yPx).toBeCloseTo(-1220 / 3);
});

it('interpolates irregular pointer samples on the clock, holds the group and keeps the release position', () => {
  const origin = [p(2, 3), p(-4, 1)];
  const capture = new MotionCapture(origin, [0, 10, 20, 30, 50, 80, 100], 6);
  capture.sample(8, p(4, 0));
  capture.sample(26, p(22, 36));
  capture.sample(45, p(22, 36));
  capture.sample(82, p(22, 36));
  capture.sample(95, p(30, 42), true);
  expect(capture.frames).toEqual([
    [p(2, 3), p(-4, 1)],
    [p(8, 7), p(2, 5)],
    [p(18, 27), p(12, 25)],
    [p(24, 39), p(18, 37)],
    [p(24, 39), p(18, 37)],
    [p(32, 45), p(26, 43)],
  ]);
  expect(shiftedPose(origin, p(-2, 7), 1)).toEqual([p(2, 3), p(-6, 8)]);
  expect(origin).toEqual([p(2, 3), p(-4, 1)]);
});

it('keeps both ends of a quick flick and clips to a one-frame take when necessary', () => {
  const times = [0, 20, 40, 60];
  const origin = [p(10, 11)];
  const flick = new MotionCapture(origin, times, 3);
  flick.sample(0, p(3, 0));
  flick.sample(3, p(9, 4), true);
  expect(flick.frames).toEqual([origin, [p(19, 15)]]);
  const single = new MotionCapture(origin, times, 1);
  single.sample(0, p(9, 4), true);
  expect(single.frames).toEqual([[p(19, 15)]]);
  const clipped = new MotionCapture(origin, times, 2);
  clipped.sample(0, p(2, 0));
  clipped.sample(70, p(7, 8), true);
  expect(clipped.frames).toEqual([origin, [p(17, 19)]]);
});

it('starts at the projected pose, takes sprites in selection order and grows spans and scene together', () => {
  const { graph, project, sceneId, spanIds } = fixture(3);
  project.tracks = [
    {
      id: id(),
      spanId: spanIds[0],
      property: 'position',
      keyframes: [
        { id: id(), frame: 0, value: p(2, 7) },
        { id: id(), frame: 4, value: p(10, 11) },
      ],
    },
  ];
  const original = structuredClone(graph);
  const selected = [spanIds[1], spanIds[0]];
  const plan = planStudioMotion(project, sceneId, 5, selected);
  const pose = plan.targets.map((t) => t.position);
  expect(pose).toEqual([p(10, -5), p(6, 9)]);
  expect(plan.existingFrames).toBe(5);
  expect(extendMotionSpans(project, plan, 5)).toBe(project);
  const frames = path(21).map((delta) => shiftedPose(pose, delta));
  const result = recordStudioMotion(graph, {
    sceneId,
    firstFrame: 5,
    takes: selected.map((spanId, i) => ({ spanId, positions: frames.map((f) => f[i]) })),
  });
  validateStudioGraph(result);
  const saved = getStudioProject(result)!;
  expect(saved.scenes[0].frameCount).toBe(26);
  expect(saved.spans.map((s) => s.endFrame)).toEqual([26, 26, 12]);
  expect(saved.spans[2]).toEqual(project.spans[2]);
  const final = projectStudioKeyframes(saved, { sceneId, frame: 25 });
  expect(final.get(project.sprites[1].id)?.position).toEqual(p(30, 35));
  expect(final.get(project.sprites[0].id)?.position).toEqual(p(26, 49));
  expect(saved.tracks?.[0].id).toBe(project.tracks[0].id);
  expect(graph).toEqual(original);
});

it.each(['sprite', 'channel'])(
  'stops the entire group at the next span of a selected %s',
  (kind) => {
    const { graph, project, sceneId, spanIds, input } = fixture(3);
    const [a, b, c] = project.spans;
    project.spans.push({
      id: id(),
      spriteId: kind === 'sprite' ? a.spriteId : c.spriteId,
      channelId: kind === 'channel' ? b.channelId : c.channelId,
      firstFrame: 14,
      endFrame: 23,
    });
    const selected = spanIds.slice(0, 2);
    validateStudioGraph(graph);
    const plan = planStudioMotion(project, sceneId, 5, selected);
    expect(plan).toMatchObject({ maxFrames: 9, lastExclusive: 14 });
    const take = (length: number) => ({ ...input(length), takes: input(length).takes.slice(0, 2) });
    const original = structuredClone(graph);
    expect(() => recordStudioMotion(graph, take(10))).toThrow('Another span starts at frame 14');
    expect(graph).toEqual(original);
    const saved = getStudioProject(recordStudioMotion(graph, take(9)))!;
    expect(saved.spans.map((s) => s.endFrame)).toEqual([14, 14, 12, 23]);
  },
);

it('uses the earliest boundary in the current scene and never shortens a longer group span', () => {
  const { graph, project, sceneId, spanIds, input } = fixture(2);
  const [a, b] = project.spans;
  b.endFrame = 17;
  const other = id(),
    channelId = id();
  project.scenes.push({ id: other, name: 'Another race', frameCount: 12 });
  project.channels.push({ id: channelId, sceneId: other, name: 'Encore' });
  project.spans.push(
    { ...b, id: id(), firstFrame: 18, endFrame: 21 },
    { ...a, id: id(), channelId, firstFrame: 6, endFrame: 11 },
    { ...a, id: id(), firstFrame: 13, endFrame: 16 },
  );
  validateStudioGraph(graph);
  expect(planStudioMotion(project, sceneId, 5, spanIds).maxFrames).toBe(8);
  const saved = getStudioProject(recordStudioMotion(graph, input(8)))!;
  expect(saved.spans.map((s) => s.endFrame)).toEqual([13, 17, 21, 11, 16]);
  expect(saved.scenes).toEqual(project.scenes);
});

it('decimates only new keys, preserving IDs, curves, timing and Cast changes around a partial take', () => {
  const { graph, project, spanIds, input } = fixture();
  const span = project.spans[0];
  span.endFrame = 16;
  const alternate = id();
  project.cast.push({ id: alternate, name: 'Box', content: { kind: 'shape', shape: 'rectangle' } });
  span.castFrames = [{ frame: 3, castId: alternate, widthScale: 2 }];
  const first = { id: id(), frame: 0, value: p(10, 40) };
  const edited = {
    id: id(),
    frame: 3,
    value: p(60, 0),
    easing: 'ease-in',
    curvature: 1.75,
  } as const;
  const after = { id: id(), frame: 9, value: p(-20, 0) };
  const track = {
    id: id(),
    spanId: spanIds[0],
    property: 'position',
    positionTween: { curvature: 1, smoothChanges: true },
    reversedSampling: true,
    keyframes: [after, first, edited],
  } as const;
  project.tracks = [
    { ...track, keyframes: [...track.keyframes] },
    {
      id: id(),
      spanId: span.id,
      property: 'opacity',
      keyframes: [{ id: id(), frame: 3, value: 0.3 }],
    },
  ];
  const spec = { ...input(7), keySpacing: 4 };
  const recorded = recordStudioMotion(graph, spec);
  const saved = getStudioProject(recorded)!;
  const position = saved.tracks![0];
  expect(position).toMatchObject({
    id: track.id,
    positionTween: track.positionTween,
    reversedSampling: true,
  });
  expect(position.keyframes.map((k) => k.frame)).toEqual([0, 2, 3, 6, 8, 9]);
  expect(position.keyframes[0]).toEqual(first);
  expect(position.keyframes[2]).toEqual({ ...edited, value: p(1, 2) });
  expect(position.keyframes[4].value).toEqual(p(6, 12));
  expect(position.keyframes[5]).toEqual(after);
  expect(saved.tracks![1]).toEqual(project.tracks[1]);
  expect(saved.spans).toEqual(project.spans);
  expect(recordStudioMotion(recorded, spec)).toBe(recorded);
  spec.takes[0].positions[2] = p(100, 200);
  expect(recordStudioMotion(recorded, spec)).toBe(recorded);
  spec.takes[0].positions[1] = p(8, 9);
  expect(position.keyframes[2].value).toEqual(p(1, 2));
  expect(
    getStudioProject(recordStudioMotion(recorded, spec))!.tracks![0].keyframes[2].value,
  ).toEqual(p(8, 9));
});

it('enforces frame, selection and aggregate position limits even with sparse keys', () => {
  const solo = fixture();
  expect(planStudioMotion(solo.project, solo.sceneId, 5, solo.spanIds).maxFrames).toBe(3600);
  expect(() => recordStudioMotion(solo.graph, { ...solo.input(3601), keySpacing: 3600 })).toThrow(
    '3600',
  );
  const group = fixture(256);
  const plan = planStudioMotion(group.project, group.sceneId, 5, group.spanIds);
  expect(plan.maxFrames).toBe(78);
  expect(() => planStudioMotion(group.project, group.sceneId, 5, [...group.spanIds, id()])).toThrow(
    '256',
  );
  expect(() => recordStudioMotion(group.graph, { ...group.input(79), keySpacing: 3600 })).toThrow(
    '78',
  );
  const saved = getStudioProject(
    recordStudioMotion(group.graph, { ...group.input(78), keySpacing: 3600 }),
  )!;
  expect(saved.tracks).toHaveLength(256);
  expect(saved.tracks!.every((track) => track.keyframes.length === 2)).toBe(true);
});

it('rejects invalid group edits atomically, including non-finite samples skipped by spacing', () => {
  const { graph, input } = fixture(2);
  const original = structuredClone(graph);
  const bad = input(30);
  bad.takes[1].positions[1].yPx = Infinity;
  expect(() => recordStudioMotion(graph, { ...bad, keySpacing: 3 })).toThrow(
    'finite Stage coordinates',
  );
  const uneven = input(30);
  uneven.takes[1].positions.pop();
  expect(() => recordStudioMotion(graph, uneven)).toThrow('same number');
  for (const keySpacing of [0, 1.5, 3601])
    expect(() => recordStudioMotion(graph, { ...input(4), keySpacing })).toThrow(
      StudioDocumentError,
    );
  const take = input(1).takes[0];
  expect(() => recordStudioMotion(graph, { ...input(1), takes: [take, take] })).toThrow('distinct');
  expect(() => recordStudioMotion(graph, input(0))).toThrow(StudioDocumentError);
  expect(graph).toEqual(original);
});

it('refuses locked, physical, bound, video or inactive sprites before recording', () => {
  const { graph, project, sceneId, spanIds, input } = fixture(2);
  const sprite = project.sprites[1];
  expect(() => planStudioMotion(project, sceneId, 3, spanIds)).toThrow('shared');
  expect(() => planStudioMotion(project, sceneId, 10, spanIds)).toThrow('shared');
  sprite.locked = true;
  expect(() => recordStudioMotion(graph, input(3))).toThrow('unlocked');
  delete sprite.locked;
  const physical = enableStudioSpritePhysics(graph, sprite.id);
  expect(() => recordStudioMotion(physical, input(3))).toThrow('physics bodies');
  project.propertyBindings = [
    {
      id: id(),
      spriteId: sprite.id,
      source: { kind: 'work', nodeId: id(), metric: 'queueLength' },
      min: 0,
      max: 10,
      target: { kind: 'position', from: p(0, 0), to: p(10, 10) },
    },
  ];
  expect(() => planStudioMotion(project, sceneId, 5, spanIds)).toThrow('position bindings');
  delete project.propertyBindings;
  project.cast[0].content = { kind: 'media', assetId: id() };
  expect(() => planStudioMotion(project, sceneId, 5, spanIds)).toThrow('video');
});
