import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import {
  getStudioProject,
  validateStudioQuad,
  validateStudioProject,
  type SpriteQuad,
} from '../src/studio/document';
import { drawStudioShape, updateStudioSpriteWithBody } from '../src/studio/physics-authoring';
import {
  projectQuad,
  inverseQuad,
  offsetSpriteCorner,
  spriteCorners,
  unitQuad,
  quadMatrix3d,
} from '../src/studio/sprite-quad';
import { stageSpriteIntersectsFrame } from '../src/studio/stage-sprite-rendering';
import { applyReviewedStageSpriteGeometry } from '../src/studio/stage-sprite-geometry';
import { registeredTransform } from '../src/studio/sprite-registration';
const trapezoid: SpriteQuad = [
  { x: 0.25, y: 0 },
  { x: 0.75, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
const origin = { xPx: -32, yPx: 48, widthPx: 210, heightPx: 107, rotationRad: 0.72 };
it('intersects diagonals at the optical center and maps a grid through a projective surface and back', () => {
  expect(projectQuad(trapezoid, { x: 0.5, y: 0.5 })).toEqual({ x: 0.5, y: 1 / 3 });
  for (let i = 0; i < 11; i++)
    for (let j = 0; j < 11; j++) {
      const point = { x: i / 10, y: j / 10 };
      const restored = inverseQuad(trapezoid, projectQuad(trapezoid, point))!;
      expect(restored.x).toBeCloseTo(point.x, 10);
      expect(restored.y).toBeCloseTo(point.y, 10);
    }
});
it('rejects invalid corners before projecting or saving a sprite', () => {
  const bad = [
    [],
    unitQuad.slice(0, 3),
    [...unitQuad, unitQuad[0]],
    [...unitQuad].reverse(),
    [unitQuad[1], unitQuad[0], ...unitQuad.slice(2)],
    ...[
      { x: 0.7, y: 0.7 },
      { x: 1, y: 0 },
      { x: 0.9999999, y: 0 },
      { x: NaN, y: 0 },
      { x: -16.01, y: 0 },
      { x: 0, y: 0, z: 0 },
    ].map((p) => [p, ...unitQuad.slice(1)]),
  ];
  for (const value of bad) expect(() => validateStudioQuad(value, 'quad')).toThrow();
  expect(() => validateStudioQuad(trapezoid, 'quad')).not.toThrow();
});
it('drags each handle in Stage pixels without displacing the others through rotation, reflection, skew, zoom and an offset pin', () => {
  for (const flipH of [true, false])
    for (const skewDeg of [-143, 0, 24])
      for (const scale of [0.57, 1, 3]) {
        const t = registeredTransform({ ...origin, flipH, skewDeg, quad: trapezoid }, scale, {
          bitmap: true,
          point: { x: 0.08, y: 0.71 },
        });
        const before = spriteCorners(t, scale);
        for (let i = 0; i < 4; i++) {
          const quad = offsetSpriteCorner(t, scale, i, { x: 6, y: -3 })!;
          const after = spriteCorners({ ...t, quad }, scale);
          const matrix = quadMatrix3d({ ...t, quad }, scale)
            .slice(9, -1)
            .split(',')
            .map(Number);
          for (let j = 0; j < 4; j++) {
            expect(after[j].x).toBeCloseTo(before[j].x + (i === j ? 6 : 0), 10);
            expect(after[j].y).toBeCloseTo(before[j].y + (i === j ? -3 : 0), 10);
            const x = (unitQuad[j].x - 0.5) * t.widthPx,
              y = (unitQuad[j].y - 0.5) * t.heightPx;
            const weight = matrix[3] * x + matrix[7] * y + matrix[15];
            expect(weight).toBeGreaterThan(0);
            expect(
              t.xPx + t.widthPx / 2 + (matrix[0] * x + matrix[4] * y + matrix[12]) / weight,
            ).toBeCloseTo(after[j].x, 8);
            expect(
              t.yPx + t.heightPx / 2 + (matrix[1] * x + matrix[5] * y + matrix[13]) / weight,
            ).toBeCloseTo(after[j].y, 8);
          }
        }
      }
});
it('clips against actual edges when the base box or its axis-aligned bounds disagree', () => {
  const frame = { widthPx: 100, heightPx: 100 };
  const t = {
    xPx: 160,
    yPx: 0,
    widthPx: 100,
    heightPx: 100,
    rotationRad: 0,
    quad: [{ x: -1, y: 0 }, ...unitQuad.slice(1)] as SpriteQuad,
  };
  expect(stageSpriteIntersectsFrame(frame, t, 1)).toBe(true);
  expect(
    stageSpriteIntersectsFrame(
      frame,
      {
        ...t,
        xPx: 0,
        yPx: 0,
        quad: [
          { x: 0.81, y: 1.28 },
          { x: 1.28, y: 0.81 },
          { x: 2, y: 1.5 },
          { x: 1.5, y: 2 },
        ],
      },
      1,
    ),
  ).toBe(false);
});
it('persists reviewed corners in the authored placement, rejecting stale dimensions, locks, collapsed edges and displaced pins', () => {
  const box = { xPx: 10, yPx: 30, widthPx: 200, heightPx: 160, rotationRad: 0 };
  const { graph, spriteId } = drawStudioShape(blankGraph('Gallery'), 'rectangle', box);
  const studio = getStudioProject(graph)!;
  const source = studio.sprites[0];
  const change = {
    kind: 'corner',
    index: 0,
    delta: { x: 50, y: 50 },
    scale: 1,
    rotationRad: 0,
    widthPx: 200,
    heightPx: 160,
  } as const;
  const edit = { spriteId, source, change, animationsEnabled: true };
  const saved = applyReviewedStageSpriteGeometry(graph, edit);
  expect(saved.result).toEqual({ ...box, quad: [{ x: 0.25, y: 0.3125 }, ...unitQuad.slice(1)] });
  const next = getStudioProject(saved.graph)!;
  expect(validateStudioProject(next, saved.graph)).toBeDefined();
  expect(next.cast).toEqual(studio.cast);
  expect(source.transform.quad).toBeUndefined();
  expect(() => applyReviewedStageSpriteGeometry(saved.graph, edit)).toThrow('geometry');
  expect(() =>
    applyReviewedStageSpriteGeometry(graph, { ...edit, change: { ...change, widthPx: 199 } }),
  ).toThrow('corners');
  expect(() =>
    applyReviewedStageSpriteGeometry(graph, {
      ...edit,
      change: { ...change, delta: { x: 200, y: 0 } },
    }),
  ).toThrow('corners');
  expect(() =>
    applyReviewedStageSpriteGeometry(
      updateStudioSpriteWithBody(graph, spriteId, { locked: true }),
      edit,
    ),
  ).toThrow('unlocked');
  expect(() =>
    applyReviewedStageSpriteGeometry(
      updateStudioSpriteWithBody(graph, spriteId, { pivot: { x: 0, y: 0 } }),
      edit,
    ),
  ).toThrow('corners');
});
