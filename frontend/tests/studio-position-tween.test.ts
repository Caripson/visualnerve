import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { StudioReplayHistory } from '../src/simulation/studio-replay';
import { StudioWorkerRun } from '../src/simulation/studio-worker';
import {
  addStudioKeyframe,
  scaleStudioSpanRanges,
  updateStudioKeyframe,
  withStudioProject,
} from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  StudioDocumentError,
  type StudioKeyframe,
  type StudioPositionTween,
  type StudioTrack,
  validateStudioGraph,
} from '../src/studio/document';
import {
  evaluateStudioTrack,
  projectStudioKeyframes,
  studioTrackSampler,
} from '../src/studio/keyframes';
import {
  createStudioPlayerCapture,
  projectStudioPlayer,
  validateStudioPlayerContent,
} from '../src/studio/player/document';
import { setStudioPositionTween } from '../src/studio/position-tween';
import { copyStudioScoreSprites, pasteStudioScoreSprites } from '../src/studio/score-clipboard';
import { reverseStudioSpanSequence } from '../src/studio/score-sequence';

const id = () => crypto.randomUUID();
const key = (frame: number, xPx: number, yPx: number): StudioKeyframe => ({
  id: id(),
  frame,
  value: { xPx, yPx },
});
const normal = { curvature: 1 };
const smooth = { ...normal, smoothChanges: true };
const loop = { ...smooth, continuous: true };
const path = (keyframes: StudioKeyframe[], positionTween?: StudioPositionTween): StudioTrack => ({
  id: id(),
  spanId: id(),
  property: 'position',
  keyframes,
  ...(positionTween && { positionTween }),
});
const point = (track: StudioTrack, frame: number) =>
  evaluateStudioTrack(track, frame) as { xPx: number; yPx: number };

function fixture(track = path([key(0, 0, 0), key(4, 40, 40), key(8, 80, 0)])) {
  const spriteId = id(),
    castId = id(),
    sceneId = id(),
    channelId = id();
  const project = emptyStudioProject();
  project.cast = [{ id: castId, name: 'Dot', content: { kind: 'shape', shape: 'ellipse' } }];
  project.sprites = [
    {
      id: spriteId,
      castId,
      name: 'Dot',
      opacity: 1,
      transform: { xPx: 0, yPx: 0, widthPx: 10, heightPx: 10, rotationRad: 0 },
    },
  ];
  project.scenes = [{ id: sceneId, name: 'Route', frameCount: 120 }];
  project.channels = [{ id: channelId, name: 'Path', sceneId }];
  const span = { id: track.spanId, spriteId, channelId, firstFrame: 0, endFrame: 40 };
  project.spans = [span];
  project.tracks = [track];
  const graph = withStudioProject(blankGraph('Curve'), project);
  return { graph, project, spriteId, sceneId, channelId, span, track };
}

it('uses normal and exaggerated Catmull-Rom arcs with straight overrides, preserving exact key positions', () => {
  const keys = [key(8, 80, 0), key(4, 40, 40), key(0, 0, 0)];
  expect(point(path(keys), 2)).toEqual({ xPx: 20, yPx: 20 });
  expect(point(path(keys, normal), 2)).toEqual({ xPx: 20, yPx: 25 });
  expect(point(path(keys, { curvature: 2 }), 2)).toEqual({ xPx: 20, yPx: 30 });
  const track = path(
    [{ ...keys[0] }, { ...keys[1], curvature: 0 }, { ...keys[2], curvature: 0.5 }],
    normal,
  );
  expect(point(track, 2)).toEqual({ xPx: 20, yPx: 22.5 });
  expect(point(track, 6)).toEqual({ xPx: 60, yPx: 20 });
  expect(point(track, 4)).toEqual(keys[1].value);
  expect(point(track, 22)).toEqual(keys[0].value);
  expect(evaluateStudioTrack(track, -1)).toBeUndefined();
  const snapshot = structuredClone(track);
  const sample = studioTrackSampler(track);
  for (let f = -1; f <= 12; f += 0.125) expect(sample(f)).toEqual(evaluateStudioTrack(track, f));
  point(track, 4).yPx = 0;
  expect(track).toEqual(snapshot);
});

it('matches velocity across uneven key times and a closed seam, leaving an open path unchanged', () => {
  const keys = [key(7, 70, 20), key(0, 0, 0), key(22, 0, 0), key(9, 12, 35)];
  const track = path(keys, loop);
  const step = 1e-5;
  for (const [a, b] of [
    [7, 7],
    [9, 9],
    [22, 0],
  ]) {
    const left = point(track, a - step),
      center = point(track, a),
      right = point(track, b + step);
    for (const axis of ['xPx', 'yPx'] as const) {
      expect((center[axis] - left[axis]) / step).toBeCloseTo(
        (right[axis] - center[axis]) / step,
        2,
      );
    }
  }
  expect(point(path(keys, smooth), 1)).not.toEqual(point(track, 1));
  const open = keys.map((k) => (k.frame === 22 ? key(22, 0, 1) : k));
  expect(point(path(open, loop), 1)).toEqual(point(path(open, smooth), 1));
  expect(point(path(keys, normal), 8)).not.toEqual(point(track, 8));
});

