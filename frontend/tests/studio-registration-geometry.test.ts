import { expect, it } from 'vitest';
import { blankGraph } from '../src/model/types';
import {
  getStudioProject,
  validateStudioProject,
  type SpriteInstance,
} from '../src/studio/document';
import {
  drawStudioShape,
  enableStudioSpritePhysics,
  updateStudioSpriteWithBody,
  updateStudioPhysicsBody,
} from '../src/studio/physics-authoring';
import {
  projectStudioSpriteProperties,
  studioCastFrameTransform,
} from '../src/studio/sprite-properties';
import { measureStudioSprite, fitStudioSpriteRect } from '../src/studio/behavior-sprite-geometry';
import {
  resizeStageSpriteTransform,
  stageSpriteResizeAmount,
} from '../src/studio/stage-sprite-resize';
import { applyReviewedStageSpriteGeometry } from '../src/studio/stage-sprite-geometry';
import {
  isSpriteEdgeOn,
  registeredTransform,
  spriteMatrix,
} from '../src/studio/sprite-registration';
import { createStudioSemaphoreExample } from '../src/studio/semaphore-example';
import { projectStudioKeyframes } from '../src/studio/keyframes';
import { updateStudioCastContent } from '../src/studio/cast-authoring';

type Transform = SpriteInstance['transform'];
const origin: Transform = {
  xPx: 32.75,
  yPx: -19.25,
  widthPx: 73,
  heightPx: 107,
  rotationRad: 0.91,
};
// Stage applies the CSS transform to the visible box, about its geometric center.
function project(t: Transform, scale: number, u: number, v: number) {
  const x = t.widthPx * (u - 0.5) * scale,
    y = t.heightPx * (v - 0.5) * scale;
  const c = Math.cos(t.rotationRad),
    s = Math.sin(t.rotationRad);
  return [t.xPx + t.widthPx / 2 + x * c - y * s, t.yPx + t.heightPx / 2 + x * s + y * c];
}

it.each([true, false])(
  'keeps the fixed point and opposite resize edge through non-square rotation (bitmap %s)',
  (bitmap) => {
    for (const point of [
      { x: -0.5, y: 1.75 },
      { x: 0, y: 0.5 },
      { x: 1, y: 0 },
      { x: 0.5, y: 0.5 },
    ]) {
      const registration = { point, bitmap };
      for (const scale of [0.4, 1, 1.8]) {
        const transform = registeredTransform(origin, scale, registration);
        const [x, y] = project(transform, scale, point.x, point.y);
        expect(x).toBeCloseTo(origin.xPx + origin.widthPx * (bitmap ? 0.5 : point.x));
        expect(y).toBeCloseTo(origin.yPx + origin.heightPx * (bitmap ? 0.5 : point.y));
        const measured = measureStudioSprite({ transform: origin, scale, pivot: point }, bitmap)!;
        expect(measured.geometry).toMatchObject({ x: Math.round(x), y: Math.round(y) });
        for (const edge of ['right', 'bottom'] as const) {
          const resized = resizeStageSpriteTransform(
            origin,
            edge,
            31,
            { registration, rotationRad: origin.rotationRad, scale },
            false,
          )!;
          const after = registeredTransform(resized, scale, registration);
          for (const [u, v] of [[0, 0], edge === 'right' ? [0, 1] : [1, 0]]) {
            const expected = project(transform, scale, u, v);
            const actual = project(after, scale, u, v);
            expect(actual[0]).toBeCloseTo(expected[0]);
            expect(actual[1]).toBeCloseTo(expected[1]);
          }
        }
      }
    }
  },
);

it.each([true, false])(
  'anchors the opposite edge on an independently sized rotated Cast frame (bitmap %s)',
  (bitmap) => {
    const projection = {
      registration: { point: { x: 0.1, y: 0.3 }, bitmap },
      rotationRad: origin.rotationRad,
      scale: 1.5,
      widthScale: 2,
      heightScale: 0.5,
    };
    const visible = (base: Transform) =>
      registeredTransform(
        studioCastFrameTransform(base, projection),
        projection.scale,
        projection.registration,
      );
    const before = visible(origin);
    for (const edge of ['right', 'bottom'] as const) {
      const after = visible(resizeStageSpriteTransform(origin, edge, 20, projection, false)!);
      for (const [u, v] of [[0, 0], edge === 'right' ? [0, 1] : [1, 0]]) {
        const expected = project(before, projection.scale, u, v);
        const actual = project(after, projection.scale, u, v);
        expect(actual[0]).toBeCloseTo(expected[0]);
        expect(actual[1]).toBeCloseTo(expected[1]);
      }
      expect(after.widthPx - before.widthPx).toBeCloseTo(edge === 'right' ? 20 : 0);
      expect(after.heightPx - before.heightPx).toBeCloseTo(edge === 'bottom' ? 20 : 0);
    }
  },
);

