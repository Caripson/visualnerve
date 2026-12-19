import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import { withStudioProject } from '../src/studio/authoring';
import {
  emptyStudioProject,
  getStudioProject,
  isStudioCastFrameContent,
  isStudioSpriteColorEditable,
  StudioDocumentError,
  supportsStudioColorAnimation,
  supportsStudioMatte,
  validateStudioCastContent,
  type StudioVector,
  type StudioVectorPath as Path,
  type StudioVectorVertex as Vertex,
} from '../src/studio/document';
import { captureStudioFilmLoop } from '../src/studio/film-loop';
import { spriteRegistration } from '../src/studio/sprite-registration';
import {
  constrainVectorPoint,
  moveVectorHandle,
  nearestVectorSegment,
  splitVectorSegment,
} from '../src/studio/vector-geometry';

const p = (x: number, y: number) => ({ x, y });
const open = (...vertices: Vertex[]): Path => ({ closed: false, vertices });
const a = { ...p(1, 2), in: p(-2, 0), out: p(27, 51) };
const b = { ...p(85, 47), in: p(-20, 14), out: p(8, 4) };
const contour: Path = { closed: true, vertices: [b, p(50, -5), a] };

// Evaluate in Bernstein form, independently of the editor's subdivision.
function at({ vertices }: Path, index: number, t: number) {
  const start = vertices[index],
    end = vertices[(index + 1) % vertices.length];
  const s = 1 - t;
  const axis = (key: 'x' | 'y') =>
    s ** 3 * start[key] +
    3 * s ** 2 * t * (start[key] + (start.out?.[key] ?? 0)) +
    3 * s * t ** 2 * (end[key] + (end.in?.[key] ?? 0)) +
    t ** 3 * end[key];
  return p(axis('x'), axis('y'));
}

it('splits a line uniformly, retaining irrelevant handles and rejecting endpoints', () => {
  const path = open({ ...p(1, 2), in: p(9, -12) }, { ...p(9, 18), out: p(3, 5) });
  expect(splitVectorSegment(path, 0, 0.25).vertices).toEqual([
    path.vertices[0],
    p(3, 6),
    path.vertices[1],
  ]);
  expect(nearestVectorSegment(path, p(3, 6))).toEqual({ index: 0, t: 0.25, distance: 0 });
  for (const [index, t] of [
    [-1, 0.5],
    [1, 0.5],
    [0.5, 0.5],
    [0, 0],
    [0, 1],
    [0, NaN],
  ]) {
    expect(splitVectorSegment(path, index, t)).toBe(path);
  }
});

it('preserves one- and two-handle cubics and the closing segment on both sides of a split', () => {
  for (const path of [open(a, b), open(p(1, 2), b), open(a, p(85, 47)), contour]) {
    const original = structuredClone(path);
    const index = path.closed ? 2 : 0;
    const t = 0.31;
    const divided = splitVectorSegment(path, index, t);
    expect(path).toEqual(original);
    expect(divided.vertices).toHaveLength(path.vertices.length + 1);
    expect(divided.vertices[index].in).toEqual(path.vertices[index].in);
    expect(divided.vertices[path.closed ? 0 : 2].out).toEqual(
      path.vertices[path.closed ? 0 : 1].out,
    );
    for (const fraction of [0, 0.03, 0.27, 0.5, 0.89, 1]) {
      for (const side of [0, 1]) {
        const before = at(path, index, side ? t + (1 - t) * fraction : t * fraction);
        const after = at(divided, index + side, fraction);
        expect(after.x).toBeCloseTo(before.x, 10);
        expect(after.y).toBeCloseTo(before.y, 10);
      }
    }
  }
});

it('projects onto open segments, repeated points, and the closing edge only when present', () => {
  expect(nearestVectorSegment(open(p(0, 0)), p(2, 2))).toBeUndefined();
  expect(nearestVectorSegment(open(p(1, 1), p(1, 1)), p(4, 5))).toEqual({
    index: 0,
    t: 0,
    distance: 5,
  });
  const path = open(p(0, 0), p(10, 0), p(10, 10));
  expect(nearestVectorSegment(path, p(11, 14))).toEqual({
    index: 1,
    t: 1,
    distance: Math.sqrt(17),
  });
  expect(nearestVectorSegment(path, p(3, 3))?.distance).toBe(3);
  expect(nearestVectorSegment({ ...path, closed: true }, p(3, 3))).toEqual({
    index: 2,
    t: 0.7,
    distance: 0,
  });
  const hit = nearestVectorSegment(contour, at(contour, 2, 0.8))!;
  expect(hit.index).toBe(2);
  expect(hit.t).toBeCloseTo(0.8, 11);
});