it('smooths speed monotonically along straight segments and remains still through a hold', () => {
  const keys = [
    key(0, 0, 0),
    key(2, 20, 10),
    key(12, 21, 10.5),
    key(16, 21, 10.5),
    key(20, -10, 0),
  ];
  const track = path(keys, { curvature: 0, smoothChanges: true });
  expect(point(track, 1).xPx).toBeGreaterThan(10);
  let previous = 0;
  for (let i = 0; i <= 120; i++) {
    const { xPx, yPx } = point(track, i / 10);
    expect(yPx).toBe(xPx / 2);
    expect(xPx).toBeGreaterThanOrEqual(previous);
    expect(xPx).toBeLessThanOrEqual(21);
    previous = xPx;
  }
  const step = 1e-6;
  expect((20 - point(track, 2 - step).xPx) / step).toBeCloseTo(
    (point(track, 2 + step).xPx - 20) / step,
    3,
  );
  for (const curvature of [0, 0.5, 1, 1.5, 2])
    for (const smoothChanges of [true, false])
      for (let f = 12; f <= 16; f += 0.25)
        expect(point(path(keys, { curvature, smoothChanges }), f)).toEqual(keys[2].value);
  expect(point(path(keys, smooth), 12 - step).xPx).toBeCloseTo(21, 8);
});

it('keeps bounded samples when a near-limit tangent overflows or easing reaches an exact endpoint', () => {
  const n = Number.MAX_VALUE;
  const track = path(
    [{ ...key(0, -n, n), easing: 'ease-out' }, key(1_000_000_000, n, n), key(1_000_000_001, n, -n)],
    { curvature: 2, smoothChanges: true },
  );
  for (const t of [1, 500_000_000, 950_000_000]) {
    const position = point(track, t);
    expect(Number.isFinite(position.xPx) && Number.isFinite(position.yPx)).toBe(true);
  }
  expect(point(track, 999_999_999)).toEqual({ xPx: n, yPx: n });
});

it.each([true, false])(
  'mirrors each sample exactly, including easing, held boundaries and per-segment overrides (smooth %s)',
  (smoothChanges) => {
    const track = path(
      [
        { ...key(25, 1.2, -4), curvature: 1.75, easing: 'ease-out' },
        { ...key(7, 17, 26), curvature: 0, easing: 'ease-in' },
        { ...key(11, 7.63, 28), curvature: 2, easing: 'ease-out' },
        key(3, 1.2, -4),
        { ...key(20, 99, -36), curvature: 0.7, easing: 'ease-in-out' },
      ],
      { ...loop, smoothChanges },
    );
    const { graph, sceneId, span } = fixture(track);
    const reversed = reverseStudioSpanSequence(graph, sceneId, [span.id]);
    const result = getStudioProject(reversed)!.tracks![0];
    const sample = studioTrackSampler(result);
    for (let i = 0; i <= 39; i += 0.25) {
      const expected = evaluateStudioTrack(track, i);
      expect(evaluateStudioTrack(result, 39 - i)).toEqual(expected);
      expect(sample(39 - i)).toEqual(expected);
    }
    expect(reverseStudioSpanSequence(reversed, sceneId, [span.id])).toEqual(graph);
  },
);

it('edits defaults and overrides atomically and preserves overrides during a drag, retiming or copy', () => {
  const { graph, track, span, sceneId, channelId } = fixture();
  const first = track.keyframes[0].id;
  const edit = { keyframeId: first, curvature: 0 };
  const changed = setStudioPositionTween(graph, track.id, smooth, [edit]);
  expect(setStudioPositionTween(changed, track.id, smooth, [edit])).toBe(changed);
  const original = structuredClone(graph);
  const moved = updateStudioKeyframe(changed, track.id, first, {
    frame: 1,
    value: { xPx: 40, yPx: 10 },
    easing: 'ease-in',
  });
  const scaled = scaleStudioSpanRanges(moved, sceneId, [
    { spanId: span.id, channelId, firstFrame: 0, endFrame: 33 },
  ]);
  const copy = copyStudioScoreSprites(scaled, [span.id]);
  const pasted = pasteStudioScoreSprites(scaled, copy, { sceneId, channelId, frame: 50 });
  const tracks = getStudioProject(pasted.graph)!.tracks!;
  for (const item of tracks) {
    expect(item.positionTween).toEqual(smooth);
    expect(item.keyframes[0]).toMatchObject({ curvature: 0, easing: 'ease-in' });
  }
  expect(tracks[1].keyframes[0].id).not.toEqual(first);
  const cleared = setStudioPositionTween(changed, track.id, null);
  expect(getStudioProject(cleared)!.tracks![0].keyframes[0].curvature).toBe(0);
  expect(
    setStudioPositionTween(cleared, track.id, null, [{ keyframeId: first, curvature: null }]),
  ).toEqual(original);
  const added = addStudioKeyframe(graph, span.id, 'position', {
    frame: 10,
    value: { xPx: 1, yPx: 2 },
    curvature: 1.25,
  });
  expect(getStudioProject(added)!.tracks![0].keyframes.at(-1)?.curvature).toBe(1.25);
  expect(graph).toEqual(original);
});