it('fits oblique outer edges while preserving the original pivot for a later scale', () => {
  const area = { left: -80, right: 220, top: 15, bottom: 275 };
  const pivot = { x: 1.2, y: 0.6 };
  const { layout, current } = fitStudioSpriteRect(
    { transform: { ...origin, rotationRad: 0.3 }, scale: 1.25, pivot },
    true,
    area,
  );
  expect(current.geometry).toMatchObject(area);
  const larger = measureStudioSprite({ ...layout, scale: 2 }, true)!;
  expect(larger.geometry.x).toBe(current.geometry.x);
  expect(larger.geometry.y).toBe(current.geometry.y);
  expect(larger.geometry.left).not.toBe(current.geometry.left);
});

it('rejects a stale resize handle if the shared Cast hinge changed during the gesture', () => {
  const graph = createStudioSemaphoreExample('Sizing');
  const studio = getStudioProject(graph)!;
  const source = studio.sprites.find((v) => v.name === 'West signal')!;
  const member = studio.cast.find((v) => v.id === source.castId)!;
  if (member.content.kind !== 'asset') throw Error('Missing signal image');
  const draft = {
    spriteId: source.id,
    source,
    position: { sceneId: studio.scenes[0].id, frame: 114 },
    spanId: studio.spans.find((s) => s.spriteId === source.id)!.id,
    change: {
      kind: 'resize',
      edge: 'right',
      amount: 20,
      scale: 1,
      rotationRad: -Math.PI / 5,
      keepSquare: false,
      registration: { point: { x: 0.1, y: 0.5 }, bitmap: true },
    },
    animationsEnabled: true,
  } as const;
  expect(applyReviewedStageSpriteGeometry(graph, draft).result.widthPx).toBe(220);
  const changed = updateStudioCastContent(graph, member.id, {
    kind: 'asset',
    assetId: member.content.assetId,
  });
  expect(() => applyReviewedStageSpriteGeometry(changed, draft)).toThrow('displayed geometry');
});

it('keeps a dedicated physics collider attached through edits, live rotation and a saved pose', () => {
  const drawn = drawStudioShape(blankGraph('Crane'), 'rectangle', origin);
  let graph = updateStudioSpriteWithBody(drawn.graph, drawn.spriteId, {
    transform: origin,
    pivot: { x: 0.25, y: 0 },
  });
  graph = enableStudioSpritePhysics(graph, drawn.spriteId);
  const studio = getStudioProject(graph)!;
  const body = studio.bodies![0],
    ppm = studio.physics!.pixelsPerMetre;
  const initial = projectStudioSpriteProperties(studio.sprites[0], studio.cast[0].content, {
    body,
  })!.transform;
  expect(body.pose.xM * ppm).toBeCloseTo(initial.xPx + initial.widthPx / 2);
  expect(-body.pose.yM * ppm).toBeCloseTo(initial.yPx + initial.heightPx / 2);
  const pose = { xM: 1.37, yM: 0.6, rotationRad: 1.23 };
  const live = projectStudioSpriteProperties(studio.sprites[0], studio.cast[0].content, {
    body,
    physics: { bodyPose: pose, pixelsPerMetre: ppm },
  })!.transform;
  expect(live.xPx + live.widthPx / 2).toBeCloseTo(pose.xM * ppm);
  expect(live.yPx + live.heightPx / 2).toBeCloseTo(-pose.yM * ppm);
  const saved = getStudioProject(updateStudioPhysicsBody(graph, body.id, { pose }))!;
  const authored = projectStudioSpriteProperties(
    saved.sprites[0],
    saved.cast[0].content,
  )!.transform;
  expect(authored).toEqual(live);
});

it('pins both signal arms to the same pixel in Cast on every frame of the film', () => {
  const studio = getStudioProject(createStudioSemaphoreExample('Signal yard'))!;
  const arms = studio.sprites.slice(-2);
  expect(arms[0].castId).toBe(arms[1].castId);
  const member = studio.cast.find((v) => v.id === arms[0].castId)!;
  const scene = studio.scenes[0];
  for (let frame = 0; frame < scene.frameCount; frame++) {
    const keys = projectStudioKeyframes(studio, { sceneId: scene.id, frame });
    for (const [index, sprite] of arms.entries()) {
      const animation = keys.get(sprite.id)!;
      const rendered = projectStudioSpriteProperties(sprite, member.content, { animation })!;
      const [x, y] = project(rendered.transform, rendered.scale, 0.1, 0.5);
      expect(x).toBeCloseTo(index ? 434 : 157, 7);
      expect(y).toBeCloseTo(index ? 191 : 139, 7);
    }
  }
});