it('finds the global closest point on an arch or a folded cubic, including near endpoints', () => {
  const arch = open({ ...p(0, 0), out: p(0, 100) }, { ...p(100, 0), in: p(0, 100) });
  const hit = nearestVectorSegment(arch, p(50, 80))!;
  expect(hit.t).toBeCloseTo(0.5, 11);
  expect(hit.distance).toBeCloseTo(5, 11);
  const folded = open({ ...p(0, 0), out: p(200, 150) }, { ...p(5, 0), in: p(-155, 150) });
  for (const t of [0.00001, 0.296, 0.5, 0.76, 0.9989]) {
    const nearest = nearestVectorSegment(folded, at(folded, 0, t))!;
    expect(nearest.t).toBeCloseTo(t, 10);
    expect(nearest.distance).toBeLessThan(1e-9);
  }
  const cusp = open({ ...p(0, 0), out: p(1, 0) }, { ...p(1, 0), in: p(-1, 0) });
  expect(nearestVectorSegment(cusp, p(0.5, 1))?.distance).toBe(1);
});

it('mirrors new handles, preserves opposite lengths, allows independent edits and removes a zero handle', () => {
  const offset = p(3, 4);
  expect(moveVectorHandle(p(1, 2), 'out', offset, false)).toEqual({
    ...p(1, 2),
    out: offset,
    in: p(-3, -4),
  });
  const vertex = { ...p(1, 2), out: p(0, 10), in: p(3, -1) };
  expect(moveVectorHandle(vertex, 'in', offset, false).out).toEqual(p(-6, -8));
  expect(moveVectorHandle(vertex, 'in', offset, true)).toEqual({ ...vertex, in: offset });
  expect(moveVectorHandle(vertex, 'in', p(0, 0), false)).toEqual({ ...p(1, 2), out: p(0, 10) });
  expect(moveVectorHandle(vertex, 'in', p(1e-310, 0), false).out).toEqual(p(-10, 0));
  expect(vertex.in).toEqual(p(3, -1));
});

it('snaps in all eight directions around a translated anchor while preserving radius', () => {
  const base = p(-3, 6);
  expect(constrainVectorPoint(base, base)).toEqual(base);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const input = p(base.x + 7 * Math.cos(angle + 0.2), base.y + 7 * Math.sin(angle + 0.2));
    const result = constrainVectorPoint(base, input);
    expect(result.x).toBeCloseTo(base.x + 7 * Math.cos(angle), 12);
    expect(result.y).toBeCloseTo(base.y + 7 * Math.sin(angle), 12);
  }
});

const gradient = {
  kind: 'linear',
  start: '#ACDC00',
  end: '#77ff22',
  angle: -45.5,
  cycles: 16,
  spread: 50.5,
  offsetX: -100,
  offsetY: 100,
} as const;
const vector: StudioVector = {
  kind: 'vector',
  intrinsicSize: { widthPx: 100, heightPx: 50 },
  regPoint: p(0, 0),
  paths: [contour],
  fill: gradient,
  stroke: '#1122cc',
  strokeWidthPx: 2.5,
};
const validate = (patch: Record<string, unknown>) =>
  validateStudioCastContent({ ...vector, ...patch }, 'member');
const pathWith = (n: number) => open(...Array.from({ length: n }, (_, i) => p(i, 0)));

it('accepts each vector fill and the path, coordinate, gradient and registration limits', () => {
  validate({ regPoint: p(-8, 9), paths: [pathWith(1024), pathWith(1024)] });
  validate({ fill: { kind: 'none' }, strokeWidthPx: 0, paths: Array(64).fill(open(a, b)) });
  validate({ fill: { kind: 'solid', color: '#CABcab' }, strokeWidthPx: 64 });
  validate({
    fill: { ...gradient, kind: 'radial', angle: 360, spread: 1, cycles: 1 },
    paths: [open({ ...p(-32768, 32768), in: p(32768, -32768) }, b)],
  });
});