it('rejects duplicate or foreign segments and invalid settings without applying partial edits', () => {
  const { graph, track, span } = fixture();
  const before = structuredClone(graph);
  const edit = { keyframeId: track.keyframes[0].id, curvature: 0 };
  for (const invalid of [
    edit,
    { ...edit, keyframeId: id() },
    { ...edit, keyframeId: track.keyframes[1].id, curvature: -0.1 },
  ]) {
    expect(() => setStudioPositionTween(graph, track.id, loop, [edit, invalid])).toThrow(
      StudioDocumentError,
    );
  }
  const rotated = addStudioKeyframe(graph, span.id, 'rotation', { frame: 0, value: 1 });
  const rotation = getStudioProject(rotated)!.tracks![1];
  expect(() => setStudioPositionTween(rotated, rotation.id, loop)).toThrow('position track');
  expect(() =>
    updateStudioKeyframe(rotated, rotation.id, rotation.keyframes[0].id, {
      frame: 0,
      value: 1,
      curvature: 1,
    }),
  ).toThrow('position keyframe');
  rotation.positionTween = loop;
  expect(() => validateStudioGraph(rotated)).toThrow('position track');
  expect(graph).toEqual(before);
});

it.each([
  { curvature: NaN },
  { curvature: Infinity },
  { curvature: -1 },
  { curvature: 2.1 },
  { curvature: 0, smoothChanges: 1 },
  { curvature: 1, continuous: null },
  {},
])('strictly validates saved and edited settings %j', (bad) => {
  const { graph, track } = fixture();
  expect(() => setStudioPositionTween(graph, track.id, bad as StudioPositionTween)).toThrow(
    StudioDocumentError,
  );
  track.positionTween = bad as StudioPositionTween;
  expect(() => validateStudioGraph(graph)).toThrow(StudioDocumentError);
});

it('retains future tween data read-only while refusing to author unknown settings', () => {
  const { graph, track } = fixture();
  const future = { curvature: 1, extra: true };
  expect(() => setStudioPositionTween(graph, track.id, future)).toThrow('Unknown Studio field');
  track.positionTween = future;
  expect(() => validateStudioGraph(graph)).not.toThrow();
  expect(getStudioProject(graph)).toBeUndefined();
});

it('round trips the same position through a published Player, VNS geometry and deterministic replay', () => {
  const { graph, project, track, sceneId, spriteId } = fixture();
  const script = {
    id: id(),
    name: 'Watch',
    version: 4,
    source:
      'global box as text = ""\non spriteStep\n  set box to asText(spriteRect(event.spriteId))\nend',
  };
  graph.diagram.settings.behaviors = { definitions: [script], bindings: [] };
  project.behaviorInstances = [
    { id: id(), spriteId, definitionId: script.id, enabled: true, parameters: {} },
  ];
  const saved = setStudioPositionTween(graph, track.id, normal, [
    { keyframeId: track.keyframes[0].id, curvature: 2 },
  ]);
  const position = { sceneId, frame: 2 };
  expect(
    projectStudioKeyframes(getStudioProject(saved)!, position).get(spriteId)?.position,
  ).toEqual({ xPx: 20, yPx: 30 });
  const { content } = projectStudioPlayer(
    saved,
    { sceneIds: [sceneId], controlIds: [], explainStepIds: [] },
    { durationSeconds: 5, seed: 1 },
  );
  const capture = createStudioPlayerCapture(
    validateStudioPlayerContent(JSON.parse(JSON.stringify(content))),
    id(),
  );
  expect(capture.project.tracks).toEqual(getStudioProject(saved)!.tracks);
  const run = new StudioWorkerRun(capture);
  const history = new StudioReplayHistory();
  history.apply(run, { kind: 'studio-play' });
  while (!run.advance(200)) {}
  const state = run.state();
  expect(state.behaviorFault).toBeUndefined();
  expect(
    state.behaviors?.trace.filter((row) => row.event.kind === 'spriteStep').at(-1)?.spriteGeometry,
  ).toMatchObject([{ spriteId, left: 20, top: 30 }]);
  history.apply(run, { kind: 'studio-pause' });
  const replay = history.prepare(run);
  for (let i = 0; i < 100 && !replay.advance(); i++) {}
  expect(replay.candidate.replayProjection()).toEqual(run.replayProjection());
});