it('preserves the pin and opposing edge when resizing a flipped and skewed Score exposure', () => {
  const scale = 1.5;
  const point = { x: -0.2, y: 0.8 };
  for (const bitmap of [true, false]) {
    for (const flipH of [true, false])
      for (const flipV of [true, false]) {
        for (const skewDeg of [-105, -30, 45, 145, 180, 405]) {
          const transform = { ...origin, skewDeg, flipH, flipV };
          const registration = { point, bitmap };
          const projection = { ...transform, scale, registration, widthScale: 2, heightScale: 0.5 };
          // Build expected corners by independently projecting both unit vectors.
          function corner(base: Transform, u: number, v: number) {
            const t = registeredTransform(
              studioCastFrameTransform(base, projection),
              scale,
              registration,
            );
            const x = (u - 0.5) * t.widthPx * scale * (flipH ? -1 : 1);
            const y = (v - 0.5) * t.heightPx * scale * (flipV ? -1 : 1);
            const a = origin.rotationRad,
              b = a + (skewDeg * Math.PI) / 180;
            return [
              t.xPx + t.widthPx / 2 + x * Math.cos(a) - y * Math.sin(b),
              t.yPx + t.heightPx / 2 + x * Math.sin(a) + y * Math.cos(b),
            ];
          }
          const pin = corner(transform, point.x, point.y);
          expect(pin[0]).toBeCloseTo(
            origin.xPx + origin.widthPx * (0.5 + (bitmap ? 0 : (point.x - 0.5) * 2)),
          );
          expect(pin[1]).toBeCloseTo(
            origin.yPx + origin.heightPx * (0.5 + (bitmap ? 0 : (point.y - 0.5) * 0.5)),
          );
          for (const edge of ['right', 'bottom'] as const) {
            const before = corner(transform, 0, 0);
            const opposite = edge === 'right' ? corner(transform, 0, 1) : corner(transform, 1, 0);
            const after = resizeStageSpriteTransform(transform, edge, 24, projection, false)!;
            const updated = corner(after, 0, 0);
            const other = edge === 'right' ? corner(after, 0, 1) : corner(after, 1, 0);
            for (const i of [0, 1]) {
              expect(updated[i]).toBeCloseTo(before[i], 8);
              expect(other[i]).toBeCloseTo(opposite[i], 8);
            }
            const [x, y] = corner(transform, 1, 1);
            const [x2, y2] = corner(after, 1, 1);
            expect(stageSpriteResizeAmount(edge, { x: x2 - x, y: y2 - y }, projection)).toBeCloseTo(
              24,
              8,
            );
          }
        }
      }
  }
});
it('preserves exact quarter turns, including angles past 90°, without a tangent singularity', () => {
  const at = (skewDeg: number) => spriteMatrix({ skewDeg, rotationRad: 0 });
  expect(at(30).c).toBeCloseTo(-0.5);
  expect(at(-30).c).toBeCloseTo(0.5);
  expect(at(180).d).toBe(-1);
  expect(at(450).d).toBe(0);
  expect(isSpriteEdgeOn({ skewDeg: -270 })).toBe(true);
  expect(isSpriteEdgeOn({ skewDeg: 89.999 })).toBe(false);
  expect(at(89.999).d).toBeGreaterThan(0);
  expect(at(90.001).d).toBeLessThan(0);
});
it('validates the signed Score skew range and boolean flags on the transform', () => {
  const graph = createStudioSemaphoreExample('Orientation');
  const project = getStudioProject(graph)!;
  const t = project.sprites[0].transform;
  for (const skewDeg of [-21474836.48, 0, 90, 21474836.47]) {
    Object.assign(t, { flipH: true, flipV: false, skewDeg });
    expect(validateStudioProject(project, graph)).toBeDefined();
  }
  for (const change of [
    { flipH: 1 },
    { flipV: null },
    { skewDeg: '30' },
    { skewDeg: -21474836.49 },
    { skewDeg: 21474836.48 },
    { skewDeg: Infinity },
  ]) {
    const other = structuredClone(project);
    Object.assign(other.sprites[0].transform, change);
    expect(() => validateStudioProject(other, graph)).toThrow();
  }
});