it('rejects invalid counts, non-finite or out-of-range values and unknown nested fields', () => {
  const { intrinsicSize: _, ...missingSize } = vector;
  expect(() => validateStudioCastContent(missingSize, 'member')).toThrow(StudioDocumentError);
  const nestedHandle = { ...p(1, 0), out: p(0, 0) };
  const invalid = [
    { intrinsicSize: { widthPx: 0, heightPx: 1 } },
    { regPoint: p(0, -8.01) },
    { paths: [] },
    { paths: Array(65).fill(contour) },
    { paths: [pathWith(1025)] },
    { paths: [pathWith(1024), pathWith(1024), contour] },
    { paths: [open(a)] },
    { paths: [{ ...open(a, b), closed: true }] },
    { paths: [{ ...contour, closed: 1 }] },
    { paths: [open(p(Infinity, 0), b)] },
    { paths: [open(p(0, 32769), b)] },
    { paths: [open({ ...a, out: p(-32769, 1) }, b)] },
    { paths: [open({ ...a, in: nestedHandle }, b)] },
    { stroke: '#ffffff00' },
    { strokeWidthPx: -1 },
    { strokeWidthPx: 64.01 },
    { fill: { kind: 'none', color: '#eeeeee' } },
    { fill: { kind: 'solid', color: 'red' } },
    ...[
      { kind: 'unknown' },
      { start: '#fff' },
      { end: '000000' },
      { angle: 361 },
      { cycles: 1.5 },
      { cycles: 0 },
      { cycles: 17 },
      { spread: 0.99 },
      { spread: 101 },
      { offsetX: -101 },
      { offsetY: NaN },
    ].map((changes) => ({ fill: { ...gradient, ...changes } })),
  ];
  for (const patch of invalid) expect(() => validate(patch)).toThrow(StudioDocumentError);
});

it('pins the vector origin like an image during a Film Loop, without enabling Matte, Cast frames or sprite colors', () => {
  const id = () => crypto.randomUUID();
  const sceneId = id(),
    channelId = id(),
    spriteId = id(),
    castId = id(),
    spanId = id();
  const project = emptyStudioProject();
  const transform = { xPx: 10, yPx: 20, widthPx: 12, heightPx: 6, rotationRad: Math.PI / 2 };
  project.scenes = [{ id: sceneId, name: 'Spin', frameCount: 10 }];
  project.channels = [{ id: channelId, name: 'Shapes', sceneId }];
  project.cast = [{ id: castId, name: 'Arch', content: vector }];
  project.sprites = [{ id: spriteId, name: 'Arch 1', castId, opacity: 1, transform }];
  project.spans = [{ id: spanId, channelId, spriteId, firstFrame: 0, endFrame: 10 }];
  const graph = withStudioProject(blankGraph('Arch'), project);
  const loop = captureStudioFilmLoop(graph, {
    name: 'Loop',
    sceneId,
    spanIds: [spanId],
    firstFrame: 0,
    endFrame: 10,
  });
  const member = getStudioProject(loop.graph)!.cast.find((m) => m.id === loop.castId)!;
  expect(member.content).toMatchObject({
    kind: 'filmLoop',
    bounds: { xPx: 10, yPx: 23, widthPx: 6, heightPx: 12 },
  });
  expect(spriteRegistration({ pivot: p(1, 1) }, vector)).toEqual({ point: p(1, 1), bitmap: true });
  expect(supportsStudioMatte(vector)).toBe(false);
  expect(isStudioCastFrameContent(vector)).toBe(false);
  expect(isStudioSpriteColorEditable(vector)).toBe(false);
  expect(supportsStudioColorAnimation(vector)).toBe(false);
  const color = '#663399';
  expect(() =>
    withStudioProject(graph, { ...project, sprites: [{ ...project.sprites[0], color }] }),
  ).toThrow('color on the vector');
  expect(() =>
    withStudioProject(graph, {
      ...project,
      tracks: [
        { id: id(), spanId, property: 'color', keyframes: [{ id: id(), frame: 0, value: color }] },
      ],
    }),
  ).toThrow('color on the vector');
  expect(() =>
    withStudioProject(graph, {
      ...project,
      propertyBindings: [
        {
          id: id(),
          spriteId,
          source: { kind: 'work', nodeId: 'work', metric: 'queueLength' },
          min: 0,
          max: 10,
          target: { kind: 'color', from: color, to: '#778899' },
        },
      ],
    }),
  ).toThrow('color on the vector');
  expect(() =>
    withStudioProject(graph, { ...project, sprites: [{ ...project.sprites[0], matte: true }] }),
  ).toThrow(StudioDocumentError);
  expect(() =>
    withStudioProject(graph, {
      ...project,
      spans: [{ ...project.spans[0], castFrames: [{ frame: 0, castId }] }],
    }),
  ).toThrow(StudioDocumentError);
});
